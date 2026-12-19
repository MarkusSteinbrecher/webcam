/**
 * Theme: follow the OS by default; the toggle cycles light → dark → OS.
 * Sets data-theme on <html> (SteinerDesign switches color-scheme from it),
 * never swaps variables.
 */
export type ThemeChoice = 'light' | 'dark' | 'system';
const KEY = 'webcam.theme';
const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
const listeners = new Set<(resolved: 'light' | 'dark') => void>();

export function themeChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

export function resolvedTheme(): 'light' | 'dark' {
  const choice = themeChoice();
  if (choice !== 'system') return choice;
  return media?.matches ? 'dark' : 'light';
}

export function applyTheme(choice: ThemeChoice = themeChoice()): void {
  const root = document.documentElement;
  if (choice === 'system') delete root.dataset.theme;
  else root.dataset.theme = choice;
  try {
    if (choice === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {
    /* private mode */
  }
  const resolved = resolvedTheme();
  for (const fn of listeners) fn(resolved);
}

export function nextTheme(): ThemeChoice {
  const order: ThemeChoice[] = ['light', 'dark', 'system'];
  const next = order[(order.indexOf(themeChoice()) + 1) % order.length];
  applyTheme(next);
  return next;
}

export function onThemeChange(fn: (resolved: 'light' | 'dark') => void): void {
  listeners.add(fn);
}

media?.addEventListener('change', () => {
  if (themeChoice() === 'system') applyTheme('system');
});
