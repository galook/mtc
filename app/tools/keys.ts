// Every real bend both ways with keys only: bun tools/keys.ts [from] [to]; RAW=1 without help, WILD=1 swerves about, T=1 traces, C='{"water":0.5}' sets conditions
import { ROADS } from '../tests/roads';
import { keysRide, personRide, wild } from '../tests/keys';
for (let i = Number(process.argv[2] ?? 0); i < Number(process.argv[3] ?? ROADS.length); i++) for (const back of [false, true]) { const o = { c: JSON.parse(process.env.C ?? '{}'), log: process.env.T ? console.log : undefined }, s = process.env.RAW ? personRide(i, back, o) : keysRide(i, back, { ...o, steer: process.env.WILD ? wild(i * 2 + Number(back)) : undefined }); console.log(`${ROADS[i].name} ${back ? 'back' : 'there'}: ${s.outcome} ${s.time.toFixed(1)}s lean ${(s.maxLean * 57.3).toFixed(0)}`); }
