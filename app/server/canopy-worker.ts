// One request for tree heights, away from the thread that answers visitors. Started by aside() in canopy.ts.
import { parentPort, workerData } from 'node:worker_threads';
import { canopy, type Want } from './canopy.ts';

canopy(workerData as Want).then((h) => parentPort!.postMessage(h), (e) => parentPort!.postMessage({ error: String((e as Error)?.message ?? e) }));
