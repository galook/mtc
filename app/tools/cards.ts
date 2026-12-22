// bun tools/cards.ts [filter] [--shapes]: make what the start screen shows of the built-in bends, from the app itself.
// Run it again when the graphics or the way turns are found have changed. A filter such as "furka" does only those bends,
// --shapes leaves the pictures as they are. Takes about 4 minutes for all of them.
import { readFile, writeFile } from 'node:fs/promises';
import { PASSES } from '../src/app/places';
import { openPage } from './page';
import { photograph } from './photograph';

const W = 800, H = 450, OUT = new URL('../src/app/bends/', import.meta.url), args = process.argv.slice(2), only = args.find((a) => !a.startsWith('--'))?.toLowerCase() ?? '';
const slug = (t: string) => t.normalize('NFD').replace(/[^\w\s-]/g, '').trim().toLowerCase().replace(/\s+/g, '-');
const all = PASSES.flatMap((p) => p.bends.map(([lat, lon], i) => ({ id: slug(`${p.name} ${i + 1}`), name: `${p.name} ${i + 1}`, lat, lon }))), some = all.filter((b) => b.id.includes(only) || b.name.toLowerCase().includes(only)), missed: string[] = [];
/** Runs in the page: the shape and numbers of each bend from the road the app would ride. */
const outlines = async (list: { lat: number; lon: number }[]) => {
  const { loadPlace } = await import('/src/world/place.ts' as string), { outline } = await import('/src/app/bend.ts' as string), out: unknown[] = []; let next = 0;
  await Promise.all([0, 1, 2].map(async () => { while (next < list.length) { const i = next++, b = list[i]; try { const p = await loadPlace(b.lat, b.lon, () => {}); out[i] = { surface: p.surface, ...outline(p.road, p.cornerAt) }; } catch (e) { out[i] = { error: String((e as Error).message) }; } } })); return out;
};

const page = await openPage(), pictures: [string, Buffer][] = [], read = async (name: string) => JSON.parse(await readFile(new URL(name, OUT), 'utf8').catch(() => '[]')), credit = new Set<string>(await read('credits.json'));
try {
  // any file of the app will do for this: no need to start the graphics
  await page.go('/src/app/told.ts'); const old: { id: string }[] = await read('shapes.json'), made = await page.run<{ error?: string }[]>(`(${outlines})(${JSON.stringify(some)})`, 4);
  const shapes = all.map((b) => { const i = some.indexOf(b), m = made[i]; if (m && !m.error) return { ...b, ...m }; if (m) { missed.push(b.name); console.log(`${b.name}: ${m.error}`); } return old.find((o) => o.id === b.id); }).filter(Boolean);
  if (!args.includes('--shapes')) {
    await page.go(`/#${some[0].lat},${some[0].lon}`); for (let i = 0; !(await page.run<boolean>('!!window.app')); i++) { if (i > 150) throw new Error('The app did not start'); await new Promise((r) => setTimeout(r, 200)); }
    for (const b of some) { const t = Date.now(); try { const p = await page.run<Awaited<ReturnType<typeof photograph>>>(`(${photograph})(${b.lat}, ${b.lon}, ${W}, ${H})`, 3), data = Buffer.from(p.url.split(',')[1], 'base64'); pictures.push([b.id, data]); for (const c of p.credit) credit.add(c); console.log(`${b.name}: ${p.how}, ${Math.round(data.length / 1024)} kB, ${((Date.now() - t) / 1000).toFixed(0)} s`); } catch (e) { missed.push(b.name); console.log(`${b.name}: ${(e as Error).message}`); } }
  }
  // written at the end, because a dev server that is running reloads its page for every new file
  await writeFile(new URL('shapes.json', OUT), `[\n${shapes.map((b) => JSON.stringify(b)).join(',\n')}\n]\n`); if (pictures.length) await writeFile(new URL('credits.json', OUT), `${JSON.stringify([...credit].sort(), null, 2)}\n`);
} finally { for (const [id, data] of pictures) await writeFile(new URL(`${id}.webp`, OUT), data); await page.close(); }
console.log(`Made ${some.length} shape${some.length === 1 ? '' : 's'}${pictures.length ? ` and ${pictures.length} picture${pictures.length === 1 ? '' : 's'}, ${Math.round(pictures.reduce((a, [, d]) => a + d.length, 0) / 1024)} kB` : ''}.`);
if (missed.length) { console.log(`Not made: ${missed.join(', ')}. What was there before stays, and a card without a picture shows its shape.`); }
process.exit(missed.length ? 1 : 0); // the server is still open
