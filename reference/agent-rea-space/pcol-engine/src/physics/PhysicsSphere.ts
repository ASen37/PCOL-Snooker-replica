import { Vec3 } from "../math/Vec3.js";
import { Quaternion } from "../math/Quaternion.js";
import { RigidBody } from "./RigidBody.js";

/**
 * Sphere rigid body — the ball. Solid-sphere inertia 1 / (0.4 * m * r²).
 * getMotion weights angular velocity by r² so energy terms stay comparable.
 */
export class PhysicsSphere extends RigidBody {
  readonly radius: number;
  readonly radiusSq: number;
  /** game id: 0 = cue, 1 = red, 2..7 = colours (yellow..black) */
  number = 0;

  states = {
    position: new Vec3(),
    orientation: new Quaternion(),
  };

  constructor(
    radius: number,
    mass: number,
    x = 0,
    y = 0,
    z = 0,
    eulerX = 0,
    eulerY = 0,
    eulerZ = 0,
  ) {
    super(mass, x, y, z, eulerX, eulerY, eulerZ);
    this.radius = radius;
    this.radiusSq = radius * radius;
    const inv = 1 / (0.4 * this.mass * this.radiusSq);
    this.invInertia.set(inv, 0, 0, 0, inv, 0, 0, 0, inv);
  }

  override getMotion(): number {
    return this.vSq + this.wSq * this.radiusSq;
  }

  /** extrapolated render state at sub-step fraction t of the pending accumulator */
  syncStates(t: number): void {
    this.states.position.interpolate(this.position, this.v, t);
    this.states.orientation.integrateQuad(this.orientation, this.w, t);
  }
}
