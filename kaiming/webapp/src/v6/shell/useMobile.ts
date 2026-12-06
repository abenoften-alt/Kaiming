import { useEffect, useState } from 'react';

/** One breakpoint for the phone shell. Tablets keep the desktop rail unless they are narrower. */
export const MOBILE_MAX_WIDTH = 820;

export function useIsMobile(maxWidth: number = MOBILE_MAX_WIDTH): boolean {
  const [mobile, setMobile] = useState(() => window.matchMedia(`(max-width: ${String(maxWidth)}px)`).matches);
  useEffect(() => {
    const media = window.matchMedia(`(max-width: ${String(maxWidth)}px)`);
    const update = (): void => setMobile(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [maxWidth]);
  return mobile;
}

/**
 * iOS Safari shrinks the visual viewport instead of the layout viewport when the keyboard opens.
 * The shell follows the visual viewport so the composer stays above the keyboard; CSS `dvh`
 * alone leaves it behind the keyboard on those browsers.
 */
export function useMobileViewport(active: boolean): void {
  useEffect(() => {
    if (!active) {
      document.documentElement.style.removeProperty('--km-vh');
      return undefined;
    }
    const viewport = window.visualViewport;
    const update = (): void => {
      const height = viewport?.height ?? window.innerHeight;
      document.documentElement.style.setProperty('--km-vh', `${String(Math.round(height))}px`);
    };
    update();
    window.addEventListener('resize', update);
    viewport?.addEventListener('resize', update);
    viewport?.addEventListener('scroll', update);
    return () => {
      window.removeEventListener('resize', update);
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
      document.documentElement.style.removeProperty('--km-vh');
    };
  }, [active]);
}
