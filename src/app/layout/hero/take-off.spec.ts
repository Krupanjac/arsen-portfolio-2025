import { TAKE_OFF_MS, takeOff } from './take-off';

describe('takeOff', () => {
  it('moves on the first frame, never back, and arrives', () => {
    expect(takeOff(0)).toBe(0);
    expect(takeOff(16)).toBeGreaterThan(0.01);
    let last = 0;
    for (let ms = 0; ms <= TAKE_OFF_MS; ms += 8) {
      const at = takeOff(ms);
      expect(at).toBeGreaterThanOrEqual(last);
      last = at;
    }
    expect(takeOff(TAKE_OFF_MS)).toBe(1);
  });
});
