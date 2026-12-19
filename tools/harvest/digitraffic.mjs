// Finland: Fintraffic / Digitraffic road weather cameras. CC BY 4.0.
// One record per camera preset (direction); images refresh about every 10 min.
import { cam, fetchJson, writeRaw } from './lib.mjs';

const data = await fetchJson('https://tie.digitraffic.fi/api/weathercam/v1/stations', {
  headers: { 'Digitraffic-User': process.env.DIGITRAFFIC_USER || 'webcam-catalogue' },
});

// "kt51_Inkoo" -> "Inkoo (kt51)", "vt4_Oulu_Kempele" -> "Oulu Kempele (vt4)"
function pretty(name) {
  const [road, ...rest] = name.split('_');
  return rest.length ? `${rest.join(' ')} (${road})` : name;
}

const cams = [];
for (const f of data.features) {
  const p = f.properties;
  if (p.collectionStatus !== 'GATHERING') continue;
  const [lon, lat] = f.geometry?.coordinates || [];
  const presets = (p.presets || []).filter((x) => x.inCollection);
  presets.forEach((preset, i) => {
    cams.push(
      cam({
        id: `fi-${preset.id}`,
        name: presets.length > 1 ? `${pretty(p.name)} · ${i + 1}` : pretty(p.name),
        lat,
        lon,
        kind: 'image',
        url: `https://weathercam.digitraffic.fi/${preset.id}.jpg`,
        country: 'FI',
        category: 'traffic',
        refresh: 600,
        group: `fi-${p.id}`,
      }),
    );
  });
}

await writeRaw(
  'digitraffic',
  {
    licence: 'CC-BY-4.0',
    attribution: 'Source: Fintraffic / digitraffic.fi',
    attributionUrl: 'https://www.digitraffic.fi/en/terms-of-service/',
  },
  cams,
);
