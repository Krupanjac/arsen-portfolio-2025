import { THEME_STORAGE_KEY, ThemePreference } from './theme-preference';

describe('ThemePreference', () => {
  let light: boolean;
  let listener: (() => void) | null;
  let kept: [string, string | null][];

  /** The system switches between light and dark. */
  const switchTo = (toLight: boolean) => { light = toLight; listener?.(); };

  beforeEach(() => {
    kept = ['theme', THEME_STORAGE_KEY].map((key) => [key, localStorage.getItem(key)]);
    kept.forEach(([key]) => localStorage.removeItem(key));
    light = false;
    listener = null;
    spyOn(window, 'matchMedia').and.returnValue({
      get matches() { return light; },
      addEventListener: (_: string, fn: () => void) => { listener = fn; },
      removeEventListener: () => { listener = null; },
    } as unknown as MediaQueryList);
  });

  afterEach(() => kept.forEach(([key, value]) => (value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value))));

  it('takes the system\'s theme, and dark when it asks for nothing', () => {
    expect(new ThemePreference(() => {}).theme).toBe('dark');
    light = true;
    expect(new ThemePreference(() => {}).theme).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it('follows the system until the visitor picks, then keeps the pick', () => {
    const changed = jasmine.createSpy();
    const p = new ThemePreference(changed);
    switchTo(true);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(p.theme).toBe('light');

    p.toggle();
    switchTo(false);
    switchTo(true);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(p.theme).toBe('dark');
    expect(new ThemePreference(() => {}).theme).toBe('dark');
  });

  it('goes back to following the system when the visitor picks what it has', () => {
    const p = new ThemePreference(() => {});
    p.toggle();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    p.toggle();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    switchTo(true);
    expect(p.theme).toBe('light');
  });

  it('reads an old "light" as a pick, but not the "dark" every visit used to save', () => {
    localStorage.setItem('theme', 'light');
    expect(new ThemePreference(() => {}).theme).toBe('light');
    localStorage.setItem('theme', 'dark');
    light = true;
    expect(new ThemePreference(() => {}).theme).toBe('light');
  });

  it('stops listening when disposed', () => {
    new ThemePreference(() => {}).dispose();
    expect(listener).toBeNull();
  });
});
