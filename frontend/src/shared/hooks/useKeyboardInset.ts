import { useEffect } from 'react';

/**
 * Keeps `--aic-keyboard` on the root equal to the height an on-screen keyboard covers, so a bar
 * fixed to the bottom can sit on top of it (phones shrink the visual viewport, not the page).
 */
export function useKeyboardInset(): void {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) {
      return undefined;
    }
    const root = document.documentElement;
    const update = () => {
      // Pinch zoom also shrinks the visual viewport; that is not a keyboard.
      const covered =
        viewport.scale === 1 ? window.innerHeight - viewport.height - viewport.offsetTop : 0;
      root.style.setProperty('--aic-keyboard', `${Math.max(0, Math.round(covered))}px`);
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      root.style.removeProperty('--aic-keyboard');
    };
  }, []);
}
