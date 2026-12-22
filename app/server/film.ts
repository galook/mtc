import { mkdir, open } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

/** Development server only: stores a ride handed over by `src/render/film.ts` in `film/<name>/scene.bin`, for tools/blender/film.py. */
export function film(): Plugin {
  return { name: 'film', apply: 'serve', configureServer(s) { s.middlewares.use('/film', async (q, r, next) => {
    if (q.method !== 'POST') return next(); const name = new URL(q.url ?? '/', 'http://x').searchParams.get('name') ?? '', from = q.headers.origin;
    // only this page may write here, and only under a plain name
    if (!/^[a-z0-9-]{1,60}$/.test(name) || (from && new URL(from).host !== q.headers.host)) { r.statusCode = 400; return r.end('Bad request'); }
    try { const dir = resolve(s.config.root, 'film', name); await mkdir(dir, { recursive: true }); const f = await open(resolve(dir, 'scene.bin'), 'w'); let n = 0; for await (const c of q) { await f.write(c); n += c.length; } await f.close(); r.setHeader('content-type', 'application/json'); r.end(JSON.stringify({ file: `film/${name}/scene.bin`, bytes: n })); } catch (e) { r.statusCode = 500; r.end(String((e as Error).message)); }
  }); } };
}
