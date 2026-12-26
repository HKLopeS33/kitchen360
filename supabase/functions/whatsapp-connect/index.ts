import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

/*
  Conexão do WhatsApp da loja com a Meta (Cadastro Incorporado) e envio manual.

  POST { action: 'config' }                             → App ID e configuração para abrir a janela da Meta
  POST { action: 'connect', code, wabaId, phoneNumberId, usesApp } → conclui a conexão
  POST { action: 'disconnect' }                         → desfaz a conexão
  POST { action: 'send', conversationId, text }         → a loja responde pelo painel
  POST { action: 'send_menu', conversationId }          → a loja manda a foto do cardápio de hoje, com o link para pedir na legenda
  POST { action: 'profile_get' | 'profile_save' | 'profile_photo', restaurantId? } → perfil do WhatsApp (foto, recado, descrição, endereço, e-mail, sites).
       A loja mexe no dela; o admin passa restaurantId.
  POST { action: 'admin_test', restaurantId, phoneNumberId, wabaId } → só admin: liga um número da conta do PaPum (real ou de teste)
  POST { action: 'admin_add_number', restaurantId, phone, name, method } → só admin: põe o número da loja na conta do PaPum e manda o código (SMS ou ligação)
  POST { action: 'admin_verify_number', restaurantId, phoneNumberId, wabaId, code } → só admin: confere o código e liga o robô

  Segredos (Edge Functions → Secrets):
    META_APP_ID, META_APP_SECRET = aplicativo do PaPum na Meta
    META_CONFIG_ID               = configuração do "Login do Facebook para Empresas"
    WHATSAPP_ACCESS_TOKEN        = token da conta do WhatsApp do PaPum na Meta (permanente, de usuário do sistema)
    WHATSAPP_WABA_ID             = (opcional) conta do WhatsApp onde entram os números novos; sem ele, usa a dos números já ligados pelo admin
    META_TEST_TOKEN              = (opcional) usado se o de cima não existir
    META_GRAPH_VERSION           = (opcional) versão da API, padrão v27.0
  "Verify JWT" DESLIGADO: a própria função confere o login.
*/

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const ok = (body: unknown) => new Response(JSON.stringify(body), { headers: { ...cors, 'Content-Type': 'application/json' } });
const onlyDigits = (s: unknown) => String(s ?? '').replace(/\D/g, '');
const isId = (s: unknown): s is string => typeof s === 'string' && /^\d{5,30}$/.test(s);

const APP_URL = 'https://papumdelivery.com.br';
const VERSION = Deno.env.get('META_GRAPH_VERSION') || 'v27.0';
// deno-lint-ignore no-explicit-any
async function graph(path: string, token: string, body?: unknown, method?: string): Promise<{ ok: boolean; data: any; message: string }> {
  const res = await fetch(`https://graph.facebook.com/${VERSION}/${path}`, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) console.error('Meta', path.split('?')[0], res.status, JSON.stringify(data?.error ?? {}).slice(0, 400));
  return { ok: res.ok, data, message: String(data?.error?.message ?? '') };
}

/** O título do erro da Meta costuma ser genérico ("Invalid parameter"); o motivo vem nos outros campos. */
// deno-lint-ignore no-explicit-any
function metaReason(data: any): string {
  const e = data?.error ?? {};
  const parts = [e.message, e.error_user_title, e.error_user_msg, e.error_data?.details].map(x => typeof x === 'string' ? x.trim() : '').filter(Boolean);
  const code = e.code ? ` (código ${e.code}${e.error_subcode ? `/${e.error_subcode}` : ''})` : '';
  return `${[...new Set(parts)].join(' - ').slice(0, 400) || 'tente de novo'}${code}`;
}

/** Erro do cadastro manual: a Meta responde em inglês quando o ID é de outra coisa (Página, usuário) ou o token não tem acesso. */
const wabaError = (step: string, r: { data: unknown; message: string }) => /does not exist|missing permissions|nonexisting field|subscribed_fields|unsupported (get|post) request/i.test(r.message)
  ? 'O ID da conta do WhatsApp não é de uma conta do WhatsApp, ou o token (WHATSAPP_ACCESS_TOKEN) não tem acesso a ela. Pegue o ID em Configurações da empresa > Contas > Contas do WhatsApp.'
  : `A Meta não aceitou ${step}: ${metaReason(r.data)}`;

type Phone = { id: string; display_phone_number?: string; verified_name?: string };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false } });
  const APP_ID = Deno.env.get('META_APP_ID') ?? '';
  const APP_SECRET = Deno.env.get('META_APP_SECRET') ?? '';
  const CONFIG_ID = Deno.env.get('META_CONFIG_ID') ?? '';

  try {
    const body = await req.json().catch(() => ({}));
    const action = body?.action;

    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: auth } = await db.auth.getUser(jwt);
    const user = auth?.user;
    if (!user) return ok({ error: 'Faça login para continuar.' });

    // Guarda a conexão. O número só pode estar em uma loja.
    const save = async (restaurantId: string, wabaId: string, phone: Phone, token: string, expiresIn: number | undefined, pin: string | null, usesApp: boolean) => {
      const { error: e1 } = await db.from('whatsapp_bot_secrets').upsert({
        restaurant_id: restaurantId, access_token: token, pin,
        expires_at: expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : null, updated_at: new Date().toISOString(),
      }, { onConflict: 'restaurant_id' });
      if (e1) throw e1;
      const { error: e2 } = await db.from('whatsapp_bots').upsert({
        restaurant_id: restaurantId, status: 'connected', error: null, enabled: true, waba_id: wabaId, phone_number_id: phone.id,
        display_phone: phone.display_phone_number ?? null, verified_name: phone.verified_name ?? null, uses_app: usesApp,
        connected_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      }, { onConflict: 'restaurant_id' });
      if (e2) throw e2;
    };
    const takenByOther = async (restaurantId: string, phoneId: string) => {
      const { data } = await db.from('whatsapp_bots').select('restaurant_id').eq('phone_number_id', phoneId).neq('restaurant_id', restaurantId).maybeSingle();
      return !!data;
    };

    // ── Admin: número da conta do próprio PaPum, sem passar pela janela de conexão ──
    if (action === 'admin_test' || action === 'admin_add_number' || action === 'admin_verify_number') {
      const { data: prof } = await db.from('profiles').select('role').eq('id', user.id).maybeSingle();
      if (prof?.role !== 'admin') return ok({ error: 'Só o admin.' });
      const token = (Deno.env.get('WHATSAPP_ACCESS_TOKEN') || Deno.env.get('META_TEST_TOKEN') || '').trim();
      if (!token) return ok({ error: 'Cadastre o segredo WHATSAPP_ACCESS_TOKEN no Supabase.' });
      const { data: r } = await db.from('restaurants').select('id').eq('id', String(body.restaurantId ?? '')).maybeSingle();
      if (!r) return ok({ error: 'Escolha uma loja.' });

      // ── Número novo da loja: entra na conta do PaPum e a Meta manda o código ──
      if (action === 'admin_add_number') {
        const digits = onlyDigits(body.phone).replace(/^55(?=\d{10,11}$)/, '');
        if (!/^\d{10,11}$/.test(digits)) return ok({ error: 'Digite o número com DDD, como (87) 99603-0001.' });
        const name = String(body.name ?? '').trim();
        if (name.length < 3 || name.length > 60) return ok({ error: 'Digite o nome que vai aparecer no WhatsApp (o nome da loja).' });
        let wabaId = (Deno.env.get('WHATSAPP_WABA_ID') ?? '').trim();
        if (!isId(wabaId)) {
          const { data: bots } = await db.from('whatsapp_bots').select('waba_id').eq('uses_app', false).not('waba_id', 'is', null).limit(1);
          wabaId = String(bots?.[0]?.waba_id ?? '');
        }
        if (!isId(wabaId)) return ok({ error: 'Não sei em qual conta do WhatsApp colocar o número. Cadastre o segredo WHATSAPP_WABA_ID no Supabase.' });
        const list = await graph(`${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name,code_verification_status,platform_type&limit=100`, token);
        if (!list.ok) return ok({ error: wabaError('ao ler os números da conta', list) });
        type P = Phone & { code_verification_status?: string; platform_type?: string };
        const same = ((list.data?.data ?? []) as P[]).find(x => onlyDigits(x.display_phone_number).endsWith(digits.slice(-8)) && onlyDigits(x.display_phone_number).startsWith('55'));
        let phoneId = same?.id ?? '';
        if (phoneId && await takenByOther(r.id, phoneId)) return ok({ error: 'Este número já está conectado em outra loja.' });
        if (!phoneId) {
          const add = await graph(`${wabaId}/phone_numbers`, token, { cc: '55', phone_number: digits, verified_name: name });
          if (!add.ok) return ok({ error: `A Meta não aceitou o número: ${metaReason(add.data)}` });
          phoneId = String(add.data?.id ?? '');
          if (!isId(phoneId)) return ok({ error: 'A Meta não devolveu o número cadastrado. Tente de novo.' });
        }
        // Já confirmado antes (ou já na API): não precisa de código.
        if (same?.code_verification_status === 'VERIFIED' || same?.platform_type === 'CLOUD_API') return ok({ phoneNumberId: phoneId, wabaId, verified: true });
        const method = body.method === 'VOICE' ? 'VOICE' : 'SMS';
        const req = await graph(`${phoneId}/request_code`, token, { code_method: method, language: 'pt_BR' });
        if (!req.ok) return ok({ error: `A Meta não mandou o código: ${metaReason(req.data)}`, phoneNumberId: phoneId, wabaId });
        return ok({ phoneNumberId: phoneId, wabaId, sent: method });
      }

      if (!isId(body.phoneNumberId) || !isId(body.wabaId)) return ok({ error: 'Confira os dois números de identificação.' });
      if (await takenByOther(r.id, body.phoneNumberId)) return ok({ error: 'Este número já está conectado em outra loja.' });
      if (action === 'admin_verify_number') {
        const code = onlyDigits(body.code);
        if (!/^\d{6}$/.test(code)) return ok({ error: 'O código tem 6 números.' });
        const v = await graph(`${body.phoneNumberId}/verify_code`, token, { code });
        // Código já usado antes: a Meta recusa, mas o número fica confirmado. Segue para conectar.
        if (!v.ok && !/already verified/i.test(metaReason(v.data))) return ok({ error: `A Meta não aceitou o código: ${metaReason(v.data)}` });
      }
      // O número precisa ser mesmo desta conta do WhatsApp.
      const list = await graph(`${body.wabaId}/phone_numbers?fields=id,display_phone_number,verified_name,platform_type&limit=100`, token);
      if (!list.ok) return ok({ error: wabaError('ao ler os números da conta', list) });
      const phone = ((list.data?.data ?? []) as (Phone & { platform_type?: string })[]).find(x => x.id === body.phoneNumberId);
      if (!phone) return ok({ error: 'Este número não está nessa conta do WhatsApp. Confira os dois números de identificação.' });
      const { data: old } = await db.from('whatsapp_bot_secrets').select('pin').eq('restaurant_id', r.id).maybeSingle();
      let pin: string | null = old?.pin ?? null;
      // Número real recém-adicionado ainda não está ligado à API: registra agora.
      if (phone.platform_type !== 'CLOUD_API') {
        pin = pin ?? String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
        const reg = await graph(`${phone.id}/register`, token, { messaging_product: 'whatsapp', pin });
        if (!reg.ok) return ok({ error: `A Meta não registrou o número: ${metaReason(reg.data)}` });
      }
      let sub = await graph(`${body.wabaId}/subscribed_apps`, token, {});
      // A documentação da Meta faz esta chamada sem corpo: tenta assim antes de desistir.
      if (!sub.ok) sub = await graph(`${body.wabaId}/subscribed_apps`, token, undefined, 'POST');
      if (!sub.ok) return ok({ error: wabaError('ao ligar o robô à conta', sub) });
      await save(r.id, body.wabaId, { id: phone.id, display_phone_number: phone.display_phone_number, verified_name: phone.verified_name }, token, undefined, pin, false);
      return ok({ connected: true });
    }

    // ── Perfil do WhatsApp da loja ──
    if (action === 'profile_get' || action === 'profile_save' || action === 'profile_photo') {
      let rid = '';
      if (body.restaurantId) {
        const { data: prof } = await db.from('profiles').select('role').eq('id', user.id).maybeSingle();
        if (prof?.role !== 'admin') return ok({ error: 'Só o admin.' });
        rid = String(body.restaurantId);
      } else {
        const { data: mine } = await db.from('restaurants').select('id').eq('owner_id', user.id).maybeSingle();
        rid = mine?.id ?? '';
      }
      const [{ data: b }, { data: sec }] = await Promise.all([
        db.from('whatsapp_bots').select('phone_number_id, status').eq('restaurant_id', rid).maybeSingle(),
        db.from('whatsapp_bot_secrets').select('access_token').eq('restaurant_id', rid).maybeSingle(),
      ]);
      if (!b?.phone_number_id || b.status !== 'connected' || !sec?.access_token) return ok({ error: 'O WhatsApp desta loja não está conectado.' });
      const token = sec.access_token, path = `${b.phone_number_id}/whatsapp_business_profile`;

      if (action === 'profile_get') {
        const r = await graph(`${path}?fields=about,address,description,email,profile_picture_url,websites,vertical`, token);
        if (!r.ok) return ok({ error: `A Meta não mostrou o perfil: ${metaReason(r.data)}` });
        return ok({ profile: r.data?.data?.[0] ?? {} });
      }

      if (action === 'profile_save') {
        const txt = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
        const about = txt(body.about, 139), description = txt(body.description, 512), address = txt(body.address, 256), email = txt(body.email, 128);
        const websites = (Array.isArray(body.websites) ? body.websites : []).map((w: unknown) => txt(w, 256)).filter(Boolean).slice(0, 2);
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return ok({ error: 'Confira o e-mail.' });
        if (websites.some((w: string) => !/^https?:\/\/[^\s.]+\.[^\s]+$/i.test(w))) return ok({ error: 'Os sites precisam começar com https://' });
        const r = await graph(path, token, {
          messaging_product: 'whatsapp', vertical: 'RESTAURANT',
          ...(about ? { about } : {}), ...(description ? { description } : {}), ...(address ? { address } : {}),
          ...(email ? { email } : {}), ...(websites.length ? { websites } : {}),
        });
        if (!r.ok) return ok({ error: `A Meta não salvou: ${metaReason(r.data)}` });
        return ok({ saved: true });
      }

      // Foto: a Meta pede para subir o arquivo primeiro (sessão de envio do app) e depois usar o "handle".
      const m = /^data:(image\/(?:jpeg|png));base64,(.+)$/.exec(String(body.image ?? ''));
      if (!m) return ok({ error: 'Mande uma foto em JPG ou PNG.' });
      const bytes = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0));
      if (bytes.length > 5 * 1024 * 1024) return ok({ error: 'A foto passa de 5 MB.' });
      const app = await graph('app?fields=id', token);
      const appId = String(app.data?.id ?? APP_ID);
      if (!isId(appId)) return ok({ error: 'Não achei o aplicativo da Meta deste número.' });
      const up = await graph(`${appId}/uploads?file_name=perfil.${m[1] === 'image/png' ? 'png' : 'jpg'}&file_length=${bytes.length}&file_type=${m[1]}`, token, {});
      const session = String(up.data?.id ?? '');
      if (!up.ok || !session) return ok({ error: `A Meta não abriu o envio da foto: ${metaReason(up.data)}` });
      const put = await fetch(`https://graph.facebook.com/${VERSION}/${session}`, { method: 'POST', headers: { Authorization: `OAuth ${token}`, file_offset: '0' }, body: bytes });
      const handle = (await put.json().catch(() => ({})))?.h;
      if (!put.ok || !handle) { console.error('Meta upload', put.status); return ok({ error: 'A Meta não recebeu a foto. Tente outra imagem.' }); }
      const r = await graph(path, token, { messaging_product: 'whatsapp', profile_picture_handle: handle });
      if (!r.ok) return ok({ error: `A Meta não trocou a foto: ${metaReason(r.data)}` });
      return ok({ saved: true });
    }

    const { data: store } = await db.from('restaurants').select('id, whatsapp').eq('owner_id', user.id).maybeSingle();
    if (!store) return ok({ error: 'Estabelecimento não encontrado.' });
    const { data: allowed } = await db.rpc('chatbot_allowed', { p_restaurant: store.id });

    if (action === 'config') {
      if (!allowed) return ok({ error: 'Para conectar, as duas mensalidades precisam estar em dia.' });
      if (!APP_ID || !APP_SECRET || !CONFIG_ID) return ok({ error: 'A conexão com a Meta ainda não foi configurada pelo administrador.' });
      return ok({ appId: APP_ID, configId: CONFIG_ID, version: VERSION });
    }

    if (action === 'connect') {
      if (!allowed) return ok({ error: 'Para conectar, as duas mensalidades precisam estar em dia.' });
      const code = typeof body.code === 'string' ? body.code : '';
      if (!code || !isId(body.wabaId)) return ok({ error: 'A Meta não devolveu os dados do número. Tente conectar de novo.' });

      const q = new URLSearchParams({ client_id: APP_ID, client_secret: APP_SECRET, code });
      const tr = await fetch(`https://graph.facebook.com/${VERSION}/oauth/access_token?${q}`);
      const t = await tr.json().catch(() => ({}));
      if (!tr.ok || !t?.access_token) {
        console.error('Meta oauth', tr.status, JSON.stringify(t?.error ?? {}).slice(0, 300));
        return ok({ error: 'A Meta não confirmou a conexão. Tente de novo.' });
      }
      const token = String(t.access_token);

      // O número precisa mesmo pertencer à conta que a loja acabou de autorizar.
      const list = await graph(`${body.wabaId}/phone_numbers?fields=id,display_phone_number,verified_name`, token);
      if (!list.ok) return ok({ error: 'Não conseguimos ler o número autorizado. Tente conectar de novo.' });
      const phones = (list.data?.data ?? []) as Phone[];
      const mine = onlyDigits(store.whatsapp).slice(-8);
      const phone = isId(body.phoneNumberId) ? phones.find(p => p.id === body.phoneNumberId)
        : phones.length === 1 ? phones[0]
        : phones.find(p => mine.length === 8 && onlyDigits(p.display_phone_number).slice(-8) === mine);
      if (!phone) return ok({ error: 'Não achamos o número na conta autorizada. Confira se o WhatsApp em "Dados do estabelecimento" é o mesmo número e tente de novo.' });
      if (await takenByOther(store.id, phone.id)) return ok({ error: 'Este número já está conectado em outra loja.' });

      const { data: old } = await db.from('whatsapp_bot_secrets').select('pin').eq('restaurant_id', store.id).maybeSingle();
      const usesApp = body.usesApp === true;
      let pin: string | null = old?.pin ?? null;
      if (!usesApp) {
        // Número só na plataforma: precisa ser registrado. Com o aplicativo do celular, não.
        pin = pin ?? String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
        const reg = await graph(`${phone.id}/register`, token, { messaging_product: 'whatsapp', pin });
        if (!reg.ok) return ok({ error: `A Meta não registrou o número: ${reg.message || 'tente de novo'}` });
      }
      const sub = await graph(`${body.wabaId}/subscribed_apps`, token, {});
      if (!sub.ok) return ok({ error: 'A Meta não liberou o recebimento de mensagens. Tente de novo.' });
      await save(store.id, body.wabaId, phone, token, Number(t.expires_in) || undefined, pin, usesApp);
      if (usesApp) {
        // A Meta exige pedir a sincronização em até 24 h. Não guardamos o histórico antigo.
        await graph(`${phone.id}/smb_app_data`, token, { messaging_product: 'whatsapp', sync_type: 'smb_app_state_sync' });
        await graph(`${phone.id}/smb_app_data`, token, { messaging_product: 'whatsapp', sync_type: 'history' });
      }
      return ok({ connected: true, phone: phone.display_phone_number ?? null });
    }

    const { data: bot } = await db.from('whatsapp_bots').select('phone_number_id, waba_id').eq('restaurant_id', store.id).maybeSingle();
    const { data: secret } = await db.from('whatsapp_bot_secrets').select('access_token').eq('restaurant_id', store.id).maybeSingle();

    if (action === 'disconnect') {
      if (bot?.waba_id && secret?.access_token) await graph(`${bot.waba_id}/subscribed_apps`, secret.access_token, undefined, 'DELETE');
      await db.from('whatsapp_bot_secrets').delete().eq('restaurant_id', store.id);
      const { error } = await db.from('whatsapp_bots').update({
        status: 'disconnected', error: null, phone_number_id: null, waba_id: null, display_phone: null,
        verified_name: null, connected_at: null, updated_at: new Date().toISOString(),
      }).eq('restaurant_id', store.id);
      if (error) throw error;
      return ok({ connected: false });
    }

    if (action === 'send' || action === 'send_menu') {
      const menu = action === 'send_menu';
      const text = menu ? `😋 Cardápio de hoje!\n\n👉 Faça seu pedido por aqui:\n${APP_URL}/restaurantes/${store.id}`
        : typeof body.text === 'string' ? body.text.trim().slice(0, 4000) : '';
      if (!text) return ok({ error: 'Escreva a mensagem.' });
      if (!allowed) return ok({ error: 'Renove a mensalidade para responder por aqui.' });
      if (!bot?.phone_number_id || !secret?.access_token) return ok({ error: 'O WhatsApp não está conectado.' });
      const { data: c } = await db.from('wa_conversations').select('id, customer, last_customer_at')
        .eq('id', String(body.conversationId ?? '')).eq('restaurant_id', store.id).maybeSingle();
      if (!c) return ok({ error: 'Conversa não encontrada.' });
      if (!c.last_customer_at || Date.now() - new Date(c.last_customer_at).getTime() > 24 * 3600 * 1000) {
        return ok({ error: 'Já faz mais de 24 horas que o cliente escreveu. A Meta só deixa responder por aqui quando ele mandar outra mensagem.' });
      }
      // Foto de hoje (horário de Recife): a do dia da semana ou a de "Todo dia". Vem do cadastro da loja, nunca da tela.
      let photo = '';
      if (menu) {
        const { data: p } = await db.from('whatsapp_bots').select('menu_photos').eq('restaurant_id', store.id).maybeSingle();
        const all = (p?.menu_photos ?? {}) as Record<string, string>;
        photo = all[String(new Date(Date.now() - 3 * 3600 * 1000).getUTCDay())] ?? all.all ?? '';
        if (!photo) return ok({ error: 'Não há foto do cardápio de hoje. Coloque em Configurações, no cartão do chatbot.' });
      }
      const sent = await graph(`${bot.phone_number_id}/messages`, secret.access_token, {
        messaging_product: 'whatsapp', recipient_type: 'individual', to: c.customer, 
        ...(menu ? { type: 'image', image: { link: photo, caption: text } } : { type: 'text', text: { body: text, preview_url: true } }),
      });
      if (!sent.ok) return ok({ error: `A Meta não enviou: ${sent.message || 'tente de novo'}` });
      const { error } = await db.rpc('wa_log_message', {
        p_restaurant: store.id, p_customer: c.customer, p_name: null, p_wa_id: sent.data?.messages?.[0]?.id ?? null,
        p_author: 'store', p_kind: menu ? 'image' : 'text', p_body: menu ? `📷 Foto do cardápio de hoje\n${text}` : text,
      });
      if (error) console.error('mensagem enviada, mas não guardada:', error);
      return ok({ sent: true });
    }

    return ok({ error: 'Ação inválida.' });
  } catch (err) {
    console.error(err);
    return ok({ error: 'Algo deu errado na conexão. Tente de novo.' });
  }
});
