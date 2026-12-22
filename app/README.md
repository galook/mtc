# Turn simulator

Pick a real bend on the map and ride it on a BMW R 1200 GS (liquid-cooled, 2013 to 2018).

    pnpm install
    pnpm dev        # http://localhost:5199
    pnpm test       # physics and riding checks
    pnpm build      # then pnpm preview, http://localhost:5200

It needs an internet connection for the maps, terrain and aerial photos, and a browser with WebGPU or WebGL 2.

A ride covers the whole road that is built, about 850 m. "Just the bend" keeps to the chosen bend; the charts are about that bend either way.

Keys: W throttle, S brake, Space rear brake, A and D left and right, Q and E hang off (no help mode), R start again, H panels, 1 to 5 views.

- `src/physics` the bike, tyres, rider and falls. No graphics, runs in tests.
- `src/world` turns map data and terrain into a road.
- `src/ride` works out the computer's ride in a web worker, so the picture never waits for it.
- `src/render` the 3D picture. `src/app` map, settings and charts.
- `server/geo.ts` fetches and keeps road data for the page.
- `tools/blender` builds the bike and rider models. `tools/roads.ts`, `tools/weather.ts` and `tools/keys.ts` ride every built-in bend.

It is a model, not a measurement. Do not use it to judge a safe speed on a real road.
