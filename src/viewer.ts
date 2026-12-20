import { displayName, hostOf, locationLine } from './catalog';
import { icon } from './icons';
import { cacheBust, isBlockedMixedContent, refreshSeconds, youtubeEmbed } from './media';
import type { Cam, SourceInfo } from './types';

type HlsInstance = { destroy(): void };

const KIND_LABEL: Record<string, string> = {
  image: 'Still image',
  hls: 'Video stream',
  youtube: 'YouTube',
  iframe: 'Embedded player',
  page: 'On the source site',
};

export function kindLabel(cam: Cam): string {
  return KIND_LABEL[cam.kind] ?? 'Webcam';
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

function externalLink(href: string, text: string, attrs: Record<string, string> = {}): HTMLAnchorElement {
  const a = el('a', { href, target: '_blank', rel: 'noopener noreferrer', ...attrs });
  a.append(text);
  a.insertAdjacentHTML('beforeend', icon('external-link'));
  return a;
}

/** Text of an HTML snippet without its tags (NPS descriptions carry markup). */
function plainText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function timeNow(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/**
 * Shows one camera: live image with refresh, HLS video, YouTube embed, or a
 * card that links out. Owns its timers and players; call clear() before
 * reusing the container.
 */
export class Viewer {
  private timer: number | undefined;
  private hls: HlsInstance | null = null;
  private stallTimer: number | undefined;
  private visibilityHandler: (() => void) | null = null;
  /** Bumped on every show(): async work for an older camera checks it and stops. */
  private generation = 0;

  constructor(private media: HTMLElement, private status: HTMLElement) {}

  clear(): void {
    this.generation++;
    window.clearInterval(this.timer);
    window.clearTimeout(this.stallTimer);
    this.timer = undefined;
    if (this.visibilityHandler) document.removeEventListener('visibilitychange', this.visibilityHandler);
    this.visibilityHandler = null;
    this.hls?.destroy();
    this.hls = null;
    for (const v of this.media.querySelectorAll('video')) {
      v.pause();
      v.removeAttribute('src');
      v.load();
    }
    this.media.replaceChildren();
    this.media.removeAttribute('data-state');
    this.status.replaceChildren();
  }

  show(cam: Cam): void {
    this.clear();
    if (isBlockedMixedContent(cam.url, location.protocol) && cam.kind !== 'page' && cam.kind !== 'iframe') {
      this.linkOut(cam, 'This camera is served over an insecure connection, so the browser will not show it here.');
      return;
    }
    switch (cam.kind) {
      case 'image':
        this.image(cam);
        break;
      case 'hls':
        void this.video(cam);
        break;
      case 'youtube':
        this.youtube(cam);
        break;
      case 'iframe':
        this.frame(cam);
        break;
      default:
        this.linkOut(cam);
    }
  }

  private setState(state: 'loading' | 'ready' | 'error' | 'link'): void {
    this.media.dataset.state = state;
  }

  private failed(cam: Cam, message: string): void {
    this.setState('error');
    this.media.replaceChildren();
    const notice = el('div', { class: 'sd-notice app-viewer__notice', 'data-tone': 'bad', role: 'alert' });
    notice.innerHTML = icon('circle-alert').replace('class="sd-icon"', 'class="sd-icon sd-notice__icon"');
    const body = el('div', { class: 'sd-notice__body' });
    body.append(el('div', { class: 'sd-notice__title' }, message));
    const p = el('p');
    p.append('Try it on the source site: ');
    p.append(externalLink(cam.url, hostOf(cam.url) ?? 'open the camera'));
    body.append(p);
    notice.append(body);
    this.media.append(notice);
  }

  private image(cam: Cam): void {
    const gen = this.generation;
    const seconds = refreshSeconds(cam.refresh);
    const img = el('img', { class: 'app-viewer__img', alt: `Latest image from ${displayName(cam)}`, decoding: 'async' });
    let loadedOnce = false;
    this.setState('loading');
    this.media.append(img, this.spinner());

    const statusLine = el('span');
    this.status.append(statusLine);
    const describe = (prefix: string) => {
      statusLine.textContent = `${prefix} · refreshes every ${seconds < 120 ? `${seconds} s` : `${Math.round(seconds / 60)} min`}`;
    };

    const load = () => {
      const next = new Image();
      next.decoding = 'async';
      next.referrerPolicy = 'no-referrer';
      next.onload = () => {
        if (gen !== this.generation) return;
        img.src = next.src;
        loadedOnce = true;
        this.setState('ready');
        this.media.querySelector('.app-spinner')?.remove();
        describe(`Updated ${timeNow()}`);
      };
      next.onerror = () => {
        if (gen !== this.generation) return;
        if (loadedOnce) describe(`Update failed at ${timeNow()}, showing the last image`);
        else this.failed(cam, 'The image did not load.');
      };
      next.src = cacheBust(cam.url, Date.now());
    };
    img.referrerPolicy = 'no-referrer';
    load();
    const start = () => {
      window.clearInterval(this.timer);
      this.timer = window.setInterval(load, seconds * 1000);
    };
    start();
    this.visibilityHandler = () => {
      if (document.hidden) window.clearInterval(this.timer);
      else {
        load();
        start();
      }
    };
    document.addEventListener('visibilitychange', this.visibilityHandler);
  }

  private async video(cam: Cam): Promise<void> {
    const gen = this.generation;
    const video = el('video', { class: 'app-viewer__video', controls: '', playsinline: '', 'aria-label': `Live video from ${displayName(cam)}` });
    video.muted = true;
    video.autoplay = true;
    this.setState('loading');
    this.media.append(video, this.spinner());

    const fail = (message: string) => {
      if (gen !== this.generation) return;
      this.hls?.destroy();
      this.hls = null;
      this.failed(cam, message);
    };
    const ready = () => {
      if (gen !== this.generation) return;
      window.clearTimeout(this.stallTimer);
      this.setState('ready');
      this.media.querySelector('.app-spinner')?.remove();
      this.status.textContent = 'Live stream, muted';
    };
    video.addEventListener('playing', ready, { once: true });
    video.addEventListener('loadeddata', ready, { once: true });
    this.stallTimer = window.setTimeout(() => fail('The stream did not start.'), 20000);

    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.addEventListener('error', () => fail('The stream could not be played.'), { once: true });
      video.src = cam.url;
      void video.play().catch(() => undefined);
      return;
    }
    let Hls: typeof import('hls.js').default;
    try {
      Hls = (await import('hls.js')).default;
    } catch {
      fail('The video player did not load.');
      return;
    }
    if (gen !== this.generation) return;
    if (!Hls.isSupported()) {
      fail('This browser cannot play the stream.');
      return;
    }
    const hls = new Hls({ lowLatencyMode: true, backBufferLength: 30 });
    this.hls = hls;
    hls.on(Hls.Events.ERROR, (_e, data) => {
      if (data.fatal) fail('The stream could not be played.');
    });
    hls.loadSource(cam.url);
    hls.attachMedia(video);
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      void video.play().catch(() => undefined);
    });
  }

  private youtube(cam: Cam): void {
    const src = youtubeEmbed(cam.url);
    if (!src) {
      this.linkOut(cam);
      return;
    }
    const frame = el('iframe', {
      class: 'app-viewer__frame',
      src,
      title: `YouTube video: ${displayName(cam)}`,
      allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen',
      allowfullscreen: '',
      referrerpolicy: 'strict-origin-when-cross-origin',
    });
    this.setState('ready');
    this.media.append(frame);
    this.status.textContent = 'Played by YouTube';
  }

  /** The operator's own player page, embedded. Used only where the source offers it for that. */
  private frame(cam: Cam): void {
    const frame = el('iframe', {
      class: 'app-viewer__frame',
      src: cam.url,
      title: `Camera player: ${displayName(cam)}`,
      allow: 'autoplay; fullscreen',
      allowfullscreen: '',
      loading: 'lazy',
      referrerpolicy: 'no-referrer',
      sandbox: 'allow-scripts allow-same-origin allow-popups',
    });
    this.setState('ready');
    this.media.append(frame);
    this.status.textContent = `Played by ${hostOf(cam.url) ?? 'the source site'}`;
  }

  private linkOut(cam: Cam, reason = 'This camera is shown on its own site.'): void {
    this.setState('link');
    const card = el('div', { class: 'app-linkout' });
    if (cam.thumbnail && !isBlockedMixedContent(cam.thumbnail, location.protocol)) {
      const thumb = el('img', { class: 'app-linkout__thumb', src: cam.thumbnail, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
      thumb.addEventListener('error', () => thumb.remove(), { once: true });
      card.append(thumb);
    }
    card.append(el('p', { class: 'app-linkout__text' }, reason));
    const open = externalLink(cam.url, `Open on ${hostOf(cam.url) ?? 'the source site'}`, {
      class: 'sd-button app-linkout__button',
      'data-variant': 'primary',
    });
    card.append(open);
    this.media.append(card);
  }

  private spinner(): HTMLElement {
    return el('div', { class: 'app-spinner', role: 'status' }, 'Loading…');
  }
}

/** The text block under the media: location, description, links, attribution. */
export function renderDetails(target: HTMLElement, cam: Cam, source: SourceInfo | undefined): void {
  target.replaceChildren();

  const meta = el('p', { class: 'app-viewer__meta' });
  meta.textContent = [kindLabel(cam), cam.category !== 'scenic' ? cam.category[0].toUpperCase() + cam.category.slice(1) : '']
    .filter(Boolean)
    .join(' · ');
  target.append(meta);

  if (cam.description) {
    let text = plainText(cam.description);
    // Some sources cut descriptions mid-word; say so instead of ending abruptly.
    if (text && !/[.!?)"”']$/.test(text)) text += '…';
    if (text) target.append(el('p', { class: 'app-viewer__description' }, text));
  }

  const links = el('ul', { class: 'app-viewer__links', role: 'list' });
  const addLink = (href: string, text: string) => {
    const li = el('li');
    li.append(externalLink(href, text));
    links.append(li);
  };
  addLink(cam.url, `Source: ${hostOf(cam.url) ?? 'camera'}`);
  if (cam.homepage && cam.homepage !== cam.url) addLink(cam.homepage, `Website: ${hostOf(cam.homepage) ?? 'homepage'}`);
  if (cam.osm) addLink(`https://www.openstreetmap.org/${cam.osm}`, 'On OpenStreetMap');
  if (cam.wikidata) addLink(`https://www.wikidata.org/wiki/${cam.wikidata}`, 'On Wikidata');
  target.append(links);

  const attribution = el('p', { class: 'app-viewer__attribution' });
  // Who listed the camera and under which licence; the picture itself stays the operator's.
  if (source) {
    const a = el('a', { href: source.attributionUrl, target: '_blank', rel: 'noopener noreferrer' }, source.attribution);
    attribution.append('Listing: ', a, ` · ${source.licence}. Images and video belong to the camera operator.`);
  } else {
    attribution.append(`Listing: ${cam.source}. Images and video belong to the camera operator.`);
  }
  target.append(attribution);
}

export function viewerTitle(cam: Cam): { title: string; subtitle: string } {
  return { title: displayName(cam), subtitle: locationLine(cam) };
}
