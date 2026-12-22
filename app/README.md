# Turn simulator

Pick a real bend on the map and ride it on a BMW R 1200 GS (liquid-cooled, 2013 to 2018).

    pnpm install
    pnpm dev        # http://localhost:5199
    pnpm test       # physics and riding checks
    pnpm build      # then pnpm preview, http://localhost:5200

It needs an internet connection for the maps, terrain and aerial photos, and a browser with WebGPU or WebGL 2.

Keys: W throttle, S brake, Space rear brake, A and D left and right, Q and E hang off (no help mode), R start again, O settings, I ride data, H hide everything but the picture, 1 to 5 views.

- `src/physics` the bike, tyres, rider and falls. No graphics, runs in tests.
- `src/world` turns map data and terrain into a road.
- `src/render` the 3D picture. `src/app` map, settings, charts and the layout around the picture.
- `server/geo.ts` fetches and keeps road data for the page.
- `tools/blender` builds the bike and rider models. `tools/roads.ts`, `tools/weather.ts` and `tools/keys.ts` ride every built-in bend.

It is a model, not a measurement. Do not use it to judge a safe speed on a real road.
