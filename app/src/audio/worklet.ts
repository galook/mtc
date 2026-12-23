import type { Real } from './real';
import { Synth } from './synth';

// The browser's sound thread. TypeScript's page types do not describe it.
declare const sampleRate: number; declare const currentTime: number;
declare const registerProcessor: (name: string, c: unknown) => void;
declare class AudioWorkletProcessor { readonly port: MessagePort; constructor(o?: unknown); }

/** A ride written down in advance, for rendering faster than it plays: when, and what `Synth.control` is told. */
export type Script = { at: number; say: Float32Array }[];
class Ride extends AudioWorkletProcessor {
  private synth = new Synth(sampleRate); private script: Script; private next = 0;
  constructor(o?: { processorOptions?: { script?: Script } }) { super(o); this.script = o?.processorOptions?.script ?? []; this.port.onmessage = (e: MessageEvent<Float32Array | Real>) => { if (e.data instanceof Float32Array) this.synth.control(e.data); else this.synth.learn(e.data); }; }
  process(_in: Float32Array[][], out: Float32Array[][]) {
    const [L, R] = out[0]; while (this.next < this.script.length && this.script[this.next].at <= currentTime + 1e-9) this.synth.control(this.script[this.next++].say);
    if (L) this.synth.render(L, R ?? L); return true;
  }
}
registerProcessor('ride', Ride);
