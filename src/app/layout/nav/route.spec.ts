import { heightAt, locate, readingLine, ridgePath, ridges, rise } from './route';

describe('the reading line', () => {
  const LINKED = ['start', 'projects', 'contact'];

  it('lies under the header and glides to the bottom edge over the last half screen', () => {
    expect(readingLine(64, 900, 5000)).toBe(104);
    expect(readingLine(64, 900, 450)).toBe(104);
    expect(readingLine(64, 900, 225)).toBe(502);
    expect(readingLine(64, 900, 0)).toBe(900);
  });

  it('finds the section it crosses, linked or not, and how far along the way it is', () => {
    const at = (y: number) => locate([
      { id: 'start', top: -y }, { id: 'home', top: 900 - y }, { id: 'projects', top: 2000 - y }, { id: 'contact', top: 8000 - y },
    ], LINKED, 100, 8400 - y);
    expect(at(0)).toEqual({ id: 'start', stretch: 0, progress: 0.05 });
    // Home has no link: the marker keeps walking from Start towards Projects.
    expect(at(1400)).toEqual({ id: 'home', stretch: 0, progress: 0.75 });
    expect(at(4900)).toEqual({ id: 'projects', stretch: 1, progress: 0.5 });
    expect(at(8400)).toEqual({ id: 'contact', stretch: 2, progress: 1 });
  });

  it('has no section above the first one', () => {
    expect(locate([{ id: 'start', top: 300 }], LINKED, 100, 1000)).toEqual({ id: null, stretch: 0, progress: 0 });
  });
});

describe('the ridge', () => {
  it('is one line: every stretch starts where the last one ended', () => {
    const all = ridges(5);
    expect(all.length).toBe(5);
    for (let i = 1; i < all.length; i++) expect(all[i][0]).toBe(all[i - 1].at(-1)!);
    expect(Math.min(...all.flat())).toBe(0);
    expect(Math.max(...all.flat())).toBe(1);
  });

  it('gives the height anywhere along a stretch, both ends included', () => {
    expect([0, 0.25, 0.5, 1].map((at) => heightAt([0, 1, 0.5], at))).toEqual([0, 0.5, 1, 0.5]);
    expect(ridgePath([0, 1, 0.5])).toBe('M0 100L50 0L100 50');
  });

  it('rises between two outlines with the same points, or the browser could not blend them', () => {
    const { low, high } = rise('Jagodnja');
    expect(low.split(',').length).toBe(high.split(',').length);
    expect(high).toBe(rise('Jagodnja').high);
  });
});
