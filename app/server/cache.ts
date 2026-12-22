import { mkdir, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { trouble } from './reach.ts';

/** Only files with the names geo.ts and canopy.ts give them are ever touched: aa/<40 hex digits> and canopy/<40 hex digits>, or what is left of one half written. */
const FOLDER = /^([0-9a-f]{2}|canopy)$/, FILE = /^[0-9a-f]{40}$/, HALF = /^[0-9a-f]{40}\.[\w.]+$/;

/** Removes map data that is too old, then what was not used for the longest time until the folder is well below its limit. */
export async function sweep(dir: string, maxBytes: number, maxDays: number, now = Date.now()): Promise<{ bytes: number; removed: number }> {
  const all: { f: string; size: number; used: number }[] = []; let bytes = 0, removed = 0; const drop = async (f: string) => { try { await unlink(f); removed++; return true; } catch { return false; } };
  for (const d of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (!d.isDirectory() || !FOLDER.test(d.name)) continue;
    for (const e of await readdir(join(dir, d.name), { withFileTypes: true }).catch(() => [])) {
      if (!e.isFile() || !(FILE.test(e.name) || HALF.test(e.name))) continue; const f = join(dir, d.name, e.name), s = await stat(f).catch(() => null); if (!s) continue;
      if (now - s.mtimeMs > (HALF.test(e.name) ? 3600e3 : maxDays * 86400e3)) { if (await drop(f)) continue; }
      bytes += s.size; if (FILE.test(e.name)) all.push({ f, size: s.size, used: Math.max(s.atimeMs, s.mtimeMs) });
    }
  }
  if (bytes > maxBytes) for (const e of all.sort((a, b) => a.used - b.used)) { if (bytes <= maxBytes * 0.9) break; if (await drop(e.f)) bytes -= e.size; }
  return { bytes, removed };
}
/** Keeps a file, whole or not at all. A full or locked disk only means that the same thing is fetched again next time: whoever asked for it still gets it. */
export async function keep(f: string, data: Buffer): Promise<void> {
  const half = `${f}.${process.pid}.${Math.random().toString(36).slice(2)}`;
  try { await mkdir(dirname(f), { recursive: true }); await writeFile(half, data); await rename(half, f); } catch (e) { trouble('Keeping map data', String((e as Error).message)); await unlink(half).catch(() => {}); }
}
