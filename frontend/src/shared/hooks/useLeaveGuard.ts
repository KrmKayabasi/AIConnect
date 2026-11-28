import { useCallback, useEffect, useRef } from 'react';
import { useBlocker, type BlockerFunction } from 'react-router-dom';

/**
 * Ask before leaving a page with unsaved content: in-app navigation is blocked until the user
 * answers the Discard / Keep editing dialog, and closing the tab triggers the browser prompt.
 * Call `allowNextNavigation()` right before navigating away on purpose (after saving).
 */
export function useLeaveGuard(isDirty: boolean) {
  const allowRef = useRef(false);

  const blocker = useBlocker(
    useCallback<BlockerFunction>(
      ({ currentLocation, nextLocation }) =>
        isDirty &&
        !allowRef.current &&
        !(nextLocation.state as { skipLeaveGuard?: boolean } | null)?.skipLeaveGuard &&
        (currentLocation.pathname !== nextLocation.pathname ||
          currentLocation.search !== nextLocation.search),
      [isDirty],
    ),
  );

  useEffect(() => {
    if (!isDirty) {
      return;
    }
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (allowRef.current) {
        return;
      }
      event.preventDefault();
      // Some browsers still need a returnValue to show the prompt.
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  return {
    isBlocked: blocker.state === 'blocked',
    proceed: () => blocker.proceed?.(),
    stay: () => blocker.reset?.(),
    allowNextNavigation: () => {
      allowRef.current = true;
    },
  };
}
