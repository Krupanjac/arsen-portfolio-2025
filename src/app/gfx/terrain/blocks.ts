/**
 * The land in square blocks, and which of them the camera can see.
 *
 * Ground, trees and grass are all drawn block by block: those outside the view
 * and those behind a ridge are left out, and the rest get as much detail as
 * their distance deserves. What the GPU made is read back once for every row of
 * blocks, far ahead of the camera: how low and high the land goes, and where
 * trees stand.
 */
import { WORLD } from './terrain.glsl';

type Vec3 = readonly number[];

/** Side of a block in world units, and how many lie across the maps. */
export const BLOCK = 0.75;
export const ACROSS = WORLD / BLOCK;
/** Squares along the side of a block whose lowest and highest points are known. */
export const FINE = 4;
const SIDE = ACROSS * FINE;
const CELL = BLOCK / FINE;
/** Trees reach this far above the ground they stand on. */
const TREETOP = 0.13;
/** Kinds of tree, as the survey numbers them. Boulders are number 4. */
export const KINDS = 6;
const BOULDER = 4;
const NONE = new Float32Array(0);

export interface Block {
  readonly x: number;
  readonly z: number;
  readonly low: number;
  readonly high: number;
  /** Cells of the forest with a tree in them, by kind, and all but the boulders together. */
  readonly kinds: readonly Float32Array[];
  readonly trees: Float32Array;
}
/** A block in view: how near its nearest and farthest points are, and its nearest point on the water's level. */
export interface Seen { block: Block; near: number; far: number; level: number }

interface Row { index: number; blocks: Block[] }

const mod = (a: number, n: number) => ((a % n) + n) % n;

export class Blocks {
  private readonly rows: (Row | null)[] = new Array(ACROSS).fill(null);
  private readonly lows = new Float32Array(SIDE * SIDE).fill(-9);
  private readonly planes = new Float64Array(20);
  private eye: Vec3 = [0, 0, 0];
  private flip = 1;

  /** Forgets everything: the camera has jumped. */
  clear(): void {
    this.rows.fill(null);
    this.lows.fill(-9);
  }

  /**
   * Takes in a row of blocks. relief has the lowest and highest point of every
   * square, plants one more than the kind of tree in every cell of the forest;
   * four numbers each, of which the rest are not used.
   */
  add(index: number, relief: Float32Array, plants: Uint8Array, cells: number): void {
    const blocks: Block[] = [];
    for (let b = 0; b < ACROSS; b++) {
      let low = Infinity, high = -Infinity;
      for (let j = 0; j < FINE; j++) {
        for (let i = 0; i < FINE; i++) {
          const at = (j * SIDE + b * FINE + i) * 4;
          low = Math.min(low, relief[at]);
          high = Math.max(high, relief[at + 1]);
        }
      }
      const kinds: number[][] = Array.from({ length: KINDS }, () => []);
      const trees: number[] = [];
      for (let j = 0; j < cells; j++) {
        for (let i = 0; i < cells; i++) {
          const kind = plants[(j * cells * ACROSS + b * cells + i) * 4] - 1;
          if (kind < 0) continue;
          const cx = (b - ACROSS / 2) * cells + i, cz = index * cells + j;
          kinds[kind].push(cx, cz);
          if (kind !== BOULDER) trees.push(cx, cz);
        }
      }
      blocks.push({
        x: b * BLOCK - WORLD / 2, z: index * BLOCK, low, high,
        kinds: kinds.map((k) => (k.length ? new Float32Array(k) : NONE)), trees: new Float32Array(trees),
      });
    }
    const slot = mod(index, ACROSS);
    for (let k = 0; k < SIDE * FINE; k++) this.lows[slot * FINE * SIDE + k] = relief[k * 4] - 0.01;
    this.rows[slot] = { index, blocks };
  }

  /** The camera all further questions are about. With flip -1 they are about the world upside down in the water. */
  look(eye: Vec3, viewProj: readonly number[], flip: number): void {
    this.eye = eye;
    this.flip = flip;
    // Left, right, bottom, top and near: a point is inside where all five are positive.
    const m = viewProj, p = this.planes;
    for (let i = 0; i < 4; i++) {
      const w = m[i * 4 + 3];
      p[i] = w + m[i * 4]; p[4 + i] = w - m[i * 4];
      p[8 + i] = w + m[i * 4 + 1]; p[12 + i] = w - m[i * 4 + 1];
      p[16 + i] = w + m[i * 4 + 2];
    }
  }

  /** The blocks in view within reach, nearest first, between two values of z. */
  visible(reach: number, from: number, to: number): Seen[] {
    const [ex, ey, ez] = this.eye;
    const seen: Seen[] = [];
    const last = Math.floor(Math.min(to, ez + reach) / BLOCK);
    for (let r = Math.ceil(Math.max(from, ez - reach - BLOCK) / BLOCK); r <= last; r++) {
      const row = this.rows[mod(r, ACROSS)];
      for (let b = 0; b < ACROSS; b++) {
        const block = row?.index === r ? row.blocks[b] : unknown(b, r);
        // The bed of the river, which the water hides.
        if (block.high < -0.03) continue;
        const { x, z } = block;
        const dx = Math.max(x - ex, 0, ex - x - BLOCK), dz = Math.max(z - ez, 0, ez - z - BLOCK);
        const level = Math.hypot(dx, dz, ey);
        if (Math.hypot(dx, dz) > reach) continue;
        const top = block.high + (block.trees.length ? TREETOP : 0.02);
        if (!this.sees(x, block.low, z, x + BLOCK, top, z + BLOCK)) continue;
        const near = Math.hypot(dx, dz, Math.max(block.low - ey, 0, ey - top));
        const far = Math.hypot(Math.max(Math.abs(x - ex), Math.abs(x + BLOCK - ex)), Math.max(Math.abs(z - ez), Math.abs(z + BLOCK - ez)),
          Math.max(Math.abs(ey - block.low), Math.abs(ey - top)));
        seen.push({ block, near, far, level });
      }
    }
    return seen.sort((a, b) => a.near - b.near);
  }

  /** Whether any of a box might be in view: false only when it is surely out of it, or behind a ridge. */
  sees(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
    const pad = 0.06, p = this.planes;
    // The mirror shows nothing of what lies under water.
    const lo = this.flip > 0 ? y0 : -y1, hi = this.flip > 0 ? y1 : Math.min(0.03, -y0);
    for (let k = 0; k < 20; k += 4) {
      if (p[k] * (p[k] > 0 ? x1 + pad : x0 - pad) + p[k + 1] * (p[k + 1] > 0 ? hi + pad : lo - pad)
        + p[k + 2] * (p[k + 2] > 0 ? z1 + pad : z0 - pad) + p[k + 3] < 0) return false;
    }
    // From higher up hardly anything stands behind anything else, and in the water it is hard to tell for sure.
    if (this.flip < 0 || this.eye[1] > 1.2) return true;
    // Behind a ridge only if the lines to the whole top of it are blocked.
    for (let j = 0; j <= 2; j++) {
      for (let i = 0; i <= 2; i++) {
        if (!this.blocked(x0 + ((x1 - x0) * i) / 2, y1, z0 + ((z1 - z0) * j) / 2)) return true;
      }
    }
    return false;
  }

  /** Whether land stands in the way to a point, going by the lowest ground of each square. */
  private blocked(x: number, y: number, z: number): boolean {
    const [ex, ey, ez] = this.eye;
    const dx = x - ex, dz = z - ez, long = Math.hypot(dx, dz);
    const end = 1 - (CELL * 1.5) / long, step = CELL / long;
    for (let t = step * 2; t < end; t += step) {
      const cx = Math.floor((ex + dx * t + WORLD / 2) / CELL);
      if (cx < 0 || cx >= SIDE) return false;
      if (this.lows[(Math.floor((ez + dz * t) / CELL) & (SIDE - 1)) * SIDE + cx] > ey + (y - ey) * t) return true;
    }
    return false;
  }
}

/** What stands in for a block nobody has measured yet: it could reach anywhere. */
function unknown(b: number, r: number): Block {
  return { x: b * BLOCK - WORLD / 2, z: r * BLOCK, low: -0.2, high: 2.6, kinds: [], trees: NONE };
}
