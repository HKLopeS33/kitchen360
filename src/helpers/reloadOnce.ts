const KEY = 'reloaded-blank'; // o mesmo nome é usado no script do index.html
const EVERY_MS = 60_000;

/** Quanto falta para poder recarregar de novo (0 = já pode). Evita recarregar sem parar. */
export function reloadWait() {
  let last = 0;
  try { last = Number(sessionStorage.getItem(KEY)) || 0; } catch { /* ignore */ }
  return Math.max(0, EVERY_MS - (Date.now() - last));
}

export function reloadNow() {
  try { sessionStorage.setItem(KEY, String(Date.now())); } catch { /* ignore */ }
  window.location.reload();
}
