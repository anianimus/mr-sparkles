/**
 * The walk of the website (ADR 0036): real blocks of the demo city, street after street, in metres
 * east and south of the origin of city.json. Two of its streets say what the app does.
 */
export interface Leg {
  street: string;
  /** Its moon tint, an index into theme.fog.hues. */
  hue: number;
  /** Its corners, flat [x, y, ...], on from where the last street ended. */
  to: number[];
  /** The line written along it, once lit. */
  says?: string;
}

export const START: readonly number[] = [40, -360];

export const WALK: readonly Leg[] = [
  { street: 'Jane Street', hue: 1, to: [-43, -360, -115, -362] },
  { street: 'Greenwich Street', hue: 0, to: [-116, -295, -118, -230, -128, -171] },
  { street: 'Bank Street', hue: 2, to: [-60, -181, -18, -190, 101, -213, 117, -216], says: 'Walk a new street' },
  { street: 'West 4th Street', hue: 3, to: [132, -144, 149, -70] },
  { street: 'Perry Street', hue: 0, to: [101, -61, 14, -44, -80, -26], says: 'and your map lights up' },
];
