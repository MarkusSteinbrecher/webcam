import './vendor/steinerdesign/dist/steiner.css';
import 'leaflet/dist/leaflet.css';
import './app.css';
import { renderAbout, renderCreditsLine } from './about';
import { countryName, displayName, locationLine, loadCatalogue } from './catalog';
import { Favourites } from './favourites';
import {
  applyFilter,
  categoryOf,
  defaultFilter,
  indexCams,
  tally,
  UNKNOWN_COUNTRY,
  type FilterState,
  type Indexed,
} from './filter';
import { icon, type IconName } from './icons';
import { CamMap } from './map';
import { Sheet } from './sheet';
import { applyTheme, nextTheme, onThemeChange, resolvedTheme, themeChoice } from './theme';
import { CATEGORIES, type Cam, type Catalogue } from './types';
import { kindLabel, renderDetails, Viewer, viewerTitle } from './viewer';

const LIST_LIMIT = 150;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const ui = {
  panel: $('panel'),
  handle: $<HTMLButtonElement>('sheet-handle'),
  browse: $('browse'),
  browseTitle: $('browse-title'),
  fit: $<HTMLButtonElement>('fit'),
  trafficNote: $('traffic-note'),
  trafficNoteText: $('traffic-note-text'),
  trafficShow: $<HTMLButtonElement>('traffic-show'),
  chips: $('category-chips'),
  country: $<HTMLSelectElement>('country'),
  favOnly: $<HTMLButtonElement>('favourites-only'),
  listTitle: $('list-title'),
  listClear: $<HTMLButtonElement>('list-clear'),
  list: $<HTMLUListElement>('list'),
  listEmpty: $('list-empty'),
  search: $<HTMLInputElement>('search'),
  searchForm: $<HTMLFormElement>('search-form'),
  viewer: $('viewer'),
  viewerBack: $<HTMLButtonElement>('viewer-back'),
  viewerFav: $<HTMLButtonElement>('viewer-fav'),
  viewerClose: $<HTMLButtonElement>('viewer-close'),
  viewerTitle: $('viewer-title'),
  viewerSubtitle: $('viewer-subtitle'),
  viewerMedia: $('viewer-media'),
  viewerStatus: $('viewer-status'),
  viewerDetails: $('viewer-details'),
  themeToggle: $<HTMLButtonElement>('theme-toggle'),
  aboutOpen: $<HTMLButtonElement>('about-open'),
  aboutLink: $<HTMLAnchorElement>('about-link'),
  about: $<HTMLDialogElement>('about'),
  aboutClose: $<HTMLButtonElement>('about-close'),
  aboutBody: $('about-body'),
  map: $('map'),
};

const CATEGORY_LABEL: Record<string, string> = {
  scenic: 'Scenic',
  beach: 'Beach',
  mountain: 'Mountain',
  city: 'City',
  harbour: 'Harbour',
  airport: 'Airport',
  wildlife: 'Wildlife',
  weather: 'Weather',
  traffic: 'Traffic',
};

const nf = new Intl.NumberFormat('en');

// ── static chrome ────────────────────────────────────────────────────────────

function setIcon(target: Element, name: IconName, label?: string): void {
  target.innerHTML = icon(name) + (label ? `<span>${label}</span>` : '');
}

for (const slot of document.querySelectorAll<HTMLElement>('[data-icon]')) {
  setIcon(slot, slot.dataset.icon as IconName);
}
setIcon(ui.aboutOpen, 'info');
setIcon(ui.aboutClose, 'x');
setIcon(ui.viewerClose, 'x');
setIcon(ui.viewerBack, 'arrow-left', 'List');

function syncThemeButton(): void {
  const choice = themeChoice();
  const label = { light: 'Theme: light', dark: 'Theme: dark', system: 'Theme: follows the system' }[choice];
  setIcon(ui.themeToggle, resolvedTheme() === 'dark' ? 'moon' : 'sun');
  ui.themeToggle.setAttribute('aria-label', `${label}. Change theme`);
  ui.themeToggle.title = label;
}
applyTheme();
syncThemeButton();
ui.themeToggle.addEventListener('click', () => {
  nextTheme();
  syncThemeButton();
});

// ── state ────────────────────────────────────────────────────────────────────

const favourites = new Favourites();
const sheet = new Sheet(ui.panel, ui.handle);
const viewer = new Viewer(ui.viewerMedia, ui.viewerStatus);

let catalogue: Catalogue | null = null;
let indexed: Indexed[] = [];
let byId = new Map<string, Cam>();
let filtered: Cam[] = [];
/** Traffic cameras that match the other filters while the traffic category is off. */
let hiddenTraffic: Cam[] = [];
let filter: FilterState = defaultFilter();
/** Cameras stacked on one spot, shown in the list after a click on their cluster. */
let stack: Cam[] | null = null;
let current: Cam | null = null;

const camMap = new CamMap(
  ui.map,
  resolvedTheme(),
  {
    select: (cam) => openCam(cam, { focus: false }),
    stack: (cams) => {
      stack = cams;
      closeCam();
      renderList();
      sheet.atLeast('half');
    },
    move: () => scheduleList(),
  },
  'Catalogue <a href="#about">ODbL</a>',
);
onThemeChange((t) => {
  camMap.setTheme(t);
  syncThemeButton();
});

// ── filters ──────────────────────────────────────────────────────────────────

function renderFilters(): void {
  if (!catalogue) return;
  const counts = tally(catalogue.cams);

  ui.chips.replaceChildren();
  for (const cat of CATEGORIES) {
    const n = counts.categories.get(cat) ?? 0;
    if (!n) continue;
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'app-chip';
    chip.dataset.category = cat;
    chip.setAttribute('aria-pressed', String(filter.categories.has(cat)));
    chip.innerHTML = `<span>${CATEGORY_LABEL[cat] ?? cat}</span><span class="app-chip__count">${nf.format(n)}</span>`;
    ui.chips.append(chip);
  }

  const countries = [...counts.countries.entries()]
    .filter(([code]) => code !== UNKNOWN_COUNTRY)
    .map(([code, n]) => ({ code, n, name: countryName(code) ?? code }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
  ui.country.replaceChildren(new Option('All countries', ''));
  for (const c of countries) ui.country.append(new Option(`${c.name} (${nf.format(c.n)})`, c.code));
  const unknown = counts.countries.get(UNKNOWN_COUNTRY);
  if (unknown) ui.country.append(new Option(`Country not known (${nf.format(unknown)})`, UNKNOWN_COUNTRY));
  ui.country.value = filter.country;

  renderFavChip();
}

function renderFavChip(): void {
  ui.favOnly.setAttribute('aria-pressed', String(filter.favouritesOnly));
  ui.favOnly.innerHTML = `${icon('heart')}<span>Favourites</span><span class="app-chip__count">${nf.format(favourites.all.size)}</span>`;
}

ui.chips.addEventListener('click', (e) => {
  const chip = (e.target as Element).closest<HTMLButtonElement>('[data-category]');
  if (!chip) return;
  const cat = chip.dataset.category!;
  const next = new Set(filter.categories);
  if (next.has(cat)) next.delete(cat);
  else next.add(cat);
  chip.setAttribute('aria-pressed', String(next.has(cat)));
  filter = { ...filter, categories: next };
  refilter();
});

ui.country.addEventListener('change', () => {
  filter = { ...filter, country: ui.country.value };
  refilter();
  if (filter.country) camMap.fitTo(filtered);
});

ui.favOnly.addEventListener('click', () => {
  filter = { ...filter, favouritesOnly: !filter.favouritesOnly };
  renderFavChip();
  refilter();
  if (filter.favouritesOnly && filtered.length) camMap.fitTo(filtered);
});

let searchTimer: number | undefined;
ui.search.addEventListener('input', () => {
  window.clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => {
    filter = { ...filter, query: ui.search.value };
    stack = null;
    refilter();
    if (filter.query) sheet.atLeast('half');
  }, 180);
});
ui.searchForm.addEventListener('submit', (e) => {
  e.preventDefault();
  window.clearTimeout(searchTimer);
  filter = { ...filter, query: ui.search.value };
  stack = null;
  refilter();
  if (filtered.length) camMap.fitTo(filtered);
  ui.search.blur();
  sheet.atLeast('half');
});

ui.fit.addEventListener('click', () => camMap.fitTo(stack ?? filtered));

ui.listClear.addEventListener('click', () => {
  if (stack) stack = null;
  else {
    ui.search.value = '';
    filter = { ...filter, query: '' };
    refilter();
  }
  renderList();
});

favourites.onChange(() => {
  renderFavChip();
  if (filter.favouritesOnly) refilter();
  else renderList();
  syncFavButton();
});

function refilter(): void {
  filtered = applyFilter(indexed, filter, favourites.all);
  hiddenTraffic = filter.categories.has('traffic')
    ? []
    : applyFilter(indexed, { ...filter, categories: new Set(['traffic']) }, favourites.all);
  camMap.setCams(filtered);
  ui.browseTitle.textContent = `${nf.format(filtered.length)} ${filtered.length === 1 ? 'camera' : 'cameras'}`;
  renderList();
}

// ── list ─────────────────────────────────────────────────────────────────────

let listFrame = 0;
function scheduleList(): void {
  cancelAnimationFrame(listFrame);
  listFrame = requestAnimationFrame(renderList);
}

function listSource(): { title: string; cams: Cam[]; clearable: boolean } {
  if (stack) {
    return { title: `${nf.format(stack.length)} cameras at this spot`, cams: stack, clearable: true };
  }
  if (filter.query.trim()) {
    const q = filter.query.trim().toLowerCase();
    const cams = [...filtered].sort((a, b) => {
      const an = displayName(a).toLowerCase();
      const bn = displayName(b).toLowerCase();
      const ap = an.startsWith(q) ? 0 : 1;
      const bp = bn.startsWith(q) ? 0 : 1;
      return ap - bp || an.localeCompare(bn);
    });
    return { title: `Results for “${filter.query.trim()}”`, cams, clearable: true };
  }
  const c = camMap.center();
  const inView = camMap.camsInView();
  const cos = Math.cos((c.lat * Math.PI) / 180);
  const d = (cam: Cam) => {
    let dx = cam.lon - c.lng;
    if (dx > 180) dx -= 360;
    if (dx < -180) dx += 360;
    dx *= cos;
    const dy = cam.lat - c.lat;
    return dx * dx + dy * dy;
  };
  const cams = inView
    .map((cam) => ({ cam, d: d(cam) }))
    .sort((a, b) => a.d - b.d)
    .map((x) => x.cam);
  return {
    title: inView.length ? `${nf.format(inView.length)} in view, nearest the centre first` : 'Cameras in view',
    cams,
    clearable: false,
  };
}

/** Says how many traffic cameras the default filter leaves out, here and overall. */
function renderTrafficNote(): void {
  const total = hiddenTraffic.length;
  ui.trafficNote.hidden = total === 0;
  if (!total) return;
  const here = filter.query.trim() ? total : camMap.camsInView(hiddenTraffic).length;
  const noun = total === 1 ? 'traffic camera is' : 'traffic cameras are';
  ui.trafficNoteText.textContent =
    here === total
      ? `${nf.format(total)} ${noun} hidden.`
      : `${nf.format(total)} ${noun} hidden, ${nf.format(here)} of them in view.`;
}

ui.trafficShow.addEventListener('click', () => {
  filter = { ...filter, categories: new Set([...filter.categories, 'traffic']) };
  ui.chips.querySelector('[data-category="traffic"]')?.setAttribute('aria-pressed', 'true');
  refilter();
});

function renderList(): void {
  if (!catalogue) return;
  renderTrafficNote();
  const { title, cams, clearable } = listSource();
  ui.listTitle.textContent = title;
  ui.listClear.hidden = !clearable;

  const frag = document.createDocumentFragment();
  for (const cam of cams.slice(0, LIST_LIMIT)) frag.append(row(cam));
  ui.list.replaceChildren(frag);

  ui.listEmpty.hidden = cams.length > 0;
  if (!cams.length) {
    ui.listEmpty.textContent = filter.query.trim()
      ? 'No camera matches. Check the spelling, or switch on more categories.'
      : filter.categories.size === 0
        ? 'All categories are off. Switch one on above.'
        : 'No cameras in this area. Zoom out or move the map.';
  } else if (cams.length > LIST_LIMIT) {
    ui.listEmpty.hidden = false;
    ui.listEmpty.textContent = `Showing the first ${LIST_LIMIT}. Zoom in or search to narrow it down.`;
  }
}

function pinMarkup(cam: Cam): string {
  const attrs = [
    categoryOf(cam) === 'traffic' ? 'data-shape="square"' : '',
    cam.kind === 'page' ? 'data-hollow' : '',
  ].join(' ');
  return `<span class="app-pin__dot" ${attrs}></span>`;
}

function row(cam: Cam): HTMLLIElement {
  const li = document.createElement('li');
  const a = document.createElement('a');
  a.className = 'sd-list-row app-row';
  a.href = `#cam=${encodeURIComponent(cam.id)}`;
  a.dataset.id = cam.id;
  if (current?.id === cam.id) a.setAttribute('aria-current', 'true');
  const lead = document.createElement('span');
  lead.className = 'sd-list-row__lead';
  lead.innerHTML = pinMarkup(cam);
  const main = document.createElement('span');
  main.className = 'sd-list-row__main';
  const t = document.createElement('span');
  t.className = 'sd-list-row__title';
  t.textContent = displayName(cam);
  const meta = document.createElement('span');
  meta.className = 'sd-list-row__meta';
  meta.textContent = [locationLine(cam), kindLabel(cam)].filter(Boolean).join(' · ');
  main.append(t, meta);
  a.append(lead, main);
  if (favourites.has(cam.id)) {
    const trail = document.createElement('span');
    trail.className = 'sd-list-row__trail app-row__fav';
    trail.innerHTML = icon('heart');
    trail.setAttribute('aria-label', 'Favourite');
    a.append(trail);
  }
  li.append(a);
  return li;
}

ui.list.addEventListener('click', (e) => {
  const a = (e.target as Element).closest<HTMLAnchorElement>('a[data-id]');
  if (!a) return;
  e.preventDefault();
  const cam = byId.get(a.dataset.id!);
  if (cam) openCam(cam, { focus: true });
});

// ── viewer ───────────────────────────────────────────────────────────────────

function syncFavButton(): void {
  if (!current) return;
  const on = favourites.has(current.id);
  ui.viewerFav.setAttribute('aria-pressed', String(on));
  ui.viewerFav.setAttribute('aria-label', on ? 'Remove from favourites' : 'Add to favourites');
  ui.viewerFav.title = on ? 'Remove from favourites' : 'Add to favourites';
  setIcon(ui.viewerFav, 'heart');
}

function openCam(cam: Cam, opts: { focus: boolean }): void {
  current = cam;
  const { title, subtitle } = viewerTitle(cam);
  ui.viewerTitle.textContent = title;
  ui.viewerSubtitle.textContent = subtitle;
  ui.viewerSubtitle.hidden = !subtitle;
  renderDetails(ui.viewerDetails, cam, catalogue?.sources[cam.source]);
  syncFavButton();
  ui.browse.hidden = true;
  ui.viewer.hidden = false;
  ui.panel.dataset.view = 'viewer';
  ui.panel.scrollTop = 0;
  viewer.show(cam);
  camMap.setSelected(cam);
  if (opts.focus) camMap.focus(cam);
  sheet.atLeast('half');
  const hash = `#cam=${encodeURIComponent(cam.id)}`;
  if (location.hash !== hash) history.replaceState(null, '', hash);
  document.title = `${title} · Webcams`;
}

function closeCam(): void {
  if (!current) return;
  viewer.clear();
  current = null;
  ui.viewer.hidden = true;
  ui.browse.hidden = false;
  ui.panel.dataset.view = 'browse';
  camMap.setSelected(null);
  if (location.hash.startsWith('#cam=')) history.replaceState(null, '', location.pathname + location.search);
  document.title = 'Webcams';
  renderList();
}

ui.viewerBack.addEventListener('click', closeCam);
ui.viewerClose.addEventListener('click', () => {
  closeCam();
  sheet.set('peek');
});
ui.viewerFav.addEventListener('click', () => {
  if (current) favourites.toggle(current.id);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && current && !ui.about.open && document.activeElement !== ui.search) closeCam();
});

// ── about ────────────────────────────────────────────────────────────────────

function openAbout(): void {
  if (!ui.about.open) ui.about.showModal();
}
ui.aboutOpen.addEventListener('click', openAbout);
ui.aboutLink.addEventListener('click', (e) => {
  e.preventDefault();
  openAbout();
});
ui.map.addEventListener('click', (e) => {
  const a = (e.target as Element).closest('a[href="#about"]');
  if (!a) return;
  e.preventDefault();
  openAbout();
});
ui.aboutClose.addEventListener('click', () => ui.about.close());
ui.about.addEventListener('click', (e) => {
  if (e.target === ui.about) ui.about.close(); // click on the backdrop
});

// ── routing: #cam=<id> opens a camera, #about the dialog ─────────────────────

function route(): void {
  const hash = location.hash;
  if (hash === '#about') {
    history.replaceState(null, '', location.pathname + location.search);
    openAbout();
    return;
  }
  const m = /^#cam=(.+)$/.exec(hash);
  if (!m) return;
  const cam = byId.get(decodeURIComponent(m[1]));
  if (cam && cam.id !== current?.id) {
    // A deep link to a camera outside the current filter still opens it.
    openCam(cam, { focus: true });
  }
}
window.addEventListener('hashchange', route);

// ── layout ───────────────────────────────────────────────────────────────────

sheet.onChange(() => window.setTimeout(() => camMap.invalidate(), 200));
sheet.phone.addEventListener('change', () => camMap.invalidate());

// ── start ────────────────────────────────────────────────────────────────────

async function start(): Promise<void> {
  try {
    catalogue = await loadCatalogue(import.meta.env.BASE_URL);
  } catch (err) {
    ui.browseTitle.textContent = 'Cameras did not load';
    const notice = document.createElement('div');
    notice.className = 'sd-notice';
    notice.dataset.tone = 'bad';
    notice.setAttribute('role', 'alert');
    notice.innerHTML = `${icon('circle-alert').replace('class="sd-icon"', 'class="sd-icon sd-notice__icon"')}
      <div class="sd-notice__body"><div class="sd-notice__title">The camera list could not be loaded.</div>
      <p>Reload the page to try again.</p></div>`;
    ui.browse.insertBefore(notice, ui.browse.querySelector('#filters'));
    console.error(err);
    return;
  }
  indexed = indexCams(catalogue.cams);
  byId = new Map(catalogue.cams.map((c) => [c.id, c]));
  renderAbout(ui.aboutBody, catalogue);
  renderCreditsLine($('credits-line'), catalogue);
  renderFilters();
  refilter();
  route();
}

void start();
