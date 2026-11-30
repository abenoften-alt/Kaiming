import { useEffect, useState } from 'react';

export type ThemeSetting = 'light' | 'dark' | 'system';
export type ThemeMode = 'light' | 'dark';

const KEY = 'v6.theme';

function readSetting(): ThemeSetting {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'light' || value === 'dark' || value === 'system' ? value : 'light';
  } catch {
    return 'light';
  }
}

function systemMode(): ThemeMode {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function useTheme(): {
  readonly setting: ThemeSetting;
  readonly mode: ThemeMode;
  readonly setSetting: (value: ThemeSetting) => void;
} {
  const [setting, setState] = useState<ThemeSetting>(readSetting);
  const [system, setSystem] = useState<ThemeMode>(systemMode);
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (): void => setSystem(media.matches ? 'dark' : 'light');
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);
  const setSetting = (value: ThemeSetting): void => {
    setState(value);
    try {
      localStorage.setItem(KEY, value);
    } catch {
      // The preference is an optimisation; losing it must not break the screen.
    }
  };
  return { setting, mode: setting === 'system' ? system : setting, setSetting };
}
