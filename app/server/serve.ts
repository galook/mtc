// The app without Vite: pnpm build, then pnpm start. The README lists what can be set.
import { access, constants, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { sweep } from './cache.ts';
import { dailyLimits } from './reach.ts';
import { site } from './site.ts';

const E = process.env, root = resolve(import.meta.dirname, '..'), stop = (why: string): never => { console.error(why); process.exit(1); };
const number = (name: string, usual: number, min: number, max: number) => { const t = E[name]; if (!t) return usual; const v = Number(t); return Number.isFinite(v) && v >= min && v <= max ? v : stop(`${name} has to be a number from ${min} to ${max}.`); };
const port = number('PORT', 5201, 1, 65535), host = E.HOST || 'localhost', cacheDir = resolve(E.CACHE_DIR || join(root, '.cache-public')), maxBytes = number('CACHE_MB', 2000, 50, 1e6) * 2 ** 20, maxDays = number('CACHE_DAYS', 30, 1, 3650), dist = join(root, 'dist');
await access(join(dist, 'index.html')).catch(() => stop('There is no built page yet. Run pnpm build first.'));
await mkdir(cacheDir, { recursive: true }).then(() => access(cacheDir, constants.W_OK)).catch(() => stop(`Cannot write to ${cacheDir}.`));
dailyLimits();
let sweeping = false; const tidy = async () => { if (sweeping) return; sweeping = true; try { const r = await sweep(cacheDir, maxBytes, maxDays); if (r.removed) console.log(`Map data: removed ${r.removed} files, ${Math.round(r.bytes / 2 ** 20)} MB left`); } catch (e) { console.error(e); } finally { sweeping = false; } };
await tidy(); setInterval(tidy, 120e3).unref();
const srv = site({ dist, cacheDir, ipHeader: E.CLIENT_IP_HEADER || undefined });
srv.on('error', (e: NodeJS.ErrnoException) => stop(e.code === 'EADDRINUSE' ? `Port ${port} is taken. Set PORT to another one.` : String(e)));
srv.listen(port, host, () => console.log(`Turn simulator on http://${host.includes(':') ? `[${host}]` : host}:${port}`));
for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => { srv.close(() => process.exit(0)); srv.closeIdleConnections(); setTimeout(() => process.exit(0), 5000).unref(); });
