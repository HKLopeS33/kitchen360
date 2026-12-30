import { createClient, isAuthRetryableFetchError } from '@supabase/supabase-js';
import { logServerFailure } from './errorLog';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Supabase URL e Anon Key são obrigatórios. Configure o arquivo .env');
}

/* Link de redefinição de senha: o Supabase confirma o link assim que o app
   abre, antes de a tela "Redefinir senha" (carregada sob demanda) existir.
   Guarda aqui que a pessoa veio por esse link, e o erro, se o link venceu. */
export const RECOVERY_FLAG = 'pw-recovery';
export const RECOVERY_ERROR = 'pw-recovery-error';
try {
  const h = new URLSearchParams(location.hash.replace(/^#/, ''));
  const q = new URLSearchParams(location.search);
  if (h.get('type') === 'recovery' || (location.pathname === '/redefinir-senha' && (q.get('code') || h.get('access_token')))) {
    sessionStorage.setItem(RECOVERY_FLAG, String(Date.now()));
    sessionStorage.removeItem(RECOVERY_ERROR);
  }
  const err = h.get('error_description') || q.get('error_description');
  if (err && location.pathname === '/redefinir-senha') sessionStorage.setItem(RECOVERY_ERROR, err);
} catch { /* sem sessionStorage */ }

/* Renovação do login ao abrir o app depois de horas: o computador acabou de ligar e
   o Wi-Fi ainda está conectando. Espera a internet voltar e nunca fica preso
   numa conexão que não responde (sem isto, a tela ficava parada). */
const AUTH_TIMEOUT_MS = 10_000;
const authFetch: typeof fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!url.includes('/auth/v1/token?grant_type=refresh_token')) {
    const res = await fetch(input, init);
    logServerFailure(url, res.status);
    return res;
  }
  if (!navigator.onLine) {
    await new Promise<void>(resolve => {
      const done = () => { clearTimeout(t); window.removeEventListener('online', done); resolve(); };
      const t = setTimeout(done, AUTH_TIMEOUT_MS);
      window.addEventListener('online', done);
    });
  }
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), AUTH_TIMEOUT_MS);
  try { return await fetch(input, { ...init, signal: ctrl.signal }); } finally { clearTimeout(t); }
};

const AUTH_KEY = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: { storageKey: AUTH_KEY }, // o mesmo nome padrão: ninguém é desconectado
  global: { fetch: authFetch },
});

/** Há um login guardado neste aparelho, mesmo que ainda não tenha sido renovado. */
export function hasStoredSession() {
  try { return !!JSON.parse(localStorage.getItem(AUTH_KEY) || 'null')?.refresh_token; } catch { return false; }
}

supabase.auth.onAuthStateChange((event) => {
  if (event === 'PASSWORD_RECOVERY') {
    try { sessionStorage.setItem(RECOVERY_FLAG, String(Date.now())); } catch { /* ignore */ }
  }
});

/* ── Chamada das Edge Functions com sessão sempre válida ──
   No celular o token pode chegar vencido: o app ficou em segundo plano e a
   renovação automática não rodou, ou o relógio do aparelho está errado (o app
   acha que o token vale, o servidor diz que venceu). Por isso:
   1) renova o token antes de chamar, se faltar pouco para vencer;
   2) se a função responder "faça login", renova no servidor e tenta de novo. */
const LOGIN_ERROR = /fa[çc]a login|sess[aã]o expirou/i;
export const SESSION_EXPIRED_MSG = 'Sua sessão expirou. Entre na sua conta de novo.';

async function freshAccessToken(force = false): Promise<string | null> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return null;
  const msLeft = (session.expires_at ?? 0) * 1000 - Date.now();
  if (!force && msLeft > 120_000) return session.access_token;
  const { data, error } = await supabase.auth.refreshSession();
  // Internet falhou na renovação: a conta continua conectada; só não dá para usar agora.
  if (error && isAuthRetryableFetchError(error)) return session.access_token;
  if (error || !data.session) return force ? null : session.access_token;
  return data.session.access_token;
}

type InvokeOpts = { body?: unknown; method?: 'GET' | 'POST' };

export async function invokeFunction<T = any>(name: string, opts: InvokeOpts = {}): Promise<{ data: T | null; error: Error | null }> {
  const call = (token: string | null) => supabase.functions.invoke(name, {
    ...(opts.method ? { method: opts.method } : {}),
    ...(opts.body !== undefined ? { body: opts.body as any } : {}),
    ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
  });

  let token = await freshAccessToken();
  let res = await call(token);
  const needsLogin = (r: typeof res) => typeof (r.data as any)?.error === 'string' && LOGIN_ERROR.test((r.data as any).error);

  if (needsLogin(res)) {
    token = await freshAccessToken(true);
    if (!token) {
      // A sessão não pode mais ser renovada: sai de verdade para o app pedir login.
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      return { data: { error: SESSION_EXPIRED_MSG } as any, error: null };
    }
    res = await call(token);
  }
  return { data: res.data as T, error: res.error as Error | null };
}

/** Pedido sem cadastro ligado no Supabase? (Authentication > "Allow anonymous sign-ins") */
let guestAllowed: Promise<boolean> | null = null;
export function guestOrdersAllowed() {
  guestAllowed ??= fetch(`${supabaseUrl}/auth/v1/settings`, { headers: { apikey: supabaseAnonKey } })
    .then(r => r.json()).then(s => s?.external?.anonymous_users === true)
    .catch(() => { guestAllowed = null; return false; });
  return guestAllowed;
}

export type UserRole = 'client' | 'restaurant_owner' | 'admin';

export interface Profile {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  address: string;
  phone?: string;
  city?: string | null;
  state?: string | null;
  created_at: string;
}

export interface MenuItem {
  id: string;
  restaurant_id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image_url: string | null;
  available: boolean;
  created_at: string;
  // Preenchidos no app quando o item está em promoção (não existem na tabela).
  original_price?: number;
  promo_badge?: string | null;
  sort_order?: number;
  weekdays?: number[] | null;
  time_from?: string | null;
  time_until?: string | null;
  /** Unidades que ainda podem ser vendidas (null = sem limite). */
  stock_left?: number | null;
  /** Todo dia, à meia-noite, stock_left volta para este número (null = não repõe). */
  stock_daily?: number | null;
  /** O banco esgotou o item porque a quantidade acabou. */
  sold_out?: boolean;
}

export interface Restaurant {
  id: string;
  owner_id: string;
  category: string;
  name: string;
  description: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  open_time: string;
  close_time: string;
  is_open_today: boolean;
  free_shipping: boolean;
  /** Valor mínimo para o frete grátis (vazio/0 = todo pedido). */
  free_shipping_min?: number | null;
  whatsapp?: string | null;
  instagram?: string | null;
  logo_url?: string | null;
  neighborhood?: string | null;
  tags?: string[] | null;
  promo_text: string | null;
  delivery_time_min: number;
  delivery_time_max: number;
  image_url: string | null;
  mp_public_key?: string | null;
  mp_oauth_connected?: boolean;
  hidden_by_admin?: boolean;
  cash_allowed?: boolean;
  cash_enabled?: boolean;
  /** Cartão na entrega, com a maquininha da loja (usa a mesma permissão do dinheiro). */
  card_delivery_enabled?: boolean;
  hidden_at?: string | null;
  rating_avg?: number | null;
  rating_count?: number;
  featured_until?: string | null;
  featured_label?: string | null;
  mp_connected_at?: string | null;
  subscription_status: 'trial' | 'active' | 'past_due' | 'suspended';
  trial_ends_at: string;
  subscription_active_until: string | null;
  accepted_terms_at: string | null;
  created_at: string;
}
