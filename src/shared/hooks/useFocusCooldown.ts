import { useCallback, useRef } from 'react';

const DEFAULT_COOLDOWN_MS = 30_000;

/**
 * Prevents redundant API refetches on rapid tab switches or back navigation
 * while still allowing initial loads and explicit pull-to-refresh.
 */
export function useFocusCooldown(cooldownMs = DEFAULT_COOLDOWN_MS) {
  const lastFetchedAtRef = useRef(0);

  const shouldFetchOnFocus = useCallback(() => {
    return Date.now() - lastFetchedAtRef.current >= cooldownMs;
  }, [cooldownMs]);

  const markFetched = useCallback(() => {
    lastFetchedAtRef.current = Date.now();
  }, []);

  return { shouldFetchOnFocus, markFetched };
}
