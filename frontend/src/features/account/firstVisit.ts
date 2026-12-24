// Only a successful registration arms the welcome screen. Never infer that a
// returning member is new from the absence of browser data.
const key = (id: string) => 'aic.welcome.pending.' + id;
const ephemeral = new Set<string>();

export function markRegistered(id: string) {
  try {
    localStorage.setItem(key(id), '1');
  } catch {
    ephemeral.add(id);
  }
}
export function consumeFirstVisit(id: string) {
  if (ephemeral.delete(id)) return true;
  try {
    if (localStorage.getItem(key(id)) !== '1') return false;
    localStorage.removeItem(key(id));
    return true;
  } catch {
    return false;
  }
}
