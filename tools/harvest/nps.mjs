// US National Park Service webcams. US government work, public domain.
// NPS_API_KEY is a free key from https://www.nps.gov/subjects/developer/;
// DEMO_KEY works for an occasional run but is tightly rate limited.
import { cam, fetchJson, writeRaw } from './lib.mjs';

const key = process.env.NPS_API_KEY || 'DEMO_KEY';
const all = [];
for (let start = 0; ; start += 500) {
  const page = await fetchJson(`https://developer.nps.gov/api/v1/webcams?limit=500&start=${start}`, {
    headers: { 'X-Api-Key': key },
  });
  all.push(...page.data);
  if (all.length >= Number(page.total) || !page.data.length) break;
}

const cams = all
  .filter((w) => w.status === 'Active' && w.url)
  .map((w) => {
    const park = w.relatedParks?.[0];
    return cam({
      id: `nps-${w.id.toLowerCase()}`,
      name: park && !w.title.includes(park.name) ? `${w.title} — ${park.name}` : w.title,
      lat: w.latitude || NaN,
      lon: w.longitude || NaN,
      kind: 'page', // the page embeds the live image or stream; `thumbnail` is a still
      url: w.url,
      // The API sometimes prefixes the host twice ("https://www.nps.govhttps://…").
      thumbnail: w.images?.[0]?.url?.replace(/^https?:\/\/[^/]*(?=https?:\/\/)/, ''),
      country: 'US',
      region: park?.states,
      place: park?.fullName,
      category: /air quality/i.test(w.title) ? 'weather' : 'scenic',
      description: w.description?.trim().slice(0, 300),
      streaming: w.isStreaming || undefined,
    });
  });

await writeRaw(
  'nps',
  {
    licence: 'Public domain (US government work)',
    attribution: 'National Park Service',
    attributionUrl: 'https://www.nps.gov/subjects/developer/',
  },
  cams,
);
