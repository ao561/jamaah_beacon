// How far the host's pin can be trusted. A pin in the wrong place sends people to the wrong place.

/** Where the host's pin came from: 'area' is somewhere big they searched for, 'map' the middle of the map. */
export type PinSource = 'gps' | 'manual' | 'place' | 'area' | 'map' | 'adjusted' | 'saved' | 'existing';

/** Worth pointing out: it could be the building next door. */
const ROUGH_M = 50;
/** No better than a guess, as when a phone is set to only share roughly where it is. */
const VAGUE_M = 500;

export const isRough = (accuracy: number | null): accuracy is number => accuracy !== null && accuracy > ROUGH_M;

/** The host hasn't said where they'll be, and neither has their phone, so they have to before publishing. */
export const isGuess = (source: PinSource, accuracy: number | null): boolean =>
  source === 'map' || source === 'area' || (source === 'gps' && accuracy !== null && accuracy > VAGUE_M);
