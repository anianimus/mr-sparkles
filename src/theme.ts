/**
 * The Moon lantern look of the map (ADR 0019): an ink-blue city in night fog, every walked street
 * a thread in one of four soft moon tints, and your milky lilac flashlight. The splash
 * and HUD read the same palette as CSS custom properties from the inline style in index.html,
 * which has to paint before any script loads; keep the two in step.
 */
export interface Theme {
  font: {
    /**
     * Names of the streets you walked, each in its street's moon tint: Instrument Serif in italic, as on the summary. The first
     * names are the files the app ships (style.ts fontFaces); the phone's own serifs follow for
     * scripts those files lack.
     */
    walked: string[];
    /** Moonlit names of the streets you have seen: the same serif, upright. */
    names: string[];
    /** Faint district names: Instrument Sans. */
    places: string[];
  };
  map: {
    background: string;
    residential: string;
    park: string;
    wood: string;
    water: string;
    waterway: string;
    building: string;
    buildingEdge: string;
    roadMinor: string;
    roadMajor: string;
    path: string;
    rail: string;
    /** Every street, drawn faintly over the fog so you can see where you could go. */
    ghost: string;
    ghostRoadOpacity: number;
    ghostPathOpacity: number;
    place: string;
    placeHalo: string;
    /** Walked street names go most of the way from their street's tint to this. */
    name: string;
    nameHalo: string;
    /** Street names you have seen but not walked: under the fog, in moonlight. */
    moonName: string;
  };
  fog: {
    color: string;
    opacity: number;
    /** Slow drifting mist inside the fog. */
    mist: string;
    /** Faint glow along the edge of the cleared corridors. */
    rim: string;
    /** A faint milky wash along lit streets. */
    lamp: string;
    /** Your beam of sight, lighting the mist ahead of you. */
    beam: string;
    /** The wave that runs along a street the moment it unlocks. */
    flash: string;
    /**
     * The four moon tints of walked streets (lilac, periwinkle, rose, mint). Each street keeps one,
     * by its name (geometry.ts hueOf): a thread of it runs along the street, its houses and its
     * name take the same tint.
     */
    hues: string[];
    /** Half-width of the clear corridor around a lit street / path, ground metres. */
    roadM: number;
    pathM: number;
    /** Soft clear halo around a lit house, metres. */
    houseM: number;
    /** Your lantern: the disc around you the seen memory paints (not drawn as light), and a cone of sight ahead. */
    lanternM: number;
    coneM: number;
    /** Outer half-angle of the cone (where it has faded out) and inner one (full strength). */
    coneHalfDeg: number;
    coneInnerDeg: number;
    /**
     * Light stops at walls. Size of the lantern as a light source (m): the bigger, the softer the
     * edge of a shadow, which widens with distance behind the wall.
     */
    lampRadiusM: number;
    /** Speed of the unlock wave along a street, m/s. */
    sweepMps: number;
  };
  /** What you have seen but not walked: it stays moonlit. */
  seen: {
    /** Cool light laid over the seen part of the map. */
    moon: string;
    /** Share of the fog a fully seen spot clears, 0..1 (walked streets clear all of it). */
    clear: number;
    /** Strength of the moonlight added over a seen spot. */
    tint: number;
    /** A house you have seen: dim blue roof and a moonlit outline. */
    fill: string;
    edge: string;
    fillOpacity: number;
    edgeOpacity: number;
    /** Light on the walls that face your flashlight right now. */
    facade: string;
    /**
     * How far sight is remembered (m): in the beam ahead of you, and all around you. Houses and
     * landmarks hit by your sight within this reach become seen.
     */
    beamM: number;
    aroundM: number;
  };
  /** A lit house: dusk blue a tenth of the way to its street's tint, windows most of the way to white. */
  house: {
    fill: string;
    window: string;
  };
  /** Mr. Sparkles, the ghost light (ghost.ts): his body, his eyes and mouth, his blush, and his light. */
  puck: {
    body: string;
    eye: string;
    rose: string;
    moon: string;
  };
}

export const nightTheme: Theme = {
  font: {
    walked: ['Instrument Serif Italic', 'Instrument Serif', 'ui-serif', 'New York', 'Iowan Old Style', 'Georgia', 'Noto Serif', 'serif'],
    names: ['Instrument Serif', 'ui-serif', 'New York', 'Iowan Old Style', 'Georgia', 'Noto Serif', 'serif'],
    places: ['Instrument Sans', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
  },
  map: {
    background: '#15152e',
    residential: '#17172f',
    park: '#161a30',
    wood: '#151a2e',
    water: '#1b1f42',
    waterway: '#1d2146',
    building: '#1d1d3a',
    buildingEdge: '#26264a',
    roadMinor: '#28284c',
    roadMajor: '#323258',
    path: '#242446',
    rail: '#222244',
    ghost: '#b0aaf0',
    // Fainter than before line of sight: what you have seen now shows the streets for real.
    ghostRoadOpacity: 0.08,
    ghostPathOpacity: 0.045,
    place: '#b1adcf',
    placeHalo: '#0c0c1d',
    name: '#faf7ff',
    nameHalo: '#15152e',
    moonName: '#b0aae8',
  },
  fog: {
    color: '#0c0c1d',
    opacity: 0.92,
    mist: '#1c1c3c',
    rim: '#a8a4f0',
    lamp: '#e6e2ff',
    beam: '#e8e5ff',
    flash: '#f6f3ff',
    hues: ['#d6d0ff', '#b2bcfa', '#f2c6d8', '#bce2e4'],
    roadM: 17,
    pathM: 11,
    houseM: 7,
    lanternM: 25,
    coneM: 110,
    coneHalfDeg: 27,
    coneInnerDeg: 23,
    lampRadiusM: 1.5,
    sweepMps: 50,
  },
  seen: {
    moon: '#a8a4e8',
    clear: 0.58,
    tint: 0.09,
    fill: '#1f1f3c',
    edge: '#4a4a78',
    fillOpacity: 0.92,
    edgeOpacity: 0.85,
    facade: '#f6f3ff',
    beamM: 88,
    aroundM: 37,
  },
  house: {
    fill: '#29284d',
    window: '#faf7ff',
  },
  puck: {
    body: '#e6e2ff',
    eye: '#24244c',
    rose: '#f2c4d6',
    moon: '#efeaff',
  },
};
