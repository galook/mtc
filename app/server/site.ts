import { createServer, type Server } from 'node:http';
import { canopyHandler } from './canopy.ts';
import { files } from './files.ts';
import { geoHandler } from './geo.ts';
import { guard, type Allowance, type Handler, type Kind } from './limits.ts';

export interface Site { /** folder with the built page */ dist: string; cacheDir: string; /** header a proxy in front puts the visitor's address in */ ipHeader?: string; allow?: Record<Kind, Allowance>; deadline?: number; /** stand in for the map services in tests */ handlers?: Handler[] }
/** The built page and the map services behind it, without Vite, with the limits a public address needs. */
export function site(o: Site): Server {
  const page = files(o.dist), maps = guard(o.handlers ?? [canopyHandler(o.cacheDir), geoHandler(o.cacheDir)], o);
  const srv = createServer({ maxHeaderSize: 16384, headersTimeout: 10e3, requestTimeout: 15e3, keepAliveTimeout: 15e3 }, (req, res) => {
    const no = (code: number, why: string) => { res.writeHead(code, { 'Content-Type': 'text/plain', Connection: 'close' }); res.end(why); };
    if (req.method !== 'GET' && req.method !== 'HEAD') return no(405, 'Only reading is possible here.'); if ((req.url ?? '').length > 2048) return no(414, 'That address is too long.');
    if (Number(req.headers['content-length'] ?? 0) > 0 || req.headers['transfer-encoding']) return no(413, 'Nothing can be sent here.');
    const fail = (e: unknown) => { console.error(e); if (res.headersSent) res.destroy(); else no(500, 'Something went wrong.'); }; Promise.resolve(maps(req, res, () => void page(req, res).catch(fail))).catch(fail);
  });
  srv.setTimeout(90e3); srv.maxConnections = 2000; return srv;
}
