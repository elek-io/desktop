import { createContext, useContext } from 'react';

/** Every theme the app can be set to, `system` being the one it starts on. */
// A theme's name is what the app stores and what a control hands back, not a
// word anybody reads: `user-dropdown.tsx` holds the words of the three.
// eslint-disable-next-line lingui/no-unlocalized-strings
export const themes = ['dark', 'light', 'system'] as const;

export type Theme = (typeof themes)[number];

/**
 * Which theme a value stands for, with `system` for a value that is none.
 *
 * A control hands its value back as a plain string, so this is what narrows it
 * to the three above rather than an assertion.
 *
 * @param value What the control was set to.
 */
export function resolveTheme(value: string): Theme {
  return themes.find((theme) => theme === value) ?? 'system';
}

type ThemeProviderState = {
  theme: Theme;
  setTheme: (theme: Theme) => void;
};

const initialState: ThemeProviderState = {
  theme: 'system',
  setTheme: () => null,
};

export const ThemeProviderContext =
  createContext<ThemeProviderState>(initialState);

export const useTheme = (): ThemeProviderState => {
  const context = useContext(ThemeProviderContext);

  // oxlint-disable-next-line typescript/no-unnecessary-condition -- The context is typed as its own state, so only a hook called outside the provider reaches this.
  if (context === undefined)
    throw new Error('useTheme must be used within a ThemeProvider');

  return context;
};
