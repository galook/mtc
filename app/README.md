# Turn simulator

Pick a real bend on the map and ride it on a BMW R 1200 GS (liquid-cooled, 2013 to 2018).

    pnpm install
    pnpm dev        # http://localhost:5199
    pnpm test       # physics and riding checks
    pnpm build      # then pnpm preview, http://localhost:5200
    pnpm cards      # new pictures, shapes and numbers for the bends on the start screen

It needs an internet connection for the maps, terrain and aerial photos, and a browser with WebGPU or WebGL 2.

A ride covers the whole road that is built, about 850 m. "Just the bend" keeps to the chosen bend; the charts are about that bend either way.

Keys: W throttle, S brake, Space rear brake, A and D left and right, Q and E hang off (no help mode), R start again, O settings, I ride data, H hide everything but the picture, 1 to 6 views.

On a phone: the left thumb steers, the right thumb pushes up for throttle and down to brake, and a button works the rear brake. Settings has "This device" at the end, with tilt steering and the picture detail. Phones start with the light set of textures; `?detail=full` or `?detail=light` in the address asks for one.

Riding yourself: the ride waits until you press a riding key. Then a card says when to brake and to what speed, a board and a red band on the road mark the place, and a see-through rider shows the computer's ride or your own best. "Guides" in the dock turns each of them off. They only talk: the bike does what the keys and the tyres make it do. Best times stay in this browser, one for each bend, direction and set of conditions.

- `src/physics` the bike, tyres, rider and falls. No graphics, runs in tests.
- `src/world` turns map data and terrain into a road.
- `src/audio` the sound, made from the recorded ride at the playhead. No recordings are used: engine, wind, tyres, scraping, crashes and rain are all synthesised.
- `src/ride` works out the computer's ride in a web worker, so the picture never waits for it.
- `src/render` the 3D picture. `src/app` map, settings, charts and the layout around the picture. The start screen is `cards.ts`, `recent.ts` and `building.ts` in there, its pictures are in `bends`.
- `server/geo.ts` fetches and keeps road data for the page.
- `tools/blender` builds the bike and rider models. `tools/roads.ts`, `tools/weather.ts`, `tools/keys.ts` and `tools/follow.ts` ride every built-in bend, the last one by doing only what the cues say. `tools/phone.ts` rides one on an emulated phone with real touch events. `tools/seen.ts` measures how much of each ride the cameras show. `tools/sound.ts` writes the sound of typical rides as WAV files.

Run `pnpm cards` again after changing the graphics or how turns are found, or the start screen shows something else than the ride. It needs Google Chrome and Bun and takes a few minutes. `pnpm cards furka` does one pass, `pnpm cards --shapes` leaves the pictures alone.

It is a model, not a measurement. Do not use it to judge a safe speed on a real road.
