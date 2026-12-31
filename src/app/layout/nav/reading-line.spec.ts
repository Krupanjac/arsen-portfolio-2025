import { readingLine, sectionAt } from './reading-line';

describe('the reading line', () => {
  it('rests near the top and glides to the bottom edge over the last half screen', () => {
    expect([5000, 450, 225, 0].map((left) => readingLine(900, left))).toEqual([220, 220, 560, 900]);
  });

  it('finds the section it crosses, and none above the first one', () => {
    const at = (y: number) => sectionAt([{ id: 'start', top: 50 - y }, { id: 'home', top: 900 - y }, { id: 'projects', top: 2000 - y }], 100);
    expect([-100, 0, 800, 5000].map(at)).toEqual([null, 'start', 'home', 'projects']);
  });
});
