/**
 * Motorcycle parameters. Coordinates: x forward, y left, z up, origin on the
 * ground below the rear axle (the paper uses z down, so signs are flipped here).
 *
 * Source "sharp2004": Sharp, Evangelou, Limebeer, "Advances in the Modelling of
 * Motorcycle Dynamics", Multibody System Dynamics 12 (2004), Tables I-III, A.I-A.VIII.
 */
export type Provenance = 'measured' | 'derived' | 'estimated';

export interface TyreParams {
  name: string;
  fz0: number; r0: number;            // nominal load [N], crown radius [m]
  // longitudinal (Table I, scaled per section 4.5)
  cx: number; pDx1: number; pDx2: number; pEx: [number, number, number, number]; pKx: [number, number, number];
  // lateral (Table II)
  cy: number; pDy: [number, number, number]; pEy: [number, number, number]; // pEy1, pEy2, pEy4
  pKy: [number, number, number, number, number, number, number]; cg: number; eg: number;
  // aligning moment (Table III)
  ct: number; qBz: [number, number, number, number]; // 1,2,5,6
  qBr: [number, number];                              // 9,10
  qDz: [number, number, number, number];              // 1,2,3,4
  qDr: [number, number, number, number];              // 8,9,10,11
  qEz: [number, number, number];                      // 1,2,5
  qHz: [number, number];                              // 3,4
  // relaxation length: sigma = Kya * (a + b V + c V^2)
  relax: [number, number, number];
  radialK: number;                    // [N/m]
}

const LONG = { cx: 1.6064, pEx: [0.0263, 0.27056, -0.0769, 1.1268] as [number, number, number, number], pKx: [25.94, -4.233, 0.3369] as [number, number, number] };

export const TYRE_160_70: TyreParams = {
  name: '160/70', fz0: 1600, r0: 0.08, ...LONG, pDx1: 1.2017, pDx2: -0.0922,
  cy: 0.93921, pDy: [1.1524, -0.01794, -0.06531], pEy: [-0.94635, -0.09845, -1.6416],
  pKy: [26.601, 1.0167, 1.4989, 0.52567, -0.24064, 0.7667, 0], cg: 0.50732, eg: -4.7481,
  ct: 1.3115, qBz: [10.354, 4.3004, -0.34033, -0.13202], qBr: [10.118, -1.0508],
  qDz: [0.20059, 0.05282, -0.21116, -0.15941], qDr: [0.30941, 0, 0.10037, 0],
  qEz: [-3.9247, 10.809, 0.9836], qHz: [-0.04908, 0],
  relax: [9.694e-6, -1.333e-8, 1.898e-9], radialK: 141000,
};
export const TYRE_120_70: TyreParams = {
  name: '120/70 front', fz0: 1100, r0: 0.06, ...LONG, pDx1: 1.381, pDx2: -0.04143,
  cy: 0.8327, pDy: [1.3, 0, 0], pEy: [-1.2556, -3.2068, -3.998],
  pKy: [22.841, 2.1578, 2.5058, -0.08088, -0.22882, 0.69677, -0.03077], cg: 0.86765, eg: -15.815,
  ct: 1.0917, qBz: [10.486, -0.001154, -0.68973, 1.0411], qBr: [27.445, -1.0792],
  qDz: [0.19796, 0.06563, 0.2199, 0.21866], qDr: [0.3682, 0.1218, 0.25439, -0.17873],
  qEz: [-0.91586, 0.11625, 1.4387], qHz: [-0.003789, -0.01557],
  relax: [8.633e-6, 3.725e-8, 8.389e-10], radialK: 130000,
};
export const TYRE_180_55: TyreParams = {
  name: '180/55 rear', fz0: 1600, r0: 0.09, ...LONG, pDx1: 1.355, pDx2: -0.0603,
  cy: 0.9, pDy: [1.3, 0, 0], pEy: [-2.2227, -1.669, -4.288],
  pKy: [15.791, 1.6935, 1.4604, 0.669, 0.18708, 0.45512, 0.013293], cg: 0.61397, eg: -19.99,
  ct: 1.3153, qBz: [10.041, -1.61e-8, -0.76784, 0.73422], qBr: [16.39, -0.35549],
  qDz: [0.26331, 0.030987, -0.62013, 0.98524], qDr: [0.50453, 0.36312, -0.19168, -0.40709],
  qEz: [-0.19924, -0.017638, 3.6511], qHz: [-0.028448, -0.009862],
  relax: [9.694e-6, -1.333e-8, 1.898e-9], radialK: 141000,
};

/** A part that can touch the road: link 0 is the frame, 2 the handlebars. */
export interface HardPoint { link: number; p: [number, number, number]; kind: 'peg' | 'case' | 'bar' | 'body' }
/** Shaft drive with a gearbox. `leff` is the swingarm length the torque arm makes the drive behave like. */
export interface Shaft { ratios: number[]; primary: number; final: number; torque: [number, number][]; drag: [number, number]; eff: number; leff: number }

export interface BikeParams {
  hard: HardPoint[];
  /** Direction the front wheel moves in, from vertical. Left out for a telescopic fork, where it is the rake. */
  slide?: number;
  /** Shock bolted straight to the swingarm at rodSwing, with preload worked out from the static load. */
  directShock?: boolean;
  shaft?: Shaft;
  /** Rider's lean-control gains by speed: [m/s, Kp, Kd, Ki]. */
  gains?: number[][];
  m: { main: number; steer: number; forkLower: number; fWheel: number; rWheel: number; swing: number; rider: number };
  /** Inertias about each centre of mass [xx, yy, zz, xz-element of the matrix], z up. */
  I: { main: number[]; steer: number[]; forkLower: number[]; fWheel: number[]; rWheel: number[]; swing: number[]; rider: number[] };
  p: Record<'twist' | 'steer' | 'steerCg' | 'forkCg' | 'fAxle' | 'rAxle' | 'mainCg' | 'riderHinge' | 'riderCg' | 'pivot' | 'shockTop' | 'swingCg' | 'linkPivot' | 'linkRod' | 'linkShock' | 'rodSwing', [number, number]>;
  rake: number;
  fork: { k: number; c: number; ext: number; comp: number };
  shock: { k: number; c: number; free: number; min: number; max: number };
  twistK: number; twistC: number; steerC: number; steerLimit: number;
  riderK: number; riderC: number; riderLowerMass: number;
  aero: { cd: number; cl: number; cp: number; area: number; rho: number };
  drive: { powerW: number; maxWheelForce: number; rFront: number; rRear: number; sprocket: [number, number] };
  brakes: { frontMax: number; rearMax: number };
  front: TyreParams; rear: TyreParams;
}

const sides = (f: (s: number) => HardPoint[]) => ([1, -1] as const).flatMap(f);
/** The motorcycle the paper publishes. Kept to check the equations of motion against its figures. */
export function gsxr1000(): BikeParams {
  return {
    hard: [...sides((s) => [
      { link: 0, p: [0.42, 0.285 * s, 0.375], kind: 'peg' }, { link: 0, p: [0.72, 0.24 * s, 0.33], kind: 'case' }, { link: 0, p: [1.0, 0.25 * s, 0.55], kind: 'body' }, { link: 2, p: [1.12, 0.36 * s, 0.86], kind: 'bar' }, { link: 0, p: [0.05, 0.14 * s, 0.86], kind: 'body' }, { link: 0, p: [0.62, 0.17 * s, 0.86], kind: 'body' },
    ]), { link: 0, p: [1.28, 0, 1.08], kind: 'body' }, { link: 0, p: [-0.12, 0, 0.92], kind: 'body' }],
    m: { main: 165.13, steer: 9.99, forkLower: 7.25, fWheel: 11.9, rWheel: 14.7, swing: 8, rider: 33.68 },
    I: {
      // The products of inertia change sign with the z axis: the lower rider body sits
      // high and rearward on the main frame, the upper body leans forward.
      main: [11.085, 22.013, 14.982, 3.691], steer: [1.341, 1.584, 0.4125, 0], forkLower: [0.05, 0.05, 0.02, 0],
      fWheel: [0.27, 0.484, 0.27, 0], rWheel: [0.383, 0.638, 0.383, 0], swing: [0.02, 0.259, 0.259, 0],
      rider: [1.428, 1.347, 0.916, -0.443],
    },
    p: {
      twist: [1.173, 0.749], steer: [1.164, 0.77], steerCg: [1.342, 0.426], forkCg: [1.365, 0.324],
      fAxle: [1.41, 0.282], rAxle: [0, 0.297], mainCg: [0.6779, 0.4724], riderHinge: [0.364, 0.8438],
      riderCg: [0.415, 1.14], pivot: [0.549, 0.3608], shockTop: [0.487, 0.4888], swingCg: [0.196, 0.3113],
      linkPivot: [0.539, 0.1878], linkRod: [0.4946, 0.1522], linkShock: [0.4443, 0.1782], rodSwing: [0.3722, 0.2748],
    },
    rake: 0.4189,
    fork: { k: 25000, c: 2134, ext: 0.03, comp: 0.07 },
    shock: { k: 58570, c: 11650, free: 0.3435, min: 0.2735, max: 0.3385 },
    twistK: 1e5, twistC: 100, steerC: 6.944, steerLimit: 0.5061,
    riderK: 380, riderC: 34, riderLowerMass: 38,
    aero: { cd: 0.48, cl: 0.078, cp: 0.189, area: 0.65, rho: 1.225 },
    drive: { powerW: 112000, maxWheelForce: 3600, rFront: 0.043, rRear: 0.106, sprocket: [0.622, 0.372] },
    brakes: { frontMax: 1150, rearMax: 420 },
    front: { ...TYRE_120_70 }, rear: { ...TYRE_180_55 },
  };
}

/**
 * BMW R 1200 GS, the liquid-cooled model sold from 2013. Published: wheelbase 1507 mm, head
 * angle 64.5 deg, castor 99.6 mm, 238 kg ready to ride, travel 190/200 mm, 120/70 R19 and
 * 170/60 R17 tyres, 92 kW at 7750 rpm, 125 Nm at 6500 rpm, gear and final ratios.
 * Nobody publishes masses, inertias, spring rates or suspension points for it, so those are
 * scaled from the paper's motorcycle or estimated so the known totals come out right.
 */
export function r1200gs(): BikeParams {
  const g = gsxr1000();
  return {
    hard: [...sides((s) => [
      { link: 0, p: [0.50, 0.300 * s, 0.305], kind: 'peg' }, { link: 0, p: [0.955, 0.375 * s, 0.420], kind: 'case' }, { link: 0, p: [0.80, 0.355 * s, 0.440], kind: 'case' }, { link: 2, p: [1.04, 0.470 * s, 1.09], kind: 'bar' }, { link: 0, p: [1.02, 0.23 * s, 0.86], kind: 'body' }, { link: 0, p: [-0.12, 0.17 * s, 0.86], kind: 'body' },
    ]), { link: 0, p: [1.42, 0, 1.0], kind: 'body' }, { link: 0, p: [-0.38, 0, 0.92], kind: 'body' }],
    // bike 238 kg plus the paper's 72 kg rider (38 kg of it fixed to the frame)
    m: { main: 211, steer: 8.5, forkLower: 9, fWheel: 14.5, rWheel: 16, swing: 17, rider: 34 },
    I: { main: [18.8, 34, 25.5, 4.5], steer: [1.2, 1.3, 0.75, 0], forkLower: [0.08, 0.08, 0.04, 0], fWheel: [0.36, 0.66, 0.36, 0], rWheel: [0.42, 0.7, 0.42, 0], swing: [0.06, 0.45, 0.42, 0], rider: [1.55, 1.45, 0.75, -0.2] },
    p: {
      twist: [1.2012, 0.85], steer: [1.225, 0.8], steerCg: [1.17, 0.98], forkCg: [1.46, 0.42], fAxle: [1.507, 0.32], rAxle: [0, 0.312], mainCg: [0.7135, 0.634], riderHinge: [0.42, 0.87], riderCg: [0.44, 1.17],
      pivot: [0.53, 0.395], shockTop: [0.39, 0.7], swingCg: [0.22, 0.34], linkPivot: [0, 0], linkRod: [0, 0], linkShock: [0, 0], rodSwing: [0.312, 0.4],
    },
    rake: (25.5 * Math.PI) / 180, slide: 0.12, directShock: true,
    fork: { k: 24000, c: 1450, ext: 0.06, comp: 0.13 }, shock: { k: 166000, c: 9800, free: 0, min: 0, max: 0 },
    twistK: 1e5, twistC: 100, steerC: 8, steerLimit: 0.7, riderK: 380, riderC: 34, riderLowerMass: 38,
    aero: { cd: 0.64, cl: 0.08, cp: 0.17, area: 0.9, rho: 1.225 },
    drive: { powerW: 84600, maxWheelForce: 4300, rFront: 0, rRear: 1, sprocket: [0, 0] },
    shaft: { ratios: [2.438, 1.714, 1.296, 1.059, 0.943, 0.848], primary: 1.65, final: 2.91, eff: 0.92, leff: 1.4, drag: [9, 0.0022], torque: [[1000, 70], [2000, 96], [3000, 106], [4000, 113], [5000, 121], [6500, 125], [7750, 113.4], [9000, 88], [9600, 0]] },
    gains: [[4, 27, 170, 606], [6, 19, 124, 618], [8, 39, 101, 625], [12, 214, 71, 530], [18, 392, 34, 531], [26, 518, 17, 705], [36, 600, 20, 900], [50, 600, 12, 900], [65, 413, 9, 256]], // tools/tune.ts
    brakes: { frontMax: 1500, rearMax: 520 },
    front: { ...g.front, name: '120/70 R19 front' }, rear: { ...g.rear, name: '170/60 R17 rear', r0: 0.085 },
  };
}
/** What the app shows about the bike and where each number comes from. */
export const BIKE_FACTS: { label: string; value: string; how: Provenance }[] = [
  { label: 'Wheelbase', value: '1507 mm', how: 'measured' }, { label: 'Head angle', value: '64.5°', how: 'measured' }, { label: 'Castor', value: '99.6 mm', how: 'measured' }, { label: 'Weight, ready to ride', value: '238 kg', how: 'measured' },
  { label: 'Suspension travel', value: '190 / 200 mm', how: 'measured' }, { label: 'Engine', value: '92 kW, 125 Nm', how: 'measured' }, { label: 'Gear ratios', value: 'six speeds, shaft 2.91', how: 'measured' },
  { label: 'Tyre behaviour', value: 'from tested 120/70 and 180/55 sport tyres', how: 'derived' }, { label: 'Centre of gravity', value: '0.65 m, with rider', how: 'estimated' }, { label: 'Inertias', value: 'scaled from a published motorcycle', how: 'estimated' }, { label: 'Spring rates', value: '24 and 166 N/mm', how: 'estimated' }, { label: 'Touchdown', value: 'pegs near 48°, cylinders near 50°', how: 'estimated' },
];
