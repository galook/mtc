import { Frame } from '../world/geo';
import { roadWidth } from '../world/place';
import { buildPath, nearest } from '../world/road';
import { driveSide } from '../world/sides';
import { loadTiles } from '../world/tiles';
import { pickTurn, RMIN, roadLine, type Hint } from '../world/turns';
import { outline, type Bend } from './bend';

/** What the map alone tells about a turn, ready long before the turn is built. There is no slope in it: that takes the terrain. */
export async function sketch(lat: number, lon: number, hint?: Hint): Promise<Bend | null> {
  const f = new Frame(lat, lon), side = driveSide(lat, lon), { ways } = await loadTiles(f, 580, undefined, false), t = pickTurn(ways, 0, 0, 45, { hint, side }) ?? pickTurn(ways, 0, 0, 130, { hint, side }); if (!t || t.kind === 'straight') return null;
  const l = roadLine(t, 408), r = buildPath(l.x, l.y, roadWidth(t.way.tags)[0] / 2, () => 0, 1, 12, undefined, RMIN), at = nearest(r, t.at[0], t.at[1], -1, { i: 0, t: 0, d: 0, dist: 0 }).i, [a, b] = t.names, { name, ref } = t.way.tags;
  return { lat, lon, hint, ...outline(r, at), grade: undefined, name: t.kind === 'corner' && a && b && a !== b ? `${a} into ${b}` : name ? name + (ref ? ` (${ref})` : '') : ref ? `Road ${ref}` : 'Unnamed road' };
}
