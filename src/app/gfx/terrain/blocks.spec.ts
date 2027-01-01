import { ACROSS, BLOCK, Blocks, FINE } from './blocks';

const SIDE = ACROSS * FINE;
const CELLS = 2;

/** A camera at eye looking along z, 90 degrees wide and high, as a column-major view-projection. */
function ahead(eye: number[]): number[] {
  const near = 0.02, far = 40;
  const a = (far + near) / (far - near), b = (-2 * far * near) / (far - near);
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, a, 1, -eye[0], -eye[1], -eye[2] * a + b, -eye[2]];
}

/** Rows 0 to 9, level at 0.1 but for what height says about a row. */
function land(height: (row: number) => number = () => 0.1, plants?: (row: number) => Uint8Array): Blocks {
  const blocks = new Blocks();
  for (let row = 0; row < 10; row++) {
    const relief = new Float32Array(SIDE * FINE * 4);
    for (let i = 0; i < relief.length; i += 4) relief[i] = relief[i + 1] = height(row);
    blocks.add(row, relief, plants?.(row) ?? new Uint8Array(ACROSS * CELLS * CELLS * 4), CELLS);
  }
  return blocks;
}

describe('Blocks', () => {
  const eye = [0, 0.3, 0.1];
  const rows = (blocks: Blocks) => new Set(blocks.visible(12, 0, 7.4).map((s) => Math.round(s.block.z / BLOCK)));

  it('leaves out what is beside and behind the camera', () => {
    const blocks = land();
    blocks.look([0, 0.3, 4], ahead([0, 0.3, 4]), 1);
    const seen = blocks.visible(12, 0, 7.4);
    expect(seen.length).toBeGreaterThan(0);
    for (const { block } of seen) {
      expect(block.z + BLOCK).toBeGreaterThan(3.9);
      const depth = block.z + BLOCK - 4;
      expect(Math.min(Math.abs(block.x), Math.abs(block.x + BLOCK))).toBeLessThan(depth + 0.2);
    }
  });

  it('gives the nearest first', () => {
    const blocks = land();
    blocks.look(eye, ahead(eye), 1);
    const near = blocks.visible(12, 0, 7.4).map((s) => s.near);
    expect(near).toEqual([...near].sort((a, b) => a - b));
  });

  it('leaves out what stands behind a ridge, and nothing that looks over it', () => {
    const open = land();
    open.look(eye, ahead(eye), 1);
    expect(rows(open).has(8)).toBeTrue();

    const hidden = land((row) => (row === 3 ? 1 : 0.1));
    hidden.look(eye, ahead(eye), 1);
    expect(rows(hidden).has(3)).toBeTrue();
    expect(rows(hidden).has(8)).toBeFalse();

    const taller = land((row) => (row === 3 ? 1 : row === 8 ? 4 : 0.1));
    taller.look(eye, ahead(eye), 1);
    expect(rows(taller).has(8)).toBeTrue();
  });

  it('leaves out the bed of the river', () => {
    const blocks = land((row) => (row === 4 ? -0.2 : 0.1));
    blocks.look(eye, ahead(eye), 1);
    expect(rows(blocks).has(4)).toBeFalse();
  });

  it('shows land nobody has measured yet', () => {
    const blocks = new Blocks();
    blocks.look(eye, ahead(eye), 1);
    expect(blocks.visible(12, 0, 7.4).length).toBeGreaterThan(0);
  });

  it('sorts trees by kind, and keeps boulders apart from the trees', () => {
    const plants = new Uint8Array(ACROSS * CELLS * CELLS * 4);
    const middle = (ACROSS / 2) * CELLS * 4;
    plants[middle] = 1; // a conifer
    plants[middle + 4] = 5; // a boulder
    const blocks = land(undefined, (row) => (row === 2 ? plants : new Uint8Array(plants.length)));
    blocks.look(eye, ahead(eye), 1);
    const block = blocks.visible(12, 0, 7.4).find((s) => s.block.trees.length)!.block;
    expect([block.x, block.z]).toEqual([0, 2 * BLOCK]);
    expect([...block.trees]).toEqual([0, 2 * CELLS]);
    expect([...block.kinds[0]]).toEqual([0, 2 * CELLS]);
    expect([...block.kinds[4]]).toEqual([1, 2 * CELLS]);
  });
});
