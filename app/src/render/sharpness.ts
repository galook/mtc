/** What a picture may take when they are drawn without a break [ms]. A 60 Hz screen leaves 16.7: below ROOM there is time left over, above FULL there is not enough. */
const ROOM = 16, FULL = 18;
/** The part of it that does not depend on the number of pixels [ms] */
const FIXED = 5;
/** Up to here every picture of a 60 Hz screen came in time, from here on the ride is not smooth, and from here on it is a slide show [ms]. */
const EVEN = 17.5, SLOW = 21.5, CRAWL = 33;
/** Pictures in one look at how it goes */
const LOOK = 60;
const middle = (l: number[]) => [...l].sort((a, b) => a - b)[l.length >> 1];

/**
 * How many pixels are drawn for each point of the screen, traded against smoothness. A new number makes every picture
 * buffer again and holds the ride up for a moment. So it is measured before the ride, with nobody watching. During a
 * ride it only goes down, and only when that really stutters; trying for more waits until the picture jumps anyway.
 */
export class Sharpness {
  private gaps: number[] = []; /** Looks since the last change, and how many of the last ones in a row were slow, or even */ private looks = 0; private slow = 0; private even = 0;
  /** What proved too much, and how long that counts [ms] */ private lid = Infinity; private until = 0; private wait = 30e3;
  /** The number before the last change during a ride, and how long pictures took then, if that change was one down */ private before = 0; private felt = 0;
  /** `most` is what the screen can show. */
  constructor(public now: number, private most: () => number, private least = 0.75) {}
  private go(to: number, at: number, step: number): boolean { to = Math.max(this.least, Math.min(this.most(), at < this.until ? this.lid : Infinity, to)); this.gaps = []; this.slow = this.even = this.looks = 0; if (Math.abs(to / this.now - 1) < step) return false; this.now = to; return true; }
  /** Before a ride: a picture was found to take `ms`. Like the others it returns whether the sharpness changed. */
  measured(ms: number, at: number): boolean { this.before = this.felt = 0; return (ms < ROOM || ms > FULL) && this.go(this.now * Math.sqrt(Math.max(0.4, Math.min(2, (ROOM - FIXED) / Math.max(1, ms - FIXED)))), at, 0.04); }
  /** The picture is about to jump, for example to the start of the ride: the moment to try a little more, or to take the last change back if it did no good. */
  jump(at: number): boolean {
    const was = this.now, back = this.before; if (this.even >= 5) { this.felt = 0; if (!this.go(was * 1.1, at, 0.03)) return false; this.before = was; return true; }
    if (!back || this.even || !this.looks) return false; if (back < was) this.stop(at); else this.until = 0; this.before = 0; return this.go(back, at, 0);
  }
  /** The present number is too much for a while. */
  private stop(at: number) { this.lid = this.now * 0.95; this.until = at + (this.wait = Math.min(240e3, this.wait * 2)); }
  /** After every picture: the time since the one before [ms]. */
  drawn(gap: number, at: number): boolean {
    this.gaps.push(gap); if (this.gaps.length < LOOK) return false; const m = middle(this.gaps); this.gaps = []; this.looks++; this.slow = m > SLOW ? this.slow + 1 : 0; this.even = m < EVEN ? this.even + 1 : 0; if (this.even) this.felt = 0;
    if ((this.slow < 2 && m < CRAWL) || this.now <= this.least) return false;
    // fewer pixels did not help the last time, so they are not what takes so long: a browser that saves power shows 30 a second whatever is drawn
    if (this.felt && Math.abs(m / this.felt - 1) < 0.07) return false;
    this.stop(at); this.before = this.now; this.felt = m; return this.go(this.now * Math.max(0.7, Math.min(0.9, Math.sqrt(EVEN / m))), at, 0);
  }
}
