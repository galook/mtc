type Kid = Node | string | null | undefined | false;
/** Small element builder. Text always goes in as text, never as markup. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (v === undefined || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener); else if (k === 'class') e.className = String(v); else if (k in e && k !== 'list') (e as any)[k] = v; else e.setAttribute(k, String(v)); }
  for (const c of kids) if (c) e.append(c); return e;
}
const NS = 'http://www.w3.org/2000/svg';
export function s(tag: string, a: Record<string, string | number> = {}, ...kids: (Node | string)[]): SVGElement { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v)); e.append(...kids); return e; }
const ICON: Record<string, string> = {
  more: 'M7 10l5 5 5-5',
  play: 'M7 5l11 7-11 7z', pause: 'M8 5v14M16 5v14', restart: 'M4 12a8 8 0 1 0 2.6-5.9M4 4v4h4', map: 'M9 4L3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5zM9 4v13.5M15 6.5V20', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4', flip: 'M7 4L3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7', plus: 'M12 5v14M5 12h14', close: 'M6 6l12 12M18 6L6 18', hide: 'M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4',
};
export const icon = (n: string) => s('svg', { viewBox: '0 0 24 24', width: 16, height: 16, fill: n === 'play' ? 'currentColor' : 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, s('path', { d: ICON[n] }));
export type How = 'measured' | 'derived' | 'estimated';
export const how = (w: How) => h('i', { class: `how ${w}`, title: w[0].toUpperCase() + w.slice(1), role: 'img', 'aria-label': w });
/** One choice out of a few, as a row of buttons. */
export function segmented<T extends string>(label: string, opts: [T, string][], value: T, on: (v: T) => void) {
  const el = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label }), set = (v: T) => { for (const b of el.children as any) b.setAttribute('aria-checked', String(b.dataset.v === v)); };
  for (const [v, t] of opts) { const b = h('button', { type: 'button', role: 'radio', onclick: () => { set(v); on(v); } }, t); b.dataset.v = v; el.append(b); } set(value); return { el, set };
}
/** Lets the page draw what was just changed before it is kept busy again. A page nobody sees draws nothing, so it does not wait for that. */
export const shown = () => new Promise<void>((r) => { if (document.hidden) { setTimeout(r); return; } const late = setTimeout(r, 100); requestAnimationFrame(() => setTimeout(() => { clearTimeout(late); r(); })); });
