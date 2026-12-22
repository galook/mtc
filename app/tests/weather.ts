import type { Conditions } from '../src/physics/conditions';
export const WEATHER: Record<string, Partial<Conditions>> = { dry: {}, rain: { water: 0.8, airT: 7, roadT: 8, tyreT: 18, windSpeed: 22, gust: 0.4 }, fog: { water: 0.1, airT: 6, tyreT: 12 }, storm: { windSpeed: 75, gust: 0.7 }, twoup: { riderMass: 85, luggage: 60, maxLean: 32 } };
