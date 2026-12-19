import type { Catalogue } from './types';

const SOURCE_LABEL: Record<string, string> = {
  osm: 'OpenStreetMap',
  wikidata: 'Wikidata',
  digitraffic: 'Digitraffic (Finland)',
  nps: 'US National Park Service',
  opentrafficcam: 'OpenTrafficCamMap',
  curated: 'Curated list',
};

function esc(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Fills the About dialog: what the site is, sources and licences, ODbL notice. */
export function renderAbout(body: HTMLElement, cat: Catalogue): void {
  const built = new Date(cat.built);
  const builtText = Number.isNaN(built.getTime())
    ? cat.built
    : built.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const rows = Object.entries(cat.sources)
    .sort((a, b) => (b[1].count ?? 0) - (a[1].count ?? 0))
    .map(
      ([name, s]) => `<tr>
        <td><a href="${esc(s.attributionUrl)}" target="_blank" rel="noopener noreferrer">${esc(SOURCE_LABEL[name] ?? name)}</a>
          <span class="app-about__attr">${esc(s.attribution)}</span></td>
        <td>${esc(s.licence)}</td>
        <td data-num>${(s.count ?? 0).toLocaleString('en')}</td>
      </tr>`,
    )
    .join('');

  const credits = cat.credits?.length
    ? `<p>Also used: ${cat.credits
        .map(
          (c) =>
            `<a href="${esc(c.attributionUrl)}" target="_blank" rel="noopener noreferrer">${esc(c.name)}</a>` +
            `${c.use ? ` for ${esc(c.use)}` : ''} (${esc(c.licence)}; ${esc(c.attribution)})`,
        )
        .join(', ')}.</p>`
    : '';

  body.innerHTML = `
    <p>Public webcams from open sources, on one map. Pictures and streams are
    loaded straight from each camera's own server; nothing is copied or stored here.
    Cameras that only exist as a web page open on that page.</p>
    <p>${cat.count.toLocaleString('en')} cameras, catalogue built ${esc(builtText)}.</p>

    <h3 class="app-about__h">Sources</h3>
    <div class="app-about__table">
      <table>
        <thead><tr><th>Source</th><th>Licence</th><th data-num>Cameras</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>

${credits}

    <h3 class="app-about__h">Licence of the catalogue</h3>
    <p>The camera list (<code>cams.json</code>) contains data from OpenStreetMap
    and is therefore made available under the
    <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener noreferrer">Open Database License (ODbL 1.0)</a>.
    &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>.
    If you reuse it, attribute the sources above and share changes under the same licence.</p>
    <p>Images and video belong to the camera operators and are shown under their terms.</p>

    <h3 class="app-about__h">Map</h3>
    <p>Map tiles and map data &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>,
    served by the OpenStreetMap Foundation. Built with <a href="https://leafletjs.com" target="_blank" rel="noopener noreferrer">Leaflet</a>.</p>

    <h3 class="app-about__h">Privacy</h3>
    <p>Favourites and the theme are kept in this browser only. Opening a camera
    contacts that camera's server (and YouTube for YouTube cameras); the map
    loads its tiles from OpenStreetMap's tile servers.</p>
  `;
}

/** Short credits for the panel footer, next to the ODbL notice (GeoNames needs CC BY attribution). */
export function renderCreditsLine(target: HTMLElement, cat: Catalogue): void {
  target.replaceChildren();
  for (const c of cat.credits ?? []) {
    const a = document.createElement('a');
    a.href = c.attributionUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = c.attribution;
    target.append(' · ', a);
  }
}
