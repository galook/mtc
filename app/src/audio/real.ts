/** Short pieces of real recordings, packed by `tools/sounds/pack.py`, which also says where they come from. No Web Audio in here either. */
export const KINDS_OF_PIECE = ['engine', 'clang', 'long', 'iron', 'shell', 'heap', 'scrape', 'squeal'] as const;
export type PieceKind = (typeof KINDS_OF_PIECE)[number];
export interface Piece { kind: PieceKind; sound: Float32Array; /** Engine only: the sample at which each crank turn begins */ turns: Int32Array }
export interface Real { /** samples per second */ rate: number; pieces: Piece[] }

const STEPS = '7 8 9 10 11 12 13 14 16 17 19 21 23 25 28 31 34 37 41 45 50 55 60 66 73 80 88 97 107 118 130 143 157 173 190 209 230 253 279 307 337 371 408 449 494 544 598 658 724 796 876 963 1060 1166 1282 1411 1552 1707 1878 2066 2272 2499 2749 3024 3327 3660 4026 4428 4871 5358 5894 6484 7132 7845 8630 9493 10442 11487 12635 13899 15289 16818 18500 20350 22385 24623 27086 29794 32767'.split(' ').map(Number);
const MOVE = [-1, -1, -1, -1, 2, 4, 6, 8];

/** Unpacks the file, which takes about a hundredth of a second. Throws when it is damaged. */
export function unpack(file: ArrayBuffer): Real {
  const long = new DataView(file).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, long))) as { rate: number; pieces: { kind: PieceKind; at: number; n: number; turns?: number[] }[] }, data = new Uint8Array(file, 4 + long);
  return { rate: head.rate, pieces: head.pieces.map(({ kind, at, n, turns = [] }) => {
    if (at + n / 2 > data.length) throw new Error('the sounds are cut short'); const sound = new Float32Array(n); let p = 0, i = 30;
    for (let k = 0; k < n; k++) { const b = data[at + (k >> 1)], c = k & 1 ? b >> 4 : b & 15, s = STEPS[i]; let d = s >> 3; if (c & 4) d += s; if (c & 2) d += s >> 1; if (c & 1) d += s >> 2; p = Math.max(-32768, Math.min(32767, c & 8 ? p - d : p + d)); i = Math.max(0, Math.min(88, i + MOVE[c & 7])); sound[k] = p / 32768; }
    let t = 0; return { kind, sound, turns: Int32Array.from(turns, (q) => (t += q)) };
  }) };
}

/** The sound between two samples. */
export const peek = (d: Float32Array, at: number) => { if (at < 1 || at >= d.length - 3) return 0; const i = at | 0, f = at - i, a = d[i - 1], b = d[i], c = d[i + 1], e = d[i + 2], k = 0.5 * (c - a), m = a - 2.5 * b + 2 * c - 0.5 * e; return (((0.5 * (e - a) + 1.5 * (b - c)) * f + m) * f + k) * f + b; };
