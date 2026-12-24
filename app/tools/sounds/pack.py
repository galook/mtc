"""Cuts short pieces out of real recordings and packs them for the synthesiser in src/audio.

    python3 tools/sounds/pack.py <folder with the recordings> src/audio/real.bin

The recordings are CC0 (free for any use, no credit needed), from freesound.org/s/<number>, saved as <number>.ogg:
463842 BMW R 1200 GS idling and revving (thisisjoewells), 569555 blows on metal (Nox_Sound), 545544 an iron weight dragged over
and dropped on concrete (rsellick), 452587 a crowbar dragged over concrete (kyles), 550295 a motorcycle helmet dropped (adr1911),
707010 and 419116 bicycles falling over (MioMeg, NeoSpica), 71739 car tyres squealing (audible-edge). Needs numpy, scipy and ffmpeg.

The file: length of the header (4 bytes), the header as JSON, then the sound at 4 bits a sample (IMA ADPCM), one piece after another.
For the engine the header also says where each crank turn begins, so that single turns can be played at any engine speed.
"""
import json, struct, subprocess, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np, scipy.signal as sg
from scipy.ndimage import gaussian_filter1d, median_filter

SR, OUT = 48000, 32000
STEPS = [7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767]
MOVE = [-1, -1, -1, -1, 2, 4, 6, 8]
folder, target = sys.argv[1], sys.argv[2]


def load(n):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f'{folder}/{n}.ogg', '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(np.float64)


def band(x, a, b): return sg.sosfiltfilt(sg.butter(3, (a, b), 'band', fs=SR, output='sos'), x)
def high(x, a): return sg.sosfiltfilt(sg.butter(2, a, 'high', fs=SR, output='sos'), x)
def colour(x, points):
    """Makes the recording louder or quieter by `points` [Hz, dB], to undo what the microphone did."""
    f = [0] + [p[0] for p in points] + [SR / 2]; g = [points[0][1]] + [p[1] for p in points] + [points[-1][1]]; q = np.linspace(0, SR / 2, 1025)
    taps = sg.firwin2(2049, q, 10 ** (np.interp(np.log(q + 1), np.log(np.array(f) + 1), g) / 20), fs=SR); return sg.fftconvolve(x, taps, 'same')


# ---- the engine
def speed(x, t, lo, hi, w=0.22, tones=10):
    """Crank turns per second at `t`: the comb of overtones that fits best and leaves the least in between."""
    n = int(w * SR); a = max(0, int(t * SR - n / 2)); N = 1 << 17; Y = np.abs(np.fft.rfft(x[a:a + n] * np.hanning(n), N)) ** 0.6; k = np.arange(1, tones + 1); r = np.arange(lo, hi, 0.1)
    s = [Y[np.round(k * q * N / SR).astype(int)].sum() - 0.5 * Y[np.round((k - 0.5) * q * N / SR).astype(int)].sum() for q in r]; return r[int(np.argmax(s))]


def turns(x, t, f, reach=0.06):
    """Where each turn begins: about one turn after the last, moved to where it looks most like the last and like the one before, when the same cylinder fired."""
    y = band(x, 150, 1400); M = [int((t[0] + 0.03) * SR)]
    alike = lambda u, v: float(np.dot(u, v) / np.sqrt(np.dot(u, u) * np.dot(v, v) + 1e-20))
    while M[-1] / SR + 2.6 / np.interp(M[-1] / SR, t, f) < t[-1]:
        n = int(SR / np.interp(M[-1] / SR, t, f)); h = n // 2; a = M[-1]; m = int(n * reach); best = (-9.0, 0); cut = lambda p: y[p - h:p + h]
        for l in range(-m, m + 1):
            v = cut(a + n + l); c = alike(cut(a), v) if len(M) < 2 else 0.45 * alike(cut(a), v) + 0.55 * alike(cut(M[-2]), v); c -= 0.15 * (l / m) ** 2
            if c > best[0]: best = (c, l)
        M.append(a + n + best[1])
    return np.array(M)


def climb(x, middle, guess, lo, hi):
    """Follows the engine speed from a place where it is known to both ends of a piece."""
    def walk(ts):
        f, o = guess, []
        for t in ts: f = speed(x, t, f * 0.955, f * 1.045); o.append(f)
        return o
    back, on = np.arange(middle, lo, -0.04), np.arange(middle, hi, 0.04); t = np.r_[back[::-1][:-1], on]; f = np.r_[walk(back)[::-1][:-1], walk(on)]
    return turns(x, t, gaussian_filter1d(median_filter(f, 7), 1.5))


def engine(part):
    # the telephone that recorded it hears little below 200 Hz and too much above 1 kHz, compared with a studio recording of an R 1150 RT at the same revs
    raw = load(463842); x = high(colour(raw, [(60, 12), (180, 12), (330, 0), (500, 2), (750, 4), (1000, 1), (1400, -6), (2800, -13), (5600, -9), (11000, -14)]), 70)
    idle = np.arange(3.2, 11.2, 0.04)
    marks = turns(raw, idle, np.full(len(idle), 20.0), 0.12) if part == 0 else climb(raw, 19.0, 72.5, 16.7, 19.95) if part == 1 else climb(raw, 27.0, 58.3, 25.1, 28.1)
    a, b = marks[0] - int(0.06 * SR), marks[-1] + int(0.06 * SR); y = x[a:b]; m = marks - a
    loud = gaussian_filter1d(np.array([np.sqrt(np.mean(y[p:q] ** 2)) for p, q in zip(m[:-1], m[1:])]), 10); y = y / np.interp(np.arange(len(y)), m[:-1], loud) # as loud all along: how loud it is at which revs is up to the synthesiser
    return y * 0.16, np.round(m * OUT / SR).astype(int)


# ---- blows and scrapes: [recording, from, seconds]
HITS = {
    'clang': [(569555, 3.128, 0.55), (569555, 8.577, 0.55), (569555, 11.045, 0.6), (569555, 33.70, 0.55)],
    'long': [(569555, 23.49, 1.3), (569555, 26.70, 1.3)],
    'iron': [(545544, 6.722, 0.26), (545544, 13.289, 0.2), (545544, 18.695, 0.3)],
    'shell': [(550295, 4.80, 0.3), (550295, 5.83, 0.13), (550295, 17.96, 0.3), (550295, 35.22, 0.28), (550295, 40.47, 0.13), (550295, 62.35, 0.16)],
    'heap': [(707010, 0.742, 0.55), (419116, 0.10, 0.85), (452587, 20.82, 0.45), (452587, 21.725, 0.25)],
}
RUBS = {'scrape': [(545544, 14.55, 3.0), (452587, 17.05, 3.3), (452587, 22.55, 3.9)], 'squeal': [(71739, 4.0, 3.5)]}


def blow(n, at, long):
    x = high(load(n), 60); a = int(at * SR); k = int(long * SR); y = x[a:a + k].copy(); e = np.sqrt(np.convolve(y * y, np.ones(48) / 48, 'same')); top = e.max(); first = max(0, int(np.argmax(e > 0.12 * top)) - 40) # from just before it strikes
    y = y[first:]; y[:32] *= np.linspace(0, 1, 32); f = int(0.3 * len(y)); y[-f:] *= np.cos(np.linspace(0, np.pi / 2, f)) ** 2; return y / np.abs(y).max() * 0.9


def rub(n, at, long, low):
    x = high(load(n), low); y = x[int(at * SR):int((at + long) * SR)]; e = gaussian_filter1d(np.sqrt(np.convolve(y * y, np.ones(4800) / 4800, 'same')), 9600, mode='nearest'); y = y / e * 0.14; f = int(0.02 * SR); y[:f] *= np.linspace(0, 1, f); y[-f:] *= np.linspace(1, 0, f); return y # the slow swells of the hand that dragged it go, the hops stay


def squeeze(x):
    y = np.clip(np.round(np.clip(sg.resample_poly(x, OUT, SR), -0.98, 0.98) * 32767), -32768, 32767).astype(int); y = y[:len(y) // 2 * 2]; p, i, out, err = 0, 30, bytearray(), 0.0; half = 0
    for k, s in enumerate(y.tolist()):
        st = STEPS[i]; d = s - p; c = 8 if d < 0 else 0; d = abs(d); v = st >> 3
        if d >= st: c |= 4; d -= st; v += st
        if d >= st >> 1: c |= 2; d -= st >> 1; v += st >> 1
        if d >= st >> 2: c |= 1; v += st >> 2
        p = max(-32768, min(32767, p - v if c & 8 else p + v)); i = max(0, min(88, i + MOVE[c & 7])); err += (s - p) ** 2
        if k & 1: out.append(half | c << 4)
        else: half = c
    return bytes(out), len(y), 10 * np.log10(np.sum(y.astype(float) ** 2) / err)


head, data = {'rate': OUT, 'pieces': []}, b''
def put(kind, packed, marks=None):
    global data; b, n, clean = packed; piece = {'kind': kind, 'at': len(data), 'n': n}
    if marks is not None: piece['turns'] = [int(marks[0])] + [int(q) for q in np.diff(marks)]
    head['pieces'].append(piece); data += b; print(f'{kind:8s} {n / OUT:5.2f} s  {len(b) / 1024:6.1f} KB  noise {-clean:5.1f} dB', '' if marks is None else f'{len(marks)} turns, {60 * OUT / np.max(np.diff(marks)):.0f} to {60 * OUT / np.min(np.diff(marks)):.0f} rpm')
def make(job):
    how, q, low = job
    if how == 'engine': y, m = engine(q); return squeeze(y), m
    return squeeze(blow(*q) if how == 'blow' else rub(*q, low)), None


if __name__ == '__main__':
    jobs = [('engine', ('engine', i, 0)) for i in range(3)] + [(k, ('blow', q, 0)) for k, L in HITS.items() for q in L] + [(k, ('rub', q, 350 if k == 'squeal' else 90)) for k, L in RUBS.items() for q in L]
    with ProcessPoolExecutor(5) as pool:
        for (kind, _), (packed, marks) in zip(jobs, pool.map(make, [j for _, j in jobs])): put(kind, packed, marks)
    j = json.dumps(head, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4); open(target, 'wb').write(struct.pack('<I', len(j)) + j + data); print(f'{target}: {(4 + len(j) + len(data)) / 1024:.0f} KB')
