import type { IncomingMessage, ServerResponse } from 'node:http';

export type Handler = (req: IncomingMessage, res: ServerResponse, next: () => void) => unknown;
/** What one visitor may ask for: this many at once, then so many a second. And how many the server works on at the same time, and lets wait. */
export interface Allowance { burst: number; perSecond: number; together: number; waiting: number }
export type Kind = 'tile' | 'osm' | 'search' | 'canopy';
/** Building one bend takes 150 to 450 tiles, one road request and up to two tree requests: the surroundings, and the distance in countries that can send it. */
export const PUBLIC: Record<Kind, Allowance> = {
  tile: { burst: 1500, perSecond: 15, together: 64, waiting: 1000 },
  osm: { burst: 10, perSecond: 1 / 6, together: 4, waiting: 20 },
  search: { burst: 20, perSecond: 1, together: 6, waiting: 30 },
  canopy: { burst: 12, perSecond: 2 / 15, together: 2, waiting: 10 }, // reads and compares large pictures, so it needs a lot of memory
};
const kindOf = (path: string): Kind | null => (path.startsWith('/geo/tile/') ? 'tile' : path === '/geo/osm' ? 'osm' : path === '/geo/search' ? 'search' : path === '/canopy' ? 'canopy' : null);

/** Counts what each visitor has left. Forgets a visitor once everything has filled up again. */
export class Budget {
  private left = new Map<string, { n: number; at: number }>();
  private burst: number; private perSecond: number; private most: number;
  constructor(burst: number, perSecond: number, most = 50000) { this.burst = burst; this.perSecond = perSecond; this.most = most; }
  /** 0 when the request may go ahead, otherwise the seconds to wait. */
  take(who: string, now = Date.now()): number {
    const e = this.left.get(who), n = e ? Math.min(this.burst, e.n + ((now - e.at) / 1000) * this.perSecond) : this.burst; this.left.delete(who); if (this.left.size >= this.most) this.tidy(now);
    this.left.set(who, { n: n >= 1 ? n - 1 : n, at: now }); return n >= 1 ? 0 : Math.ceil((1 - n) / this.perSecond);
  }
  private tidy(now: number) { for (const [k, e] of this.left) if (e.n + ((now - e.at) / 1000) * this.perSecond >= this.burst) this.left.delete(k); for (const k of this.left.keys()) { if (this.left.size < this.most) break; this.left.delete(k); } }
}
/** Lets a few pieces of work run and holds the rest in a line that has an end. */
export class Line {
  private busy = 0; private queue: (() => void)[] = [];
  private together: number; private waiting: number;
  constructor(together: number, waiting: number) { this.together = together; this.waiting = waiting; }
  /** The turn comes when the promise resolves. Null when the line is full. */
  enter(gone: AbortSignal): Promise<boolean> | null {
    if (this.busy < this.together) { this.busy++; return Promise.resolve(true); } if (this.queue.length >= this.waiting) return null;
    return new Promise((ok) => { const go = () => { gone.removeEventListener('abort', left); ok(true); }, left = () => { this.queue.splice(this.queue.indexOf(go), 1); ok(false); }; this.queue.push(go); gone.addEventListener('abort', left, { once: true }); });
  }
  leave() { const next = this.queue.shift(); if (next) next(); else this.busy--; }
}

/** One visitor is one IPv4 address, or one IPv6 network, since those come with more addresses than anyone could count. */
export function visitor(req: IncomingMessage, header?: string): string {
  // behind a proxy, only the last address in the header was written by the proxy itself
  const said = header ? String(req.headers[header.toLowerCase()] ?? '').split(',').at(-1)!.trim() : '', ip = (said || req.socket.remoteAddress || '?').replace(/^::ffff:(?=\d+\.)/i, ''); if (!ip.includes(':')) return ip;
  const [a, b] = ip.split('%')[0].split('::'), head = a ? a.split(':') : [], tail = b ? b.split(':') : []; return [...head, ...(b === undefined ? [] : Array(Math.max(0, 8 - head.length - tail.length)).fill('0')), ...tail].slice(0, 4).map((h) => h.replace(/^0+(?=.)/, '')).join(':');
}

/** Puts a public face on the handlers: who may ask, how much, how often and how long it may take. */
export function guard(handlers: Handler[], o: { allow?: Record<Kind, Allowance>; ipHeader?: string; deadline?: number } = {}): Handler {
  const allow = o.allow ?? PUBLIC, kinds = Object.keys(allow) as Kind[], budgets = Object.fromEntries(kinds.map((k) => [k, new Budget(allow[k].burst, allow[k].perSecond)])) as Record<Kind, Budget>, lines = Object.fromEntries(kinds.map((k) => [k, new Line(allow[k].together, allow[k].waiting)])) as Record<Kind, Line>;
  return async (req, res, next) => {
    const url = req.url ?? '/', path = url.split('?')[0], kind = kindOf(path), no = (code: number, why: string, wait?: number) => { if (wait) res.setHeader('Retry-After', String(wait)); res.statusCode = code; res.end(why); };
    if (!kind) return next();
    // Nothing from a map service may ever run as a page of this site, and other sites are not to use it as their tile server.
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox"); res.setHeader('Cross-Origin-Resource-Policy', 'same-origin'); res.setHeader('Cache-Control', 'no-store');
    if (req.headers['sec-fetch-site'] === 'cross-site') return no(403, 'This address only serves its own page.');
    const t = /^\/geo\/tile\/\w+\/(\d+)\/(\d+)\/(\d+)$/.exec(path); if (kind === 'tile' && (!t || +t[1] > 20 || +t[2] >= 2 ** +t[1] || +t[3] >= 2 ** +t[1])) return no(400, 'There is no such tile.');
    const wait = budgets[kind].take(visitor(req, o.ipHeader)); if (wait) return no(429, 'Too many requests. Try again in a moment.', wait);
    const gone = new AbortController(); res.once('close', () => gone.abort()); const turn = lines[kind].enter(gone.signal); if (!turn) return no(503, 'The server is busy. Try again in a moment.', 10); if (!(await turn)) return;
    // The work itself goes on after the visitor was sent away, so that its result is kept for the next one. Its place in the line stays taken until it is done.
    res.on('error', () => {}); const timer = setTimeout(() => { if (!res.headersSent) no(504, 'The map services are slow right now. Try again in a moment.'); }, o.deadline ?? 60000);
    try { let i = 0; const go = async (): Promise<unknown> => (i < handlers.length ? handlers[i++](req, res, go) : no(404, 'Not found')); await go(); } finally { clearTimeout(timer); lines[kind].leave(); }
  };
}
