# Turn simulator

Click any turn on the map and ride it on a BMW R 1200 GS (liquid-cooled, 2013 to 2018): a bend, a street corner, a roundabout, a ramp or a tunnel. The turn under the pointer lights up first, so you see what you will ride.

    pnpm install
    pnpm dev        # http://localhost:5199
    pnpm test       # physics and riding checks
    pnpm build      # then pnpm preview, http://localhost:5200
    pnpm start      # serves the build without Vite, http://localhost:5201
    pnpm cards      # new pictures, shapes and numbers for the bends on the start screen

It needs an internet connection for the maps, terrain and aerial photos, and a browser with WebGPU or WebGL 2.

A ride covers the whole road that is built, about 850 m. "Just the bend" keeps to the chosen bend; the charts are about that bend either way.

"Who rides" on the start screen and "Rider" in the dock are the same choice: the computer, or you. It is kept in this browser.

Keys: W throttle, S brake, A and D left and right, or the arrow keys, Space rear brake, Q and E hang off (no help mode), R start again, P or Esc pause, O settings, I ride data, H hide everything but the picture, 1 to 6 views.

They work by their place on the keyboard, so they lie under the same fingers on a Czech or French one. A tap is a little, holding on is more, taps add up, and of two opposite keys the last one pressed counts.

- "You, assisted": the bike follows the road, A and D move the place in the lane it rides at, and it goes there in one sweep, however often they are tapped. A held key stops short of the edge, and moving across takes only the grip the bend leaves over.
- "You, no help": A and D say how far to lean, letting go brings the bike upright, and nobody follows the road for you. A key soon gives about the lean the next stretch of road needs, on a straight only a little, and from there more and more. After about 1.3 s the lean is as far as is safe, and who keeps holding goes past that until the tyres let go or a cylinder touches down, on a dry road after about 3 s. The lean stays between two taps, so tapping holds it: the more of the time the key is down, the further the bike leans. The brakes and the throttle pull as hard in a bend as on a straight, so together with a lot of lean they throw the bike down sooner. A thumb or a stick pushed all the way stops at the safe lean.

In both of them only the steering is that of a game (`src/physics/steady.ts`): the bike goes straight to the lean you ask for, instead of being balanced through its bars, which with keys never stopped swaying. Grip, brakes and falls are the real ones, the same as in the computer's ride. Once the tyres have nothing left, or a cylinder touches down, that help lets go and the bike falls.

`src/app/keys.ts` is where keys become hands and feet. `tools/keys.ts` rides every bend that way. Nothing in there may depend on when a key went down last, or repeated presses start from nothing again and again.

On a phone: the left thumb steers, the right thumb pushes up for throttle and down to brake, and a button works the rear brake. Settings has "This device" at the end, with tilt steering and the picture detail. Phones start with the light set of textures; `?detail=full` or `?detail=light` in the address asks for one.

Riding yourself: the ride waits until you press a riding key. Then a card says when to brake and to what speed, a board and a red band on the road mark the place, and a see-through rider shows the computer's ride or your own best. "Guides" in the dock turns each of them off. They only talk: the bike does what the keys and the tyres make it do. The ride stops when the window loses the focus or the settings open, and goes on after a countdown. Best times stay in this browser, one for each bend, direction and set of conditions.

- `src/physics` the bike, tyres, rider and falls. No graphics, runs in tests.
- `src/physics/lane.ts` where in its lane the computer rides: the way that bends least and least suddenly, wide into a bend, late to the inside, clear of the edge and of the middle line, and over the middle only in hairpins tighter than a bike can turn. The numbers at its top are the rider's habits. `autopilot.ts` adds the speeds and follows it.
- `src/world` turns map data and terrain into a road. `turns.ts` finds the turn that was clicked. `tiles.ts` reads roads and buildings from the map's own tiles, which is what a ride uses when the detailed OpenStreetMap services do not answer. `vegetation.ts` places the trees: `crowns.ts` finds the treetops in a height survey, `stands.ts` fills the woods between them to the number real forests have.
- `src/world/slopes.ts` trees from 420 m out to 1500 m, a picture each, from the same height surveys read more coarsely. They come a square at a time once the ride is on screen. `quality.ts` says how many each kind of device gets.
- `src/world/gardens.ts` hedges and fences beside houses. Hedges come from the height survey: low growth without gaps. Fences are a guess, because no survey shows them: along streets with houses in Europe south of 56 degrees, and only where the map has no fence, wall or hedge.
- `src/audio` the sound, made from the ride at the playhead. Part of it is real sound, 0.6 MB in `real.bin`, which the page fetches at the first click: the engine of a BMW R 1200 GS, blows, scraping metal and squealing tyres. `turns.ts` lays the engine down one crank turn at a time, at whatever speed the ride needs. The deep part of the exhaust, an open throttle, wind, rolling tyres and rain are synthesised, because no free recording of them fits.
- All of those recordings are CC0 (free for any use, no credit needed) and come from freesound.org. `tools/sounds/pack.py` lists them with their authors and cuts them. To make the file again, save them under their numbers and run

      python3 tools/sounds/pack.py <folder with the recordings> src/audio/real.bin

  The WAV files from `tools/sound.ts` go into `sounds`, which is not committed. Write them before and after a change to hear what it did.
- `src/ride` what a fall does: the rider tumbling, parts breaking off, and hitting guardrails, stones, trees and houses. No graphics either. It also works out the computer's ride in a web worker, so the picture never waits for it.
- `src/render` the 3D picture. Nothing should be built or loaded for the first time during a ride, because the picture stands still for that long: `warm()` in `view.ts` draws everything once behind the loading card, so whatever can show up later has to be in the scene by then, hidden if need be. On a first visit about 160 shaders are built there, side by side and without holding up the page; the system keeps them for the next visit. `sharpness.ts` decides how many pixels are drawn; changing that is just as slow, so it is measured before the ride. `src/app` map, settings, charts and the layout around the picture. The start screen is `cards.ts`, `recent.ts` and `building.ts` in there, its pictures are in `bends`.
- `server` fetches and keeps map data for the page: `geo.ts` roads, terrain, photos and search, `canopy.ts` tree heights, worked out in a thread of their own so that the server keeps answering, `reach.ts` the list of hosts it may talk to. The rest of the folder is the server without Vite.
- `src/progress.ts` how full the road on the loading screen is: the time that has passed against the time still needed. It lists every step before a ride, how long it takes and what it waits for. Counted steps (files, tiles) correct themselves while they run, and each device keeps its own times for the next bend. New work before a ride needs a step there and a `tell` when it is done, or the road stands still meanwhile.
- `src/net.ts` how the page fetches everything a ride needs: it tries again, past failures the browser has kept, and leaves a connection that went silent. Use it instead of `fetch` for anything new.
- `public/scans` scanned surfaces and grass from polyhaven.com (CC0), packed by `tools/textures`, and the trees.
- Trees are grown, not scanned: `tools/blender/grow.py` makes spruces, beeches and bushes out of numbers, `tools/blender/trees.py` takes their pictures and `tools/textures/foliage.py` packs them. `src/render/trees.ts` picks one for each plant. Close to the road a tree has every bough, further away it is a picture of the same tree. To make them again, about 20 minutes on eight cores:

      python3 tools/blender/grow.py public/scans/trees.bin
      for t in boughs spruceA spruceB spruceC beechA beechB beechC bushA bushB; do blender -b --python tools/blender/trees.py -- /tmp/trees $t; done
      python3 tools/textures/foliage.py /tmp/trees public/scans boughs trees
      python3 tools/textures/small.py public/scans
- `tools/blender` builds the bike and rider models. `tools/roads.ts`, `tools/weather.ts`, `tools/keys.ts` and `tools/follow.ts` ride every built-in bend, the last one by doing only what the cues say. `tools/phone.ts` rides one on an emulated phone with real touch events. `tools/cost.ts` measures how long a picture takes to draw without the wait for the screen, so run it before and after changing the graphics: `bun tools/cost.ts --limit 12`. `tools/seen.ts` measures how much of each ride the cameras show. `tools/shake.ts` measures how far each part of the bike moves on the screen from one picture to the next, how often it turns back and how long the motion blur makes its smear; run it after changing the cameras, the replay or the blur. `tools/loading.ts` measures how far the loading screen is off: how full the road was against how much of the wait had passed. Run it after adding work before a ride, and with `--fresh`, or the shaders this computer has kept hide the longest part of a first visit. `tools/faults.ts` breaks one thing at a time (map tiles, terrain, the worker, the bike, the graphics card) and says how the built page copes; run it after changing how anything is loaded. `tools/sound.ts` writes the sound of typical rides as WAV files. `tools/turns.ts` clicks hundreds of random turns in 42 places around the world and rides them on level or sloping ground, `tools/clicks.ts` does it on the real terrain inside the page, `tools/turn1.ts` follows a single one, and `tools/turndata.ts` saves the roads for `tests/turns.test.ts`.

`tools/freezes.ts` finds the single long picture that an average hides: it rides a bend like a user does, watching, by hand, into a fall, from every camera and in rain, and lists every moment the picture stood still for more than 50 ms. `bun tools/freezes.ts --why` names the functions that ran meanwhile.

Run `pnpm cards` again after changing the graphics or how turns are found, or the start screen shows something else than the ride. It needs Google Chrome and Bun and takes a few minutes. `pnpm cards furka` does one pass, `pnpm cards --shapes` leaves the pictures alone.

Film of a ride, much slower than the live picture but with traced light (needs Blender 5 and, for the joined video, ffmpeg): start `pnpm dev`, ride a bend, pick a view, then in the browser console run

    await app.film({ name: 'furka', from: 2, to: 8 })

and in this folder

    blender -b --python tools/blender/film.py -- film/furka --still 40    # one picture
    blender -b --python tools/blender/film.py -- film/furka               # the whole film

It is a model, not a measurement. Do not use it to judge a safe speed on a real road.

## Sharing

The address holds the bend and every setting that differs from a fresh start there, so a reload or a copied link brings back the same ride. A bend picked on the map has its own entry in the browser's history, so the Back button returns to the map, also while the bend is still being built. `src/app/link.ts` describes the format and checks everything on the way in. The share button also makes a picture of the moment and a video of the replay. The video is filmed while it plays, so a computer that cannot keep up gets a slow one.

## Hosting

`pnpm build`, then `pnpm start`. It needs Node 22.18 or newer, no other service, and a folder it can write to. Everything is set with environment variables:

| Name | Default | Meaning |
| --- | --- | --- |
| `PORT`, `HOST` | `5201`, `localhost` | Where it listens. `HOST=0.0.0.0` opens it to other computers. |
| `CONTACT` | none | Your site or mail address, sent to the map services with every request. Set it on a public site: several of them ask for it. |
| `CLIENT_IP_HEADER` | none | Header in which a proxy in front passes on the visitor's address, for example `CF-Connecting-IP` or `X-Forwarded-For`. Without it, all visitors behind the proxy count as one. Only set it when nobody can get around the proxy, because anyone can send a header. |
| `CACHE_DIR` | `.cache-public` | Folder for map data. |
| `CACHE_MB`, `CACHE_DAYS` | `2000`, `30` | Most it may hold, and for how long. It is tidied every two minutes, so it can go over for a moment. |

What it limits, in `server/limits.ts` unless noted:

- Only `GET` and `HEAD`, addresses up to 2048 characters, nothing sent along (`server/site.ts`).
- Per visitor: 1500 tiles at once, then 15 a second. 10 road requests, then one every 6 seconds. 12 tree requests, then two every 15 seconds. 20 searches, then one a second. One bend takes 150 to 450 tiles and up to two tree requests.
- Overall: 64 tiles, 4 road, 6 search and 2 tree requests are worked on at a time. Some more wait, the rest get a 503. After 60 seconds a visitor gets a 504.
- Going out (`server/reach.ts`): only listed hosts, also after a redirect, 24 requests to one host at a time, 48 MB an answer, and a number of requests a day to the services run by volunteers.
- Other websites cannot use it as their tile server.

When a map service is in trouble (`server/geo.ts`): a tile, a search or a tile address is asked for up to three times. Only real map data and "there is nothing here" are kept, in the folder and in browsers, never an error. If the folder cannot be written, everything still works, only slower. The log names the service and the reason, at most once in five minutes for each.

What it needs, measured on an M-series Mac: 475 MB of memory with two tree requests at work, so give it 1 GB. That was before Austria, the Netherlands and Spain were added. A first visit loads about 41 MB of page, a phone about 18 MB, mostly surface photos, and 10 to 20 MB of map data for each bend. The server has no HTTPS of its own, and browsers only offer WebGPU and copying to the clipboard over HTTPS, so it needs a proxy in front that adds it.

### mtc.aoo.cz

Every push to `main` goes live there: `.github/workflows/deploy.yml` sends the commit to the server, which builds it in a folder of its own, switches over and restarts. A build that fails changes nothing, and when the new version does not answer it goes back to the one before. By hand, from any clone:

    sha=$(git rev-parse main); git archive $sha | ssh stami3 /srv/mtc/bin/deploy $sha

The files are in `deploy`. They were put on the server by hand, so a change to one of them has to be copied there again:

- `deploy.sh` is `/srv/mtc/bin/deploy`. The key in the GitHub secret `DEPLOY_SSH_KEY` can start only this.
- `mtc.service` is the systemd unit, with the settings from the table above. `journalctl -u mtc` shows what it says.
- `mtc.aoo.cz.conf` and `mtc.aoo.cz-le-ssl.conf` are the Apache sites, `known_hosts` is how GitHub recognises the server.

### As a Cloudflare Worker

Possible for everything except the tree heights. [Worker limits](https://developers.cloudflare.com/workers/platform/limits/) are 128 MB of memory, and on the free plan 10 ms of processor time and 50 outgoing requests for each request, on the paid plan 30 seconds and 10 000.

- The built page fits as static files.
- `geo.ts` hardly needs processor time. It needs its two disk calls replaced by R2 or the Cache API, `node:crypto` through `nodejs_compat`, and the counters in `limits.ts` replaced by Cloudflare's rate limiting or a Durable Object, because a Worker runs in many places that do not share memory. The daily limits have the same problem.
- `canopy.ts` took 1 to 5 seconds of processor time, 350 to 410 MB of memory and, in Switzerland, 660 outgoing requests for one bend. The free plan rules it out, and the memory rules it out on any plan. It would have to work through the area in strips and give up the decoded pictures early, or stay on a small server or in a container next to the Worker.

### What the map services allow

Read on 22 December 2026. This is a reading of their terms, not legal advice.

| Source | Through a public server? | What they say |
| --- | --- | --- |
| [OpenStreetMap data](https://www.openstreetmap.org/copyright) | Yes | ODbL. Credit it, link the licence. |
| OpenStreetMap editing API, `api.openstreetmap.org` | **No** | [Not for read-only projects](https://operations.osmfoundation.org/policies/api/). `pnpm start` never uses it. |
| Overpass, `overpass-api.de` | **No** | An app for others than mappers that relies on it is [named as a problem](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html), and the [list of servers](https://wiki.openstreetmap.org/wiki/Overpass_API#Public_Overpass_API_instances) strongly discourages it. `pnpm start` never uses it. |
| Overpass, `overpass.private.coffee` | Yes | [Any project, also commercial](https://overpass.private.coffee/), with a user agent that names a contact. Tell them first if it gets big. `overpass.kumi.systems` is its old name. |
| [OpenFreeMap](https://openfreemap.org/tos/) | **Ask first** | No limit on map views, but the terms forbid collecting data automatically, and a cache on a server comes close to that. Safer: let the browser fetch these tiles from them directly, as the start map already does. |
| [Photon](https://photon.komoot.io/) | Yes, in moderation | "Please be fair", heavy use is slowed down. No number given. |
| [Mapterhorn](https://mapterhorn.com/faq/) | Yes | Also commercial, storing is fine, no rate limit today. Link its [list of sources](https://mapterhorn.com/attribution). |
| [swisstopo](https://www.swisstopo.admin.ch/en/terms-of-use-free-geodata-and-geoservices) | Yes | May be passed on, also commercially, with "©swisstopo". Up to 20 000 users a day counts as [fair use](https://www.geo.admin.ch/en/general-terms-of-use-fsdi). |
| [IGN France](https://cartes.gouv.fr/cgu/) | Yes | [Licence Ouverte](https://www.etalab.gouv.fr/wp-content/uploads/2018/11/open-licence.pdf): name the source and its date. Photo tiles have no rate limit, the height service allows 40 requests a second. |
| [ČÚZK](https://www.cuzk.gov.cz/Predpisy/Podminky-poskytovani-prostor-dat-a-sitovych-sluzeb/Podminky-poskytovani-sitovych-sluzeb-CUZK.aspx) | Yes | Any use that does no harm to them. Name "ČÚZK – on-line" and link the terms. The [data](https://cuzk.gov.cz/Predpisy/Podminky-poskytovani-prostor-dat-a-sitovych-sluzeb/Podminky-poskytovani-prostorovych-dat-CUZK.aspx) are CC BY 4.0. |
| [basemap.at](https://basemap.at/en/) | Yes | CC BY 4.0, also commercial. Has to be named with a link to basemap.at. |
| [IGN Spain, PNOA](https://www.ign.es/wmts/pnoa-ma?SERVICE=WMTS&REQUEST=GetCapabilities) | Yes | CC BY 4.0, "scne.es", stated in the service itself. |
| [USGS](https://www.usgs.gov/faqs/what-are-terms-uselicensing-map-services-and-data-national-map) | Yes | Public domain, a credit is welcome. Their site refused to be read by a program, so this comes from a search result and should be looked at once by a person. |
| [EOX Sentinel-2 cloudless](https://cloudless.eox.at/documentation/license) | **Only without commercial use** | 2018 to 2025 are CC BY-NC-SA 4.0. The app uses 2020 wherever no national photo exists, so a site with adverts, payment or a company behind it needs their licence, the 2016 edition (CC BY 4.0) or another source. Shared pictures and videos of such places fall under the same terms. |
| BEV Austria, AHN and PDOK Netherlands, IGN Spain heights | **Check first** | Added after this table was made. Their data are credited in the app as CC BY 4.0, CC0 and CC BY 4.0, but nobody has read yet what they say about requests through a public server. |
| [Meta and WRI canopy height](https://registry.opendata.aws/dataforgood-fb-forests/) | Yes | CC BY 4.0, open storage at Amazon. |

Before it goes public:

1. The credits in the app are plain text. OpenStreetMap, basemap.at and ČÚZK want links to their sites or terms, so it needs a page or a list with links.
2. Ask OpenFreeMap about the cache, or fetch its tiles in the browser.
3. Expect the detailed road data to be missing at times. `overpass.private.coffee` was down when this was tested. The app then builds the bend from the map tiles, with less around the road. A busy site needs an Overpass server of its own or a paid one.
4. Decide whether there will be anything commercial about it, because of EOX.

**Recommendation:** one small server in Europe, where most of the map services are, with 2 GB of memory and `pnpm start`, and Cloudflare or another proxy in front for HTTPS and for keeping copies of the page's files. It runs the code as it is, tree heights included. A Worker only pays off with many visitors, and the tree heights would still need a server.
