import { Vec3 } from "../math/Vec3.js";
import { PhysicsSphere } from "../physics/PhysicsSphere.js";

/** Game ball: physics sphere + snooker number (0 cue, 1 red, 2-7 colours),
 *  home spot and simulator index. */
export class Ball extends PhysicsSphere {
  number: number;
  spot: Vec3;
  index: number;

  constructor(number: number, radius: number, mass: number, x: number, y: number, z: number, index: number) {
    super(radius, mass, 0, 0, 0, 0, 0, 0);
    this.number = number;
    this.spot = new Vec3(x, y, z);
    this.index = index;
  }
}
