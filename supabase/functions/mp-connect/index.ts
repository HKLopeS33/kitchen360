import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

/*
  "Conectar com Mercado Pago" (OAuth do modo marketplace).

  POST { action: 'start' }               → link de autorização do Mercado Pago
  POST { action: 'finish', code, state } → troca o código pelo token da loja
  POST { action: 'disconnect' }          → remove a conexão

  Segredos da função (Edge Functions → Secrets):
    MP_CLIENT_ID      = App ID da aplicação do PaPum no Mercado Pago
    MP_CLIENT_SECRET  = Client Secret da mesma aplicação
    APP_URL           = endereço do site (ex.: https://papumdelivery.com.br)
  O endereço de retorno cadastrado na aplicação do Mercado Pago precisa ser
    {APP_URL}/mercadopago/retorno
*/

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const ok = (body: unknown) => new Response(JSON.stringify(body), { headers: { ...cors, 'Content-Type': 'application/json' } });

const STATE_TTL_MS = 20 * 60 * 1000;

// PKCE: o Mercado Pago exige quando a opção está ligada na aplicação.
// O code_verifier sai do "state" + Client Secret (só o servidor consegue refazer),
// então não precisa ser guardado no banco.
const enc = new TextEncoder();
const b64url = (b: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function codeVerifier(state: string, secret: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(`pkce:${state}`)));
}
const codeChallenge = async (verifier: string) => b64url(await crypto.subtle.digest('SHA-256', enc.encode(verifier)));

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const CLIENT_ID = Deno.env.get('MP_CLIENT_ID') ?? '';
  const CLIENT_SECRET = Deno.env.get('MP_CLIENT_SECRET') ?? '';
  const APP_URL = (Deno.env.get('APP_URL') ?? 'https://papumdelivery.com.br').replace(/\/$/, '');
  const REDIRECT_URI = `${APP_URL}/mercadopago/retorno`;

  const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
    auth: { persistSession: false },
  });

  try {
    if (!CLIENT_ID || !CLIENT_SECRET) {
      return ok({ error: 'A conexão com o Mercado Pago ainda não foi configurada pelo administrador.' });
    }

    const body = await req.json().catch(() => ({}));
    const action = body?.action;

    // O retorno ('finish') não exige login: no app instalado o Mercado Pago abre
    // no navegador do celular, onde a loja não está logada. A loja é identificada
    // pelo "state" (aleatório, de uso único, vale 20 min), criado no 'start' por
    // quem estava logado.
    let user: { id: string } | null = null;
    let restaurant: { id: string } | null = null;
    if (action !== 'finish') {
      const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
      const { data: auth } = await db.auth.getUser(jwt);
      user = auth?.user ?? null;
      if (!user) return ok({ error: 'Faça login para continuar.' });
      const { data: r } = await db.from('restaurants').select('id').eq('owner_id', user.id).maybeSingle();
      restaurant = r;
      if (!restaurant) return ok({ error: 'Cadastre seu estabelecimento antes de conectar o Mercado Pago.' });
    }

    // ── Início: gera o link de autorização ──
    if (action === 'start') {
      const state = crypto.randomUUID();
      await db.from('mp_oauth_states').delete().lt('created_at', new Date(Date.now() - STATE_TTL_MS).toISOString());
      const { error } = await db.from('mp_oauth_states').insert({ state, restaurant_id: restaurant!.id, user_id: user!.id });
      if (error) throw error;
      const url = new URL('https://auth.mercadopago.com.br/authorization');
      url.searchParams.set('client_id', CLIENT_ID);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('platform_id', 'mp');
      url.searchParams.set('state', state);
      url.searchParams.set('redirect_uri', REDIRECT_URI);
      url.searchParams.set('code_challenge', await codeChallenge(await codeVerifier(state, CLIENT_SECRET)));
      url.searchParams.set('code_challenge_method', 'S256');
      return ok({ url: url.toString() });
    }

    // ── Retorno: troca o código pelo token da loja ──
    if (action === 'finish') {
      const code = typeof body.code === 'string' ? body.code : '';
      const state = typeof body.state === 'string' ? body.state : '';
      if (!code || !state) return ok({ error: 'Retorno do Mercado Pago incompleto. Tente conectar de novo.' });

      const { data: st } = await db.from('mp_oauth_states').select('restaurant_id, user_id, created_at').eq('state', state).maybeSingle();
      await db.from('mp_oauth_states').delete().eq('state', state);
      if (!st || Date.now() - new Date(st.created_at).getTime() > STATE_TTL_MS) {
        return ok({ error: 'Este link de conexão expirou. Volte ao app e toque em "Conectar com Mercado Pago" de novo.' });
      }
      const { data: owner } = await db.from('restaurants').select('id').eq('id', st.restaurant_id).eq('owner_id', st.user_id).maybeSingle();
      if (!owner) return ok({ error: 'Estabelecimento não encontrado. Tente conectar de novo.' });
      restaurant = owner;

      const res = await fetch('https://api.mercadopago.com/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({
          client_id: CLIENT_ID,
          client_secret: CLIENT_SECRET,
          grant_type: 'authorization_code',
          code,
          redirect_uri: REDIRECT_URI,
          code_verifier: await codeVerifier(state, CLIENT_SECRET),
        }),
      });
      const text = await res.text();
      if (!res.ok) {
        console.error('MP oauth error:', res.status, text.slice(0, 400));
        let why = '';
        try { const j = JSON.parse(text); why = String(j.message || j.error || '').slice(0, 160); } catch { /* sem detalhe */ }
        const sameAccount = /same|mesm|own|propr/i.test(why);
        return ok({
          error: sameAccount
            ? 'A conta Mercado Pago usada é a mesma da plataforma. Conecte com a conta Mercado Pago da loja.'
            : `O Mercado Pago não confirmou a conexão${why ? ` (${why})` : ''}. Tente de novo.`,
        });
      }
      const t = JSON.parse(text) as {
        access_token: string; refresh_token?: string; public_key?: string; user_id?: number | string;
        expires_in?: number; live_mode?: boolean;
      };
      if (!t.access_token) return ok({ error: 'O Mercado Pago não devolveu a autorização. Tente de novo.' });

      const expiresAt = new Date(Date.now() + (Number(t.expires_in) || 15552000) * 1000).toISOString();
      const { error: e1 } = await db.from('restaurant_secrets').upsert({
        restaurant_id: restaurant!.id,
        mp_access_token: t.access_token,
        mp_refresh_token: t.refresh_token ?? null,
        mp_user_id: t.user_id != null ? String(t.user_id) : null,
        mp_token_expires_at: expiresAt,
        mp_connected_via: 'oauth',
        updated_at: new Date().toISOString(),
      }, { onConflict: 'restaurant_id' });
      if (e1) throw e1;

      const { error: e2 } = await db.from('restaurants').update({
        mp_public_key: t.public_key ?? null,
        mp_oauth_connected: true,
        mp_connected_at: new Date().toISOString(),
      }).eq('id', restaurant!.id);
      if (e2) throw e2;

      return ok({ connected: true, liveMode: t.live_mode ?? null });
    }

    // ── Desconectar ──
    if (action === 'disconnect') {
      await db.from('restaurant_secrets').delete().eq('restaurant_id', restaurant!.id);
      await db.from('restaurants').update({ mp_public_key: null, mp_oauth_connected: false, mp_connected_at: null }).eq('id', restaurant!.id);
      return ok({ connected: false });
    }

    return ok({ error: 'Ação inválida' });
  } catch (err: any) {
    console.error(err);
    return ok({ error: 'Erro ao conectar com o Mercado Pago. Tente de novo.' });
  }
});
