import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const CHROME = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/usr/bin/google-chrome', '/usr/bin/chromium', 'C:/Program Files/Google/Chrome/Application/chrome.exe'], ROOT = new URL('..', import.meta.url).pathname;

export interface Page { /** Opens an address of the app */ go(path: string): Promise<void>; /** Runs code in the page and returns the result */ run<T>(code: string, minutes?: number): Promise<T>; /** Stops Chrome. The server runs on until the tool exits: closing it can hang for good on a request that never ended */ close(): Promise<void> }
/** Serves the app and opens it in a hidden Chrome. The server ignores file changes, so work on the app meanwhile does not disturb it. Every run has a port of its own: Bun lets two servers share one, and then a tool gets pages from somebody else's folder. */
export async function openPage(): Promise<Page> {
  const chrome = CHROME.find((p) => p && existsSync(p)); if (!chrome) throw new Error('Google Chrome was not found. Set CHROME to its path.');
  process.chdir(ROOT); const server = await createServer({ root: ROOT, logLevel: 'error', server: { port: 20000 + (process.pid % 20000), strictPort: true, hmr: false, watch: null } }); await server.listen();
  const dir = await mkdtemp(join(tmpdir(), 'turn-sim-')), c = spawn(chrome, ['--headless=new', `--user-data-dir=${dir}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--window-size=1280,720', '--mute-audio', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const close = async () => { if (c.exitCode === null && c.signalCode === null) { const gone = new Promise((r) => c.on('exit', r)); c.kill(); await gone; } await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); };
  try {
    const port = await new Promise<string>((ok, no) => { let all = ''; c.stderr.on('data', (d) => { all += d; const m = /ws:\/\/[^:]+:(\d+)/.exec(all); if (m) ok(m[1]); }); c.on('exit', () => no(new Error(`Chrome stopped: ${all}`))); });
    const tab = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json() as { webSocketDebuggerUrl: string }, ws = new WebSocket(tab.webSocketDebuggerUrl), wait = new Map<number, (m: any) => void>(); let id = 0;
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; }); ws.onmessage = (e) => { const m = JSON.parse(String(e.data)); wait.get(m.id)?.(m); wait.delete(m.id); };
    const send = (method: string, params: object = {}, minutes = 1) => new Promise<any>((ok, no) => { const late = setTimeout(() => no(new Error('The page took too long')), minutes * 60000); wait.set(++id, (m) => { clearTimeout(late); if (m.error) no(new Error(m.error.message)); else ok(m.result); }); ws.send(JSON.stringify({ id, method, params })); });
    return {
      close, send, go: async (path) => { await send('Page.navigate', { url: new URL(path, server.resolvedUrls!.local[0]).href }); },
      run: async (expression, minutes) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, minutes); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split('\n')[0] ?? 'The page failed'); return r.result.value; },
    };
  } catch (e) { await close(); throw e; }
}
export interface Page { /** Any other command of Chrome's debugging protocol */ send(method: string, params?: object, minutes?: number): Promise<any> }
