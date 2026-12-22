/** Where people drive on the left, as rough boxes: [south, west, north, east]. The panel lets the rider change it. */
const LEFT: [number, number, number, number][] = [
  [50.97, -11, 61, 1.9], [50, -11, 50.97, 1.2], [49.15, -2.75, 49.75, -2], [35.75, 14.1, 36.1, 14.6], [34.5, 32.2, 35.75, 34.7], // British Isles, Malta, Cyprus
  [-48, 112, -10, 180], [-11, 95, 5.4, 156], [5.4, 99, 7.4, 119.3], [5.6, 98, 20, 101], [14, 101, 18, 104.5], [22.15, 113.83, 22.56, 114.4], // Australia, New Zealand, Indonesia, Malaysia, Thailand, Hong Kong
  [30, 129.7, 41.6, 146], [41.3, 139.3, 45.7, 146], [24, 122.9, 30, 131.5], // Japan
  [6, 68, 27.9, 90], [27.9, 68, 30.4, 81.5], [30, 73.5, 35.8, 80.5], [26.3, 80, 30.4, 88.2], [20.6, 88, 26.7, 92.7], [22, 90, 29.5, 93.2], [26.5, 93.2, 29.4, 96], [24, 61.6, 29.4, 71], [29.4, 66.5, 31.5, 72], [31.5, 70, 37, 77.8], // India, Nepal, Bangladesh, Pakistan
  [-35, 16, -17.9, 41], [-17.9, 24, -8.2, 41], [-11.7, 30.9, 4.3, 41.9], [-20.6, 57.2, -19.9, 57.9], // southern and eastern Africa, Mauritius
  [17.6, -78.5, 18.6, -76.1], [20.8, -79.5, 27.4, -72.6], [10, -62, 11.4, -60.4], [13, -59.7, 13.4, -59.3], [1.8, -61.4, 8.6, -53.9], [-21, 176, -12, 180], // Caribbean, Guyana, Suriname, Fiji
];
export const driveSide = (lat: number, lon: number): 'left' | 'right' => (LEFT.some((b) => lat > b[0] && lat < b[2] && lon > b[1] && lon < b[3]) ? 'left' : 'right');
