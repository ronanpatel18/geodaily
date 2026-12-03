export const THEME_OPTIONS = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
  { value: 'system', label: 'System' },
];

// Browser chrome color; matches --bg for each theme in styles.css.
const CHROME_COLOR = { dark: '#0d111c', light: '#e6edfb' };

export const LIGHT_QUERY = '(prefers-color-scheme: light)';

/** Turns a saved preference into the theme to draw. Anything unknown stays dark. */
export function resolveTheme(preference, prefersLight) {
  if (preference === 'light') return 'light';
  if (preference === 'system' && prefersLight) return 'light';
  return 'dark';
}

export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', CHROME_COLOR[theme]);
}
