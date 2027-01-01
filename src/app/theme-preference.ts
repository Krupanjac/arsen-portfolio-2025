export type Theme = 'light' | 'dark';

/** Only ever a choice the visitor made. src/index.html reads it too, before the first paint. */
export const THEME_STORAGE_KEY = 'theme-choice';
/**
 * Until 2027-01 every visit saved a theme here, so "dark" says nothing. "light"
 * could only come from the button.
 */
const OLD_STORAGE_KEY = 'theme';

/**
 * The theme: what the visitor picked on this device, else what the system asks
 * for, else dark. Follows the system while there is no pick, and picking what
 * the system already has goes back to following it.
 */
export class ThemePreference {
  private readonly system = window.matchMedia?.('(prefers-color-scheme: light)');
  private choice = ThemePreference.read();

  /** @param onChange called when the system's setting changes the theme */
  constructor(private readonly onChange: () => void) {
    this.system?.addEventListener?.('change', this.onSystem);
  }

  get theme(): Theme {
    return this.choice ?? this.systemTheme;
  }

  toggle(): void {
    const next: Theme = this.theme === 'dark' ? 'light' : 'dark';
    this.choice = next === this.systemTheme ? null : next;
    try {
      localStorage.removeItem(OLD_STORAGE_KEY);
      if (this.choice) localStorage.setItem(THEME_STORAGE_KEY, this.choice);
      else localStorage.removeItem(THEME_STORAGE_KEY);
    } catch {}
  }

  dispose(): void {
    this.system?.removeEventListener?.('change', this.onSystem);
  }

  private get systemTheme(): Theme {
    return this.system?.matches ? 'light' : 'dark';
  }

  private readonly onSystem = (): void => {
    if (!this.choice) this.onChange();
  };

  private static read(): Theme | null {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
      return localStorage.getItem(OLD_STORAGE_KEY) === 'light' ? 'light' : null;
    } catch {
      return null;
    }
  }
}
