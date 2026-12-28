import type { Mode } from '../sim';

/** Who can ride, in the words used wherever that is chosen. */
export const RIDERS: [Mode, string][] = [['auto', 'Computer'], ['assist', 'You, assisted'], ['raw', 'You, no help']];
const KEY = 'turn-sim.rider', known = (m: unknown): m is Mode => RIDERS.some(([v]) => v === m);

/** Who rides, as chosen last in this browser. */
export class Rider {
  now: Mode = 'auto'; /** How the user rides when they do it themselves */ own: Mode = 'assist';
  constructor() { try { const k = JSON.parse(localStorage.getItem(KEY) ?? '{}'); if (known(k?.now)) this.now = k.now; if (known(k?.own) && k.own !== 'auto') this.own = k.own; } catch { /* nothing kept, or not allowed to look */ } }
  choose(m: Mode) { this.now = m; if (m !== 'auto') this.own = m; try { localStorage.setItem(KEY, JSON.stringify({ now: m, own: this.own })); } catch { /* it holds until the page closes */ } }
}
