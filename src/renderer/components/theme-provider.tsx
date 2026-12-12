import { useEffect, useMemo, useState } from 'react';

import {
  resolveTheme,
  ThemeProviderContext,
  type Theme,
} from '@renderer/hooks/useTheme';

type ThemeProviderProps = {
  children: React.ReactNode;
};

/** Where the theme the person chose is kept between launches. */
// The key of a stored value, which nobody reads as words.
// eslint-disable-next-line lingui/no-unlocalized-strings
const STORAGE_KEY = 'desktop-theme';

export function ThemeProvider({
  children,
  ...props
}: ThemeProviderProps): React.ReactElement {
  const [theme, setTheme] = useState<Theme>(() =>
    // The system's theme until the person picks one of their own, which is
    // what `resolveTheme` answers for anything the store does not hold. The
    // name is what the app stores, not a word anybody reads.
    // eslint-disable-next-line lingui/no-unlocalized-strings
    resolveTheme(localStorage.getItem(STORAGE_KEY) ?? 'system')
  );

  useEffect(() => {
    const root = window.document.documentElement;

    const applyTheme = (resolved: 'light' | 'dark'): void => {
      root.classList.remove('light', 'dark');
      root.classList.add(resolved);
      // The window controls sit in an overlay the system draws, outside the
      // document, so the class above cannot reach them. The main process is
      // told which theme the app resolved to and colors the overlay itself,
      // see shared/windowTheme.ts.
      void window.ipc.electron.window.setTheme(resolved);
    };

    if (theme !== 'system') {
      applyTheme(theme);
      return;
    }

    // While the theme is 'system', follow the OS preference live
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    applyTheme(mediaQuery.matches ? 'dark' : 'light');

    const onSystemThemeChange = (event: MediaQueryListEvent): void => {
      applyTheme(event.matches ? 'dark' : 'light');
    };
    mediaQuery.addEventListener('change', onSystemThemeChange);

    return () => {
      mediaQuery.removeEventListener('change', onSystemThemeChange);
    };
  }, [theme]);

  // One value per render would re-render every part that reads the theme.
  // `setTheme` from `useState` is stable, so the theme is the only dependency.
  const value = useMemo(
    () => ({
      theme,
      setTheme: (next: Theme) => {
        localStorage.setItem(STORAGE_KEY, next);
        setTheme(next);
      },
    }),
    [theme]
  );

  return (
    <ThemeProviderContext.Provider {...props} value={value}>
      {children}
    </ThemeProviderContext.Provider>
  );
}
