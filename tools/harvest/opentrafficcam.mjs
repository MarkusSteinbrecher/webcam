// OpenTrafficCamMap: US state DOT traffic cameras. The list is MIT; each feed
// stays under its state's terms, so records carry the state as `region` and
// the build can drop states whose terms do not allow reuse.
import { createHash } from 'node:crypto';
import { cam, fetchJson, writeRaw } from './lib.mjs';

const URL_ = 'https://raw.githubusercontent.com/AidanWelch/OpenTrafficCamMap/master/cameras/USA.json';
const data = await fetchJson(URL_);

const cams = [];
for (const [state, counties] of Object.entries(data)) {
  for (const [county, list] of Object.entries(counties)) {
    for (const c of list) {
      if (!c.url) continue;
      cams.push(
        cam({
          id: `otcm-${createHash('sha1').update(c.url).digest('hex').slice(0, 12)}`,
          name: c.direction ? `${c.description} (${c.direction})` : c.description,
          lat: c.latitude,
          lon: c.longitude,
          kind: c.format === 'M3U8' ? 'hls' : c.format === 'IMAGE_STREAM' ? 'image' : undefined,
          url: c.url,
          country: 'US',
          region: state,
          place: county === 'other' ? undefined : county,
          category: 'traffic',
        }),
      );
    }
  }
}

await writeRaw(
  'opentrafficcam',
  {
    licence: 'List: MIT. Feeds: terms of each state DOT',
    attribution: 'OpenTrafficCamMap; state departments of transportation',
    attributionUrl: 'https://github.com/AidanWelch/OpenTrafficCamMap',
  },
  cams,
);
