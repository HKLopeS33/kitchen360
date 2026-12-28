import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

/*
  Cancelamento automático de pedidos não aceitos.

  Chamada a cada minuto pelo agendador do banco (pg_cron, ver
  supabase-auto-cancel.sql) com o cabeçalho x-cron-secret. Para cada pedido
  pago que está "aguardando aceite" há mais de N minutos (padrão 5):
    1) cancela o pedido (só se continuar pendente — se a loja aceitou, nada muda);
    2) estorna o pagamento no Mercado Pago (conta da loja);
    3) fecha a loja (is_open_today = false);
    4) registra a taxa (padrão R$ 1,00) para a próxima mensalidade;
    5) avisa o admin, a loja e o cliente.

  "Verify JWT" desta função deve ficar DESLIGADO (quem chama é o banco).
*/

const ok = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const brl = (n: number) => `R$ ${Number(n).toFixed(2).replace('.', ',')}`;

type Secret = {
  mp_access_token: string | null; mp_refresh_token: string | null;
  mp_token_expires_at: string | null; mp_connected_via: string | null;
};

/** Token da loja, renovado quando faltam menos de 15 dias para vencer (modo conectado). */
async function storeToken(db: ReturnType<typeof createClient>, restaurantId: string): Promise<string> {
  const { data } = await db.from('restaurant_secrets')
    .select('mp_access_token, mp_refresh_token, mp_token_expires_at, mp_connected_via')
    .eq('restaurant_id', restaurantId).maybeSingle();
  const s = data as Secret | null;
  const token = s?.mp_access_token?.trim() ?? '';
  if (!s || s.mp_connected_via !== 'oauth' || !s.mp_refresh_token || !s.mp_token_expires_at) return token;
  if (new Date(s.mp_token_expires_at).getTime() - Date.now() > 15 * 24 * 3600 * 1000) return token;
  const id = Deno.env.get('MP_CLIENT_ID') ?? '', secret = Deno.env.get('MP_CLIENT_SECRET') ?? '';
  if (!id || !secret) return token;
  try {
    const r = await fetch('https://api.mercadopago.com/oauth/token', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: id, client_secret: secret, grant_type: 'refresh_token', refresh_token: s.mp_refresh_token }),
    });
    if (!r.ok) return token;
    const t = await r.json();
    if (!t?.access_token) return token;
    await db.from('restaurant_secrets').update({
      mp_access_token: t.access_token,
      mp_refresh_token: t.refresh_token ?? s.mp_refresh_token,
      mp_token_expires_at: new Date(Date.now() + (Number(t.expires_in) || 15552000) * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    }).eq('restaurant_id', restaurantId);
    return String(t.access_token);
  } catch { return token; }
}

/** Estorno total do pagamento. Pix e cartão aprovados podem ser estornados. */
async function refund(token: string, paymentId: string, orderId: string): Promise<'refunded' | 'failed' | 'not_needed'> {
  try {
    const info = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, { headers: { Authorization: `Bearer ${token}` } });
    if (info.ok) {
      const p = await info.json();
      if (p.status === 'refunded' || p.status === 'cancelled') return 'refunded';
      // Pagamento ainda não aprovado (ex.: Pix não pago): cancela em vez de estornar.
      if (p.status === 'pending' || p.status === 'in_process') {
        const c = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, {
          method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'cancelled' }),
        });
        return c.ok ? 'not_needed' : 'failed';
      }
    }
    const r = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}/refunds`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'X-Idempotency-Key': `autocancel-${orderId}` },
      body: '{}',
    });
    if (!r.ok) console.error('estorno falhou', paymentId, r.status, (await r.text()).slice(0, 300));
    return r.ok ? 'refunded' : 'failed';
  } catch (e) {
    console.error('estorno erro', e);
    return 'failed';
  }
}

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
    auth: { persistSession: false },
  });

  // Só o agendador do banco pode chamar.
  const { data: sec } = await db.from('platform_secrets').select('value').eq('key', 'cron_secret').maybeSingle();
  if (!sec?.value || req.headers.get('x-cron-secret') !== sec.value) return ok({ error: 'forbidden' }, 403);

  const { data: cfg } = await db.from('app_settings').select('key, value').in('key', ['auto_cancel_minutes', 'auto_cancel_fee']);
  const conf = Object.fromEntries((cfg ?? []).map(r => [r.key, r.value]));
  const minutes = Math.max(1, Number(conf.auto_cancel_minutes) || 5);
  const fee = Math.max(0, Number(conf.auto_cancel_fee ?? 1) || 0);
  const limit = new Date(Date.now() - minutes * 60 * 1000).toISOString();

  const { data: due } = await db.from('orders')
    .select('id, order_number, restaurant_id, client_id, total, payment_id, payment_method, pending_since, created_at')
    .eq('status', 'pending')
    .lt('pending_since', limit)
    .limit(20);

  const { data: admins } = await db.from('profiles').select('id').eq('role', 'admin');
  const results: unknown[] = [];

  for (const o of due ?? []) {
    // 1) Cancela só se ainda estiver pendente (a loja pode ter aceitado agora).
    const { data: claimed } = await db.from('orders')
      .update({ status: 'cancelled', cancel_reason: 'auto_timeout', auto_cancelled_at: new Date().toISOString() })
      .eq('id', o.id).eq('status', 'pending')
      .select('id').maybeSingle();
    if (!claimed) continue;

    const { data: rest } = await db.from('restaurants').select('id, name, owner_id').eq('id', o.restaurant_id).maybeSingle();

    // 2) Estorno.
    let refundStatus: 'refunded' | 'failed' | 'not_needed' = 'not_needed';
    if (o.payment_id) {
      const token = await storeToken(db, o.restaurant_id);
      refundStatus = token ? await refund(token, String(o.payment_id), o.id) : 'failed';
    }
    await db.from('orders').update({
      refund_status: refundStatus,
      ...(refundStatus === 'refunded' ? { payment_status: 'refunded' } : {}),
    }).eq('id', o.id);

    // 3) Fecha a loja.
    await db.from('restaurants').update({ is_open_today: false }).eq('id', o.restaurant_id);

    // 4) Taxa.
    if (fee > 0) {
      await db.from('store_charges').upsert(
        { restaurant_id: o.restaurant_id, order_id: o.id, amount: fee, reason: 'Pedido não aceito em ' + minutes + ' min (cancelamento automático)' },
        { onConflict: 'order_id', ignoreDuplicates: true },
      );
    }

    // 5) Avisos.
    const store = rest?.name ?? 'Loja';
    // 'card' = cartão na maquininha, na entrega ('credit_card' é o pago pelo app).
    const onDelivery = !o.payment_id && ['cash', 'card'].includes(o.payment_method);
    const refundText = refundStatus === 'refunded' ? 'estornado' : refundStatus === 'not_needed' ? 'sem cobrança a estornar' : 'ESTORNO FALHOU — verificar';
    const notes: Record<string, unknown>[] = [];
    for (const a of admins ?? []) {
      notes.push({
        user_id: a.id, type: 'system',
        title: `Cancelamento automático: ${store} · pedido #${o.order_number}`,
        body: `Não aceito em ${minutes} min. Loja fechada · ${refundText} · taxa ${brl(fee)}.`,
        data: { kind: 'auto_cancel', order_id: o.id, restaurant_id: o.restaurant_id, refund: refundStatus, url: '/admin?aba=lojas' },
      });
    }
    if (rest?.owner_id) {
      notes.push({
        user_id: rest.owner_id, type: 'system',
        title: `Pedido #${o.order_number} cancelado automaticamente`,
        body: `Ele não foi aceito em ${minutes} minutos. ${onDelivery ? 'Sua' : 'O cliente foi reembolsado, sua'} loja foi fechada e uma taxa de ${brl(fee)} entra na próxima mensalidade. Abra a loja de novo quando puder atender.`,
        data: { kind: 'auto_cancel', order_id: o.id, url: '/meu-restaurante' },
      });
    }
    if (o.client_id) {
      notes.push({
        user_id: o.client_id, type: 'system',
        title: `Pedido #${o.order_number} cancelado`,
        body: onDelivery
          ? `${store} não confirmou o pedido a tempo. Era ${o.payment_method === 'cash' ? 'em dinheiro' : 'no cartão, na entrega'}: você não pagou nada.`
          : refundStatus === 'failed'
          ? `${store} não confirmou o pedido a tempo. Nossa equipe vai providenciar o reembolso de ${brl(Number(o.total))}.`
          : `${store} não confirmou o pedido a tempo. O valor de ${brl(Number(o.total))} foi devolvido para você.`,
        data: { kind: 'auto_cancel', order_id: o.id, url: `/pedido/${o.id}` },
      });
    }
    if (notes.length) await db.from('notifications').insert(notes);

    results.push({ order: o.order_number, refund: refundStatus });
  }

  // Pedidos pagos que a própria loja cancelou (a qualquer momento): o banco põe o
  // estorno na fila e, se passou do tempo, já lança a taxa
  // (supabase-cancelamento-apos-limite.sql). Aqui só falta devolver o dinheiro.
  const { data: queued } = await db.from('orders')
    .select('id, order_number, restaurant_id, client_id, total, payment_id')
    .eq('status', 'cancelled').eq('refund_status', 'queued')
    .limit(20);
  for (const o of queued ?? []) {
    const token = o.payment_id ? await storeToken(db, o.restaurant_id) : '';
    const refundStatus = !o.payment_id ? 'not_needed' : token ? await refund(token, String(o.payment_id), o.id) : 'failed';
    const { data: done } = await db.from('orders').update({
      refund_status: refundStatus,
      ...(refundStatus === 'refunded' ? { payment_status: 'refunded' } : {}),
    }).eq('id', o.id).eq('refund_status', 'queued').select('id').maybeSingle();
    if (!done) continue;

    const { data: rest } = await db.from('restaurants').select('name').eq('id', o.restaurant_id).maybeSingle();
    const store = rest?.name ?? 'Loja';
    const notes: Record<string, unknown>[] = (admins ?? []).map(a => ({
      user_id: a.id, type: 'system',
      title: `Cancelado pela loja: ${store} · pedido #${o.order_number}`,
      body: refundStatus === 'failed' ? 'ESTORNO FALHOU — verificar.' : refundStatus === 'refunded' ? 'Valor estornado ao cliente.' : 'Sem cobrança a estornar.',
      data: { kind: 'auto_cancel', order_id: o.id, restaurant_id: o.restaurant_id, refund: refundStatus, url: '/admin?aba=lojas' },
    }));
    if (o.client_id && refundStatus !== 'not_needed') {
      notes.push({
        user_id: o.client_id, type: 'system',
        title: refundStatus === 'refunded' ? `Reembolso do pedido #${o.order_number}` : `Pedido #${o.order_number} cancelado`,
        body: refundStatus === 'refunded'
          ? `O valor de ${brl(Number(o.total))} foi devolvido para você.`
          : `Nossa equipe vai providenciar o reembolso de ${brl(Number(o.total))}.`,
        data: { kind: 'auto_cancel', order_id: o.id, url: `/pedido/${o.id}` },
      });
    }
    if (notes.length) await db.from('notifications').insert(notes);
    results.push({ order: o.order_number, refund: refundStatus });
  }

  return ok({ checked: (due?.length ?? 0) + (queued?.length ?? 0), cancelled: results });
});
