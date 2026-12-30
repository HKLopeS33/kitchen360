/* Para onde o cliente volta depois de entrar ou criar a conta (ex.: o carrinho). */
const KEY = 'papum-volta';
export function returnTo(path: string) { try { sessionStorage.setItem(KEY, path); } catch { /* ignore */ } }
export function takeReturn(fallback = '/restaurantes') {
  try {
    const p = sessionStorage.getItem(KEY);
    // Apaga só depois: no desenvolvimento a tela roda duas vezes.
    setTimeout(() => { try { sessionStorage.removeItem(KEY); } catch { /* ignore */ } }, 1000);
    return p?.startsWith('/') && !p.startsWith('//') ? p : fallback;
  } catch { return fallback; }
}
