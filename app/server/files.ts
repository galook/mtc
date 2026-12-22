import { readdirSync, readFileSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav' };
const PACK = /^\.(html|js|css|json|svg|glb|wasm|wav)$/, br = promisify(brotliCompress), gz = promisify(gzip);
interface File { body: Buffer; type: string; tag: string; keep: string; packed: Map<string, Promise<Buffer>> }

/** Serves a built folder from memory. Only files found at the start exist, so no address can lead out of the folder. */
export function files(dir: string) {
  const all = new Map<string, File>(); for (const e of readdirSync(dir, { recursive: true, withFileTypes: true })) if (e.isFile()) {
    const f = join(e.parentPath, e.name), s = statSync(f), path = '/' + f.slice(dir.length).split(/[\\/]/).filter(Boolean).join('/'), ext = extname(f);
    all.set(path, { body: readFileSync(f), type: TYPES[ext] ?? 'application/octet-stream', tag: `"${s.size.toString(36)}-${Math.round(s.mtimeMs).toString(36)}"`, packed: new Map(),
      // files in assets/ carry a fingerprint of their content in the name
      keep: path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : ext === '.html' ? 'no-cache' : 'public, max-age=86400' });
  }
  const pack = (f: File, how: string) => { let p = f.packed.get(how); if (!p) f.packed.set(how, (p = how === 'br' ? br(f.body, { params: { [constants.BROTLI_PARAM_QUALITY]: 9, [constants.BROTLI_PARAM_SIZE_HINT]: f.body.length } }) : gz(f.body))); return p; };
  return async (req: IncomingMessage, res: ServerResponse) => {
    let path = (req.url ?? '/').split('?')[0]; try { path = decodeURIComponent(path); } catch { /* stays as it is, and is not found */ } if (path === '/') path = '/index.html';
    const f = all.get(path); if (!f) { res.statusCode = 404; res.setHeader('Content-Type', 'text/plain'); res.end('Not found'); return; }
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin'); res.setHeader('Cache-Control', f.keep); res.setHeader('ETag', f.tag); if (PACK.test(extname(path))) res.setHeader('Vary', 'Accept-Encoding');
    if (req.headers['if-none-match']?.includes(f.tag)) { res.statusCode = 304; res.end(); return; }
    const takes = String(req.headers['accept-encoding'] ?? ''), how = !PACK.test(extname(path)) ? '' : /\bbr\b/.test(takes) ? 'br' : /\bgzip\b/.test(takes) ? 'gzip' : ''; let body = f.body; if (how) { body = await pack(f, how); res.setHeader('Content-Encoding', how); }
    res.setHeader('Content-Type', f.type); res.setHeader('Content-Length', body.length); res.end(req.method === 'HEAD' ? undefined : body);
  };
}
