import { Vec3, EPSILON } from "../math/Vec3.js";

export interface SectionedBody {
  index: number;
  radius: number;
  active: boolean;
  position: Vec3;
}

/**
 * 1-D ray/section geometry used by respot placement (bundle singleton at
 * 6588): spheres are projected onto segment A→B, occupied intervals are
 * subtracted, and the surviving sections drive spot search.
 */
class SectionUtils {
  private _tmpSP = new Vec3();
  private _tmpAB = new Vec3();
  private _tmpSectionsSubCopy: number[] = [];
  private _tmpSectionsSubResults: number[] = [];
  private _tmpResults: number[] = [];
  private _tmpIndices: number[] = [];

  /** returns 0 (miss), 1 (tangent / clipped) or 2 (interval in r[0]..r[1]) */
  intersectSphereRay(center: Vec3, radius: number, from: Vec3, dir: Vec3, r: number[]): number {
    const sp = this._tmpSP.subVectors(from, center);
    const b = sp.dot(dir);
    const c = sp.dot(sp) - radius * radius;
    if (c > 0 && b > 0) return 0;
    const disc = b * b - c;
    if (disc < -EPSILON) return 0;
    if (disc > EPSILON) {
      const sq = Math.sqrt(disc);
      const t0 = -b - sq;
      const t1 = -b + sq;
      r[0] = t0 < 0 ? 0 : t0;
      r[1] = t1 < 0 ? 0 : t1;
      return 2;
    }
    r[0] = -b < 0 ? 0 : -b;
    return 1;
  }

  intersectSphereAB(center: Vec3, radius: number, a: Vec3, b: Vec3, r: number[]): number {
    const ab = this._tmpAB.subVectors(b, a);
    const len = ab.length();
    return this.intersectSphereADirLen(center, radius, a, ab.normalize(), len, r);
  }

  intersectSphereADirLen(
    center: Vec3,
    radius: number,
    from: Vec3,
    dir: Vec3,
    len: number,
    r: number[],
  ): number {
    const hits = this.intersectSphereRay(center, radius, from, dir, r);
    if (hits === 0) return 0;
    if (hits === 1) return r[0] > len ? 0 : 1;
    if (r[0] > len) return 0;
    if (r[1] > len) r[1] = len;
    return 2;
  }

  /**
   * Subtracts every active ball's inflated projection from the [A,B] section.
   * On success (fully blocked) leaves remaining sections in `sections` and
   * returns true. Otherwise trims the sections from the ball-most obstructed
   * along `arcDir` and returns false.
   */
  sectionsBallsAB(
    balls: SectionedBody[],
    exclude: SectionedBody,
    margin: number,
    a: Vec3,
    b: Vec3,
    sections: number[],
    arcDir: Vec3 | null,
  ): boolean {
    const ab = this._tmpAB.subVectors(b, a);
    const len = ab.length();
    const results = this._tmpResults;
    const indices = this._tmpIndices;
    let nBlocked = 0;
    ab.normalize();
    sections[0] = 0;
    sections[1] = len;
    sections.length = 2;
    for (let i = 0; i < balls.length; i++) {
      const ball = balls[i];
      if (ball === exclude || !ball.active) continue;
      const r = margin + ball.radius;
      if (
        this.intersectSphereADirLen(ball.position, r, a, ab, len, results) === 2 &&
        results[1] - results[0] > EPSILON
      ) {
        this.sectionsSub(sections, results[0], results[1]);
        indices[nBlocked++] = ball.index;
      }
    }
    if (sections.length > 0) return true;
    if (arcDir) {
      const sp = this._tmpSP;
      let best = Number.MAX_VALUE;
      for (let i = 0; i < nBlocked; i++) {
        const ball = balls[indices[i]];
        sp.subVectors(a, ball.position);
        const d = margin + ball.radius - sp.dot(arcDir);
        if (d < best) best = d;
      }
      sections[0] = best;
    }
    return false;
  }

  /** removes [t, e] from every section of `sections` in place */
  private sectionsSub(sections: number[], t: number, e: number): void {
    const copy = this._tmpSectionsSubCopy;
    const out = this._tmpSectionsSubResults;
    const n = sections.length;
    for (let i = 0; i < n; i++) copy[i] = sections[i];
    sections.length = 0;
    const nPairs = n / 2;
    for (let i = 0; i < nPairs; i++) {
      const count = this.sectionSub(copy[2 * i], copy[2 * i + 1], t, e, out);
      for (let j = 0; j < count; j++) sections.push(out[j]);
    }
  }

  private sectionSub(s0: number, s1: number, t: number, e: number, out: number[]): number {
    if (t <= s0 || e >= s1) {
      out[0] = s0;
      out[1] = s1;
      return 2;
    }
    let n = 0;
    if (t > s0 + EPSILON) {
      out[n++] = s0;
      out[n++] = t;
    }
    if (e > s1 + EPSILON) {
      out[n++] = s1;
      out[n++] = e;
    }
    return n;
  }

  /** snaps t to the nearest surviving section bound (first outside the removed span) */
  findClosestTInSections(t: number, sections: number[]): number {
    const n = sections.length;
    if (n === 0) return t;
    let i = 0;
    let inside = false;
    for (; i < n && t - sections[i] >= 0; ) {
      inside = !inside;
      i++;
    }
    if (inside) return t;
    if (i === 0) return sections[i];
    if (i === n) return sections[i - 1];
    {
      const a = sections[i - 1];
      const b = sections[i];
      return t - a > b - t ? b : a;
    }
  }

  /** center of the widest surviving section (>= minLen), NaN when none */
  findCenterOfLongestInSections(sections: number[], minLen = 0): number {
    let center = NaN;
    const nPairs = sections.length / 2;
    if (nPairs === 0) return center;
    let best = 0;
    for (let i = 0; i < nPairs; i++) {
      const s0 = sections[2 * i];
      const s1 = sections[2 * i + 1];
      const len = s1 - s0;
      if (len - best > minLen) {
        best = len;
        center = (s0 + s1) / 2;
      }
    }
    return center;
  }
}

export const SECTIONS = new SectionUtils();
