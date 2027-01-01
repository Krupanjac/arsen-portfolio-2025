import { FramePacer } from './frame-pacer';

describe('FramePacer', () => {
  const REFRESH = 1000 / 144;
  const run = (pacer: FramePacer, frames: number, ms: (i: number) => number) => {
    for (let i = 0; i < frames; i++) pacer.update(ms(i));
  };

  it('draws every refresh while the frames make it', () => {
    const pacer = new FramePacer();
    run(pacer, 5000, (i) => (i % 40 === 0 ? REFRESH * 2 : REFRESH));
    expect(pacer.capped).toBe(false);
  });

  it('settles on an even share when they keep missing, and tries again later', () => {
    const pacer = new FramePacer();
    run(pacer, 400, (i) => (i % 3 === 0 ? REFRESH * 2 : REFRESH));
    expect(pacer.capped).toBe(true);
    let waited = 0;
    for (; pacer.capped && waited < 20_000; waited += REFRESH * 2) pacer.update(REFRESH * 2);
    expect(pacer.capped).toBe(false);
    expect(waited).toBeGreaterThan(10_000);
  });

  it('does not judge the slow frames after a pause', () => {
    const pacer = new FramePacer();
    run(pacer, 300, () => REFRESH);
    pacer.resumed();
    run(pacer, 50, () => REFRESH * 3);
    run(pacer, 300, () => REFRESH);
    expect(pacer.capped).toBe(false);
  });
});
