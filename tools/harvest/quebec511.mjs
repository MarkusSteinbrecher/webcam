// Québec: Ministère des Transports et de la Mobilité durable traffic cameras,
// the ones on the Québec 511 map. CC BY 4.0 (Données Québec, "Caméra de
// circulation"). The feed gives the ministry's player page for each camera,
// not an image or stream URL, and that page forbids embedding (CSP
// frame-ancestors, checked 2026-12-20), so records are `page`: link out only.
import { cam, fetchJson, writeRaw } from './lib.mjs';

const URL_ =
  'https://ws.mapserver.transports.gouv.qc.ca/swtq?service=wfs&version=2.0.0&request=getfeature' +
  '&typename=ms:infos_cameras&srsname=EPSG:4326&outputformat=geojson';

const data = await fetchJson(URL_);

const cams = data.features.map((f) => {
  const p = f.properties;
  const [lon, lat] = f.geometry?.coordinates || [];
  return cam({
    id: `qc-${p.IDEcamera}`,
    name: p.DescriptionLocalisationFr || p.DescriptionLocalisationEn,
    lat,
    lon,
    kind: 'page',
    url: p.URL_FLUX_DONNEE,
    country: 'CA',
    region: 'QC',
    category: 'traffic',
  });
});

await writeRaw(
  'quebec511',
  {
    licence: 'CC-BY-4.0',
    attribution: 'Ministère des Transports et de la Mobilité durable du Québec',
    attributionUrl: 'https://www.donneesquebec.ca/recherche/dataset/camera-de-circulation',
  },
  cams,
);
