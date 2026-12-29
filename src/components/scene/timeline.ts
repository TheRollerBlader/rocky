/** Scroll positions (0 to 1) for the whole story. */
export const T = { explode: 0.07, assemble: 0.37, ignition: 0.46 };

export const STOPS = [
  { id: "nose", from: 0.12, to: 0.145, distance: 0.62, angle: 0.5 },
  { id: "altimeter", from: 0.165, to: 0.19, distance: 0.34, angle: 0.3 },
  { id: "eggs", from: 0.21, to: 0.235, distance: 0.68, angle: -0.35 },
  { id: "chute", from: 0.255, to: 0.28, distance: 0.55, angle: -0.2 },
  { id: "fins", from: 0.3, to: 0.325, distance: 0.62, angle: 0.75 },
  { id: "motor", from: 0.345, to: 0.37, distance: 0.55, angle: 0.3 },
];

/** Seconds after ignition. The busy first nine seconds get most of the scrolling. */
export function flightTime(p: number) {
  const keys = [[0.46, 0], [0.53, 1], [0.63, 7.1], [0.69, 9], [0.74, 11], [0.93, 38.96]];
  if (p <= keys[0][0]) return 0;
  for (let i = 1; i < keys.length; i++) {
    const [a, from] = keys[i - 1];
    const [b, to] = keys[i];
    if (p <= b) return from + ((p - a) / (b - a)) * (to - from);
  }
  return keys[keys.length - 1][1];
}
