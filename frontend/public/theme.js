// Set the palette before first paint, including on a direct link to a post.
try {
  const choice = localStorage.getItem('aic.theme');
  document.documentElement.dataset.bsTheme =
    choice === 'dark' || (!choice && matchMedia('(prefers-color-scheme: dark)').matches)
      ? 'dark'
      : 'light';
} catch {
  // The light palette works without browser storage.
}
