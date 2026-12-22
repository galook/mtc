/** Bends checked by hand to load well: [latitude, longitude]. */
export const PASSES: { name: string; where: string; note: string; bends: [number, number][] }[] = [
  { name: 'Furka Pass', where: 'Switzerland', note: '3 bends', bends: [[46.56275, 8.36859], [46.55995, 8.35829], [46.57286, 8.38913]] },
  { name: 'Grimsel Pass', where: 'Switzerland', note: '3 bends', bends: [[46.56674, 8.3303], [46.57645, 8.33948], [46.56524, 8.33253]] },
  { name: 'Tremola, Gotthard', where: 'Switzerland', note: '3 bends, cobbles', bends: [[46.54892, 8.56793], [46.54283, 8.5713], [46.53191, 8.58113]] },
  { name: 'Grossglockner', where: 'Austria', note: '3 bends', bends: [[47.12889, 12.81544], [47.12333, 12.83206], [47.12135, 12.82989]] },
  { name: 'Stelvio', where: 'Italy', note: '3 bends', bends: [[46.53005, 10.45644], [46.53122, 10.45754], [46.53002, 10.45542]] },
  { name: "Alpe d'Huez", where: 'France', note: '3 bends', bends: [[45.07479, 6.05248], [45.07482, 6.0476], [45.07197, 6.04811]] },
  { name: 'Červenohorské sedlo', where: 'Czechia', note: '4 bends, forest', bends: [[50.11468, 17.14512], [50.11418, 17.15223], [50.14416, 17.16213], [50.13381, 17.16268]] },
];

/** The pass a built-in bend belongs to, for roads the map gives no name. */
export const passNear = (lat: number, lon: number) => PASSES.find((p) => p.bends.some(([a, b]) => Math.hypot(a - lat, (b - lon) * 0.68) < 0.0015))?.name;
