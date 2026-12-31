import { pose } from './fold';

describe('the fold of the bar into the column', () => {
  const PITCH = 34;
  // Five words of 90 px, 110 px apart in the bar, as they stand from their places in the column.
  const rests = [0, 1, 2, 3, 4].map((i) => ({ x: 500 + i * 110, y: -110 - i * PITCH }));

  it('starts in the bar and ends in the column', () => {
    rests.forEach((rest, i) => {
      const [from, to] = [pose(rest, i, 0, 23), pose(rest, i, 1, 23)];
      expect([from.x, from.y, from.path, from.name]).toEqual([rest.x, rest.y, 1, 0]);
      expect([to.x, to.y, to.path, to.name].map((v) => v + 0)).toEqual([0, 0, 0, 1]);
    });
  });

  it('never runs one word over the next', () => {
    for (let t = 0; t <= 1; t += 0.01) {
      const at = rests.map((rest, i) => { const p = pose(rest, i, t, 23); return { x: p.x, y: p.y + i * PITCH }; });
      for (let i = 1; i < at.length; i++) {
        const apart = at[i].x - at[i - 1].x >= 88 || at[i].y - at[i - 1].y >= 14;
        expect(apart).withContext(`word ${i} at ${t.toFixed(2)}`).toBeTrue();
      }
    }
  });
});
