import { Vec3 } from "../math/Vec3.js";

/**
 * Tuning constants, faithful to the bundle's physics config module:
 * gravity is exaggerated to -19 m/s² (arcade feel), ball restitution 0.985.
 */
export const PHYS = {
  gravity: new Vec3(0, -19, 0),
  /** TOI tolerance: contacts whose toi <= minToi + tPrecision all resolve at the min toi */
  tPrecision: 3e-4,
  /** squared distance a contact pair may drift before its island re-test */
  islandUpdMinDisSq: 0.1,
  /** per-step multiplicative angular damping in free flight */
  airAngularDamping: 0.99,
  /** ball-ball (sphere-sphere) friction coefficient */
  frictionS: 0.01,
  /** ball-polygon friction coefficient */
  frictionP: 0.15,
  /** default rolling (spin) friction used by contacts */
  rollingFriction: 0.013,
  restitution: {
    ball: 0.985,
    ground: 0.3,
    sidehard: 0.92,
    sidesoft: 0.45,
    tunnel: 0,
    pocket: 0.002,
    default: 0.5,
  } as Record<string, number>,
} as const;

/** virtual cue-tip body mass used by the tip contact (shoot impulse) */
export const CUE_TIP_MASS = 0.15;

export function setBallFrictionAndRestitution(body: {
  restitution: number;
  friction: number;
}): void {
  body.restitution = PHYS.restitution.ball;
  body.friction = PHYS.frictionS;
}

export interface PolySurface {
  restitution: number;
  friction: number;
  ground?: boolean;
  end?: boolean;
  tunnel?: boolean;
  sidehard?: boolean;
  sidesoft?: boolean;
  pocket?: boolean;
}

export function setPolyFrictionAndRestitution(poly: PolySurface): void {
  poly.friction = PHYS.frictionP;
  const rest = PHYS.restitution;
  // mirrors the bundle: first matching flag in table order wins
  if (poly.ground) poly.restitution = rest.ground;
  else if (poly.sidehard) poly.restitution = rest.sidehard;
  else if (poly.sidesoft) poly.restitution = rest.sidesoft;
  else if (poly.tunnel) poly.restitution = rest.tunnel;
  else if (poly.pocket) poly.restitution = rest.pocket;
  else poly.restitution = rest.default;
}
