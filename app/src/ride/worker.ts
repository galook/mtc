import { Desk, type ToWorker } from './desk';

// A message to itself lets waiting messages in first, without the delay of a timer.
const bell = new MessageChannel(); let wake: (() => void) | null = null; bell.port1.onmessage = () => { const w = wake; wake = null; w?.(); };
const desk = new Desk((m) => postMessage(m), () => new Promise((r) => { wake = r; bell.port2.postMessage(0); }));
addEventListener('message', (e: MessageEvent<ToWorker>) => desk.take(e.data));
