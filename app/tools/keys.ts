// Every real bend both ways with keys only: bun tools/keys.ts [from] [to]; MOVE=1 swerves about, T=1 traces, C='{"water":0.5}' sets conditions
import { ROADS } from '../tests/roads';
import { keysRide } from '../tests/keys';
for (let i = Number(process.argv[2] ?? 0); i < Number(process.argv[3] ?? ROADS.length); i++) for (const back of [false, true]) { const s = keysRide(i, back, { c: JSON.parse(process.env.C ?? '{}'), move: !!process.env.MOVE, log: process.env.T ? console.log : undefined }); console.log(`${ROADS[i].name} ${back ? 'back' : 'there'}: ${s.outcome} ${s.time.toFixed(1)}s lean ${(s.maxLean * 57.3).toFixed(0)}`); }
