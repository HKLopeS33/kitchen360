/* Registro de erros do site para o admin (aba "Funil e erros").
   Não usa o cliente do Supabase para não entrar em círculo e nunca atrapalha a tela:
   se falhar, falha em silêncio. Números, e-mails e códigos são retirados aqui e de novo no banco. */

const URL_ = import.meta.env.VITE_SUPABASE_URL as string;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
export type ErrorKind = 'aviso' | 'erro' | 'tela' | 'servidor';

// Só o site de verdade registra (ou o ambiente de teste, que tem servidor local).
const LOCAL = /^(localhost|127\.0\.0\.1)$/;
const enabled = typeof window !== 'undefined' && (!LOCAL.test(location.hostname) || /localhost|127\.0\.0\.1/.test(URL_ ?? ''));

export function deviceKind() {
  const ua = navigator.userAgent;
  if (/PaPum|; wv\)/i.test(ua) || (window as any).Capacitor?.isNativePlatform?.()) return 'app Android';
  if (/Electron/i.test(ua)) return 'app computador';
  if (/iPhone|iPad/i.test(ua)) return 'iPhone';
  if (/Android/i.test(ua)) return 'Android';
  return 'computador';
}

const missing = new Set<string>(); // função ainda não existe no banco: não insiste
/** Chama uma função do banco sem esperar resposta (continua mesmo se a pessoa sair da página). */
export function fireRpc(name: string, body: Record<string, unknown>) {
  if (!enabled || missing.has(name)) return;
  try {
    void fetch(`${URL_}/rest/v1/rpc/${name}`, {
      method: 'POST', keepalive: true,
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then(r => { if (r.status === 404) missing.add(name); }).catch(() => {});
  } catch { /* ignore */ }
}

export function scrub(s: string) {
  return s
    .replace(/[^\s@"'<>]+@[^\s@"'<>]+/g, '(e-mail)')
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ':id')
    .replace(/\+?\(?\d[\d\s().-]{5,}\d/g, '#');
}

const IGNORE = /ResizeObserver|^Script error\.?$|AbortError|signal is aborted|user aborted|chrome-extension|moz-extension|safari-extension/i;
const lastSent = new Map<string, number>();
let sent = 0;

export function logError(kind: ErrorKind, message: unknown, detail?: unknown) {
  try {
    const msg = scrub(String(message ?? '').trim()).slice(0, 300);
    const more = detail == null ? '' : scrub(String(detail)).slice(0, 600);
    if (!enabled || !msg || IGNORE.test(msg) || IGNORE.test(more) || sent >= 40) return;
    const place = scrub(location.pathname);
    const key = `${kind}|${msg}|${place}`;
    if (Date.now() - (lastSent.get(key) ?? 0) < 30_000) return;
    lastSent.set(key, Date.now());
    sent++;
    // Conta a pessoa uma vez por dia em cada erro.
    let first = true;
    try {
      const today = new Date().toLocaleDateString('sv');
      const seen = JSON.parse(localStorage.getItem('papum-errors') || 'null');
      const keys: string[] = seen?.day === today ? seen.keys : [];
      first = !keys.includes(key);
      if (first) localStorage.setItem('papum-errors', JSON.stringify({ day: today, keys: [...keys, key].slice(-60) }));
    } catch { /* sem localStorage */ }
    fireRpc('log_app_error', { p_kind: kind, p_message: msg, p_place: place, p_detail: more || null, p_device: deviceKind(), p_first: first });
  } catch { /* ignore */ }
}

/** Erros que a pessoa nem vê: falha de programação e respostas 5xx do servidor. */
export function installErrorLog() {
  window.addEventListener('error', e => { if (e.message) logError('tela', e.message, e.error?.stack ?? `${e.filename}:${e.lineno}`); });
  window.addEventListener('unhandledrejection', e => { const r = e.reason; logError('tela', r?.message ?? r, r?.stack); });
}

/** Resposta do Supabase com falha do servidor (5xx). */
export function logServerFailure(url: string, status: number) {
  if (status < 500) return;
  let path = url;
  try { path = new URL(url).pathname; } catch { /* ignore */ }
  logError('servidor', `Servidor respondeu ${status} em ${path}`);
}
