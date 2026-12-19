/** Pure helpers for showing a camera: URLs for image refresh and YouTube embeds. */

/** Default seconds between image reloads when the catalogue gives none. */
export const DEFAULT_REFRESH = 60;
/** Never reload more often than this, whatever the source says. */
export const MIN_REFRESH = 10;

export function refreshSeconds(refresh: number | undefined): number {
  if (!refresh || !Number.isFinite(refresh) || refresh <= 0) return DEFAULT_REFRESH;
  return Math.max(MIN_REFRESH, refresh);
}

/** Adds a cache-busting parameter so the browser fetches a fresh image. */
export function cacheBust(url: string, stamp: number): string {
  const hashAt = url.indexOf('#');
  const head = hashAt >= 0 ? url.slice(0, hashAt) : url;
  const hash = hashAt >= 0 ? url.slice(hashAt) : '';
  return `${head}${head.includes('?') ? '&' : '?'}_=${stamp}${hash}`;
}

/**
 * The official embed URL (privacy-enhanced youtube-nocookie.com) for a YouTube
 * link: watch?v=, youtu.be/, /live/, /embed/, /shorts/, or a channel's live
 * stream (/channel/UC…/live). Null when the link has none of these.
 */
export function youtubeEmbed(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www\.|m\.)/, '');
  const id = /^[\w-]{11}$/;
  const embed = (v: string) => `https://www.youtube-nocookie.com/embed/${v}?autoplay=1&mute=1&playsinline=1`;
  if (host === 'youtu.be') {
    const v = u.pathname.slice(1).split('/')[0];
    return id.test(v) ? embed(v) : null;
  }
  if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return null;
  const v = u.searchParams.get('v');
  if (v && id.test(v)) return embed(v);
  const parts = u.pathname.split('/').filter(Boolean);
  if (['live', 'embed', 'shorts'].includes(parts[0]) && parts[1] && id.test(parts[1])) {
    return embed(parts[1]);
  }
  if (parts[0] === 'channel' && parts[1]?.startsWith('UC')) {
    return `https://www.youtube-nocookie.com/embed/live_stream?channel=${parts[1]}&autoplay=1&mute=1&playsinline=1`;
  }
  return null;
}

/** True when the page is https and the media is http: the browser would block it. */
export function isBlockedMixedContent(url: string, pageProtocol: string): boolean {
  return pageProtocol === 'https:' && /^http:\/\//i.test(url);
}
