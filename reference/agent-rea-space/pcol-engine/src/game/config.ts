/** Scene geometry descriptors (bundle module 29): per-scene D-area config. */
export const SCENES: Record<string, { rgb: string; dArea: { cx: number; cz: number; sx: number; sz: number } }> = {
  tigerClubSno: {
    rgb: "tiger-club-sno-rgb.json",
    dArea: {
      cx: -1.04,
      cz: 0,
      sx: -1.33,
      sz: 0,
    },
  },
};

export interface GameConfig {
  sceneId: string;
  /** flat [number, x, z] triplets; y comes from spotY */
  ballSet: number[];
  ballRadius: number;
  ballMass: number;
  refId: string;
}

/** Break layout (bundle 9504-9514): cue + 15 reds in a triangle + 6 colours. */
export const DEFAULT_GAME_CONFIG: GameConfig = {
  default: {
    sceneId: "tigerClubSno",
    ballSet: [
      0, -1.04, -0.145,
      1, 0.915125, 0,
      1, 0.960591333698683, -0.026250000000000006,
      1, 0.960591333698683, 0.026249999999999992,
      1, 1.006057667397366, -0.05250000000000001,
      1, 1.006057667397366, -1.3877787807814457e-17,
      1, 1.006057667397366, 0.052499999999999984,
      1, 1.0515240010960492, -0.07875000000000001,
      1, 1.0515240010960492, -0.026250000000000016,
      1, 1.0515240010960492, 0.02624999999999998,
      1, 1.0515240010960492, 0.07874999999999999,
      1, 1.096990334794732, -0.10500000000000002,
      1, 1.096990334794732, -0.052500000000000026,
      1, 1.096990334794732, -2.7755575615628914e-17,
      1, 1.096990334794732, 0.05249999999999997,
      1, 1.096990334794732, 0.10499999999999997,
      2, -1.04, -0.29,
      3, -1.04, 0.29,
      4, -1.04, 0,
      5, 0, 0,
      6, 0.86, 0,
      7, 1.42, 0,
    ],
    ballRadius: 0.02625,
    ballMass: 1.5,
    refId: "std-sno",
  },
}.default;
