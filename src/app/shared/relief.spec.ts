import { relief } from './relief';

describe('relief', () => {
  it('draws the same ground for the same seed and other ground for another', () => {
    expect(relief('Mortal Kombat')).toEqual(relief('Mortal Kombat'));
    expect(relief('Mortal Kombat')).not.toEqual(relief('Flappy Bird'));
  });

  it('covers the whole range of heights with closed, finite contours', () => {
    const bands = relief('any seed');
    expect([bands[0].height, bands[bands.length - 1].height]).toEqual([0, 1]);
    for (const { d } of bands) {
      expect(d).toMatch(/^M.*Z$/);
      expect(d).not.toContain('NaN');
      expect(d.split('M').length).toBe(d.split('Z').length);
    }
  });
});
