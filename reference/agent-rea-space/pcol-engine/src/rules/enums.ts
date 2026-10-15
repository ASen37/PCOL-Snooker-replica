/** Foul bit flags (bundle 6536-6550). */
export const FoulCode = {
  MISS_TARGET: 1,
  ILLEGAL_FIRST_HIT: 2,
  ILLEGAL_POTTING: 4,
  POTTING_CUE_BALL: 8,
  OFF_TABLE: 16,
} as const;

const FOUL_DESCRIPTIONS = [
  "",
  "MISS TARGET",
  "ILLEGAL FIRST HIT",
  "ILLEGAL POTTING",
  "POTTING THE CUE BALL",
  "OFF TABLE",
];

export function getFoulDescription(code: number): string {
  let desc = "";
  let bit = 1;
  let idx = 1;
  let started = false;
  for (; bit <= code; ) {
    if (bit & code) {
      desc += started ? ", " + FOUL_DESCRIPTIONS[idx] : FOUL_DESCRIPTIONS[idx];
      started = true;
    }
    bit <<= 1;
    idx++;
  }
  return started ? desc + "." : desc;
}

/** Game-flow state machine (bundle 5953-5955). */
export const GState = {
  ERROR: 0,
  NO_GAME: 1,
  PENDING: 2,
  READY: 4,
  SIMULATING: 8,
  JUDGING: 16,
} as const;

/** Simulator sync state (bundle 5956-5959). */
export const SState = {
  ERROR: -1,
  NO_SCENE: 0,
  LOADING: 1,
  SYNCHRONIZED: 2,
} as const;

/** Simulator / ball event names (bundle 6515-6517). */
export const BallEvents = {
  FIRST_KISS: "fk",
  OUT_OF_BOUNDS: "oob",
  POTTED: "ptd",
  PREPOT: "ppt",
} as const;

export const RefEvents = {
  SYNCHRONIZED: "synchronized",
  ERROR: "error",
} as const;
