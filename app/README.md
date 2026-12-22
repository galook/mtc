# Turn simulator

Click any turn on the map and ride it on a BMW R 1200 GS (liquid-cooled, 2013 to 2018): a bend, a street corner, a roundabout, a ramp or a tunnel. The turn under the pointer lights up first, so you see what you will ride.

    pnpm install
    pnpm dev        # http://localhost:5199
    pnpm test       # physics and riding checks
    pnpm build      # then pnpm preview, http://localhost:5200

It needs an internet connection for the maps, terrain and aerial photos, and a browser with WebGPU or WebGL 2.

Keys: W throttle, S brake, Space rear brake, A and D left and right, Q and E hang off (no help mode), R start again, H panels, 1 to 5 views.

- `src/physics` the bike, tyres, rider and falls. No graphics, runs in tests.
- `src/ride` what a fall does: the rider tumbling, parts breaking off, and hitting guardrails, stones and trees. No graphics either.
- `src/world` turns map data and terrain into a road. `turns.ts` finds the turn that was clicked. `tiles.ts` reads roads and buildings from the map's own tiles, which is what a ride uses when the detailed OpenStreetMap services do not answer.
- `src/render` the 3D picture. `src/app` map, settings and charts.
- `server/geo.ts` fetches and keeps road data for the page.
- `public/scans` scanned surfaces and plants from polyhaven.com (CC0), packed by `tools/textures` from the originals and from `tools/blender/foliage.py`.
- `tools/blender` builds the bike and rider models. `tools/roads.ts`, `tools/weather.ts` and `tools/keys.ts` ride every built-in bend. `tools/turns.ts` clicks hundreds of random turns in 42 places around the world and rides them on level or sloping ground, `tools/clicks.ts` does it on the real terrain inside the page, `tools/turn1.ts` follows a single one, and `tools/turndata.ts` saves the roads for `tests/turns.test.ts`.

Film of a ride, much slower than the live picture but with traced light (needs Blender 5 and, for the joined video, ffmpeg): start `pnpm dev`, ride a bend, pick a view, then in the browser console run

    await app.film({ name: 'furka', from: 2, to: 8 })

and in this folder

    blender -b --python tools/blender/film.py -- film/furka --still 40    # one picture
    blender -b --python tools/blender/film.py -- film/furka               # the whole film

It is a model, not a measurement. Do not use it to judge a safe speed on a real road.
