import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type PropsWithChildren,
} from 'react';

type Theme = 'light' | 'dark';

const themeKey = 'wms:theme';
const systemThemeQuery = '(prefers-color-scheme: dark)';
const ThemeContext = createContext<{
  theme: Theme;
  toggleTheme(): void;
} | null>(null);

function readThemePreference(): Theme | null {
  try {
    const saved = window.localStorage.getItem(themeKey);
    return saved === 'light' || saved === 'dark' ? saved : null;
  } catch {
    return null;
  }
}

function subscribeToSystemTheme(callback: () => void) {
  const media = window.matchMedia(systemThemeQuery);
  media.addEventListener('change', callback);
  return () => media.removeEventListener('change', callback);
}

function getSystemTheme(): Theme {
  return window.matchMedia(systemThemeQuery).matches ? 'dark' : 'light';
}

export function ThemeProvider({ children }: PropsWithChildren) {
  const [preference, setPreference] = useState(readThemePreference);
  const systemTheme = useSyncExternalStore(
    subscribeToSystemTheme,
    getSystemTheme,
  );
  const theme = preference ?? systemTheme;

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setPreference(next);

    try {
      window.localStorage.setItem(themeKey, next);
    } catch {
      // Pilihan tema tetap bisa digunakan selama halaman ini terbuka.
    }
  }

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('ThemeProvider is missing.');
  return value;
}
