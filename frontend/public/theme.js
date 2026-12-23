// Runs before the first paint, so a dark page never flashes white. A file of its own because the
// CSP allows no inline scripts. Keep the key in step with src/shared/hooks/useTheme.ts.
try {
  if (window.localStorage.getItem('aic.theme') === 'dark') {
    document.documentElement.setAttribute('data-bs-theme', 'dark');
  }
} catch {
  // Private mode: the light theme.
}
