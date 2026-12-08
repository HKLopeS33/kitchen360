import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

/*
  Repasses automáticos por Pix aos entregadores (Mercado Pago Payouts).
  Só o admin chama.

  POST { action: 'send', couriers?: string[] }  → envia o saldo de cada entregador (ou só dos escolhidos)
  POST { action: 'refresh' }                    → consulta no Mercado Pago os repasses ainda em andamento

  Segredos da função (Edge Functions → Secrets):
    MP_PAYOUT_TOKEN        = Access Token da conta Mercado Pago do Pá Pum (de TESTE enquanto testa)
    MP_PAYOUT_MODE         = test (padrão) ou production
    MP_PAYOUT_PRIVATE_KEY  = chave privada Ed25519 (PEM) — obrigatória em produção;
                             a chave pública vai para a equipe de Integrações do Mercado Pago.
*/

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const ok = (body: unknown) => new Response(JSON.stringify(body), { headers: { ...cors, 'Content-Type': 'application/json' } });

// Mercado Pago Payouts (Pix) — partes usadas pelo envio e pelo webhook.
// Docs: https://www.mercadopago.com.br/developers/pt/docs/payouts/integration-configuration/money-transfers

const MP_API = 'https://api.mercadopago.com';

type PayoutConfig = { token: string; production: boolean; privateKey: string };

/** Lê os segredos. Sem MP_PAYOUT_MODE=production, tudo roda em modo TESTE. */
function payoutConfig(): PayoutConfig {
  return {
    token: (Deno.env.get('MP_PAYOUT_TOKEN') ?? '').trim(),
    production: (Deno.env.get('MP_PAYOUT_MODE') ?? 'test').trim().toLowerCase() === 'production',
    privateKey: (Deno.env.get('MP_PAYOUT_PRIVATE_KEY') ?? '').replace(/\\n/g, '\n').trim(),
  };
}

/** Assinatura Ed25519 do corpo exato da requisição, em Base64 (exigida em produção). */
async function signBody(body: string, pem: string): Promise<string> {
  const b64 = pem.replace(/-----BEGIN [^-]+-----/, '').replace(/-----END [^-]+-----/, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'Ed25519' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, key, new TextEncoder().encode(body)));
  let s = '';
  for (const b of sig) s += String.fromCharCode(b);
  return btoa(s);
}

/** Cabeçalhos comuns (modo teste: X-test-token true, sem assinatura). */
function mpHeaders(token: string, test: boolean, extra: Record<string, string> = {}) {
  return {
    'Authorization': `Bearer ${token}`,
    'Content-Type': 'application/json',
    'X-test-token': test ? 'true' : 'false',
    ...extra,
  };
}

/** Tipo e chave no formato que o Mercado Pago espera. */
function pixFor(type: string, key: string): { type: string; chave: string } {
  const digits = key.replace(/\D/g, '');
  switch (type) {
    case 'cpf': return { type: 'CPF', chave: digits };
    case 'cnpj': return { type: 'CNPJ', chave: digits };
    case 'email': return { type: 'EMAIL', chave: key.trim().toLowerCase() };
    case 'phone': {
      const d = digits.length <= 11 ? `55${digits}` : digits;
      return { type: 'PHONE', chave: `+${d}` };
    }
    default: return { type: 'PIX_CODE', chave: key.trim().toLowerCase() };
  }
}

/** Situação do Mercado Pago → situação no Pá Pum. */
function classify(status?: string | null, detail?: string | null): 'processing' | 'paid' | 'failed' {
  const s = (status ?? '').toLowerCase(), d = (detail ?? '').toLowerCase();
  if ((s === 'success' && d !== 'in_progress') || s === 'processed') return 'paid';
  if (['error', 'rejected', 'canceled', 'cancelled', 'refunded'].includes(s)) return 'failed';
  return 'processing';
}

const DETAIL_PT: Record<string, string> = {
  invalid_chave_pix: 'Chave Pix inválida, de outra pessoa ou bloqueada. Peça para o entregador conferir a chave.',
  missing_pix_alias: 'A chave Pix existe, mas os dados da conta estão incompletos.',
  incomplete_recipient_data: 'A chave Pix existe, mas os dados bancários estão incompletos.',
  downstream_service_unavailable: 'Falha temporária ao consultar a chave Pix. Tente de novo.',
  account_finder_internal_error: 'Erro do Mercado Pago ao consultar a chave Pix. Tente de novo.',
  processing_cancelled: 'A consulta da chave Pix foi cancelada. Tente de novo.',
  insufficient_funds: 'Saldo insuficiente na conta Mercado Pago do Pá Pum.',
  by_bank: 'Recusado pelo banco do entregador.',
  by_provider: 'Recusado pelo Mercado Pago.',
  high_risk: 'Recusado por segurança pelo Mercado Pago.',
  review_manual: 'Em análise manual no Mercado Pago.',
  refunded: 'Devolvido pelo banco do entregador.',
};
function friendly(status?: string | null, detail?: string | null, fallback?: string | null) {
  return DETAIL_PT[(detail ?? '').toLowerCase()] ?? fallback ?? `Mercado Pago: ${status ?? 'erro'}${detail ? ` (${detail})` : ''}`;
}

/** Consulta uma transação do repasse. */
async function getTransaction(cfg: PayoutConfig, payoutId: string, txId: string, test: boolean) {
  const r = await fetch(`${MP_API}/v1/payouts/${encodeURIComponent(payoutId)}/transactions/${encodeURIComponent(txId)}`, {
    headers: mpHeaders(cfg.token, test),
  });
  if (!r.ok) throw new Error(`Mercado Pago respondeu ${r.status}`);
  return await r.json() as { id: string; status?: string; status_detail?: string; external_reference?: string };
}

type Prepared = { payout_id: string; courier_id: string; name: string; amount: number; pix_key: string; pix_key_type: string; external_reference: string };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
  const db = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false } });

  try {
    // Só o admin.
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: auth } = await db.auth.getUser(jwt);
    const user = auth?.user;
    if (!user) return ok({ error: 'Faça login para continuar.' });
    const { data: prof } = await db.from('profiles').select('role').eq('id', user.id).maybeSingle();
    if (prof?.role !== 'admin') return ok({ error: 'Só o admin pode fazer repasses.' });

    const cfg = payoutConfig();
    if (!cfg.token) return ok({ error: 'Configure o segredo MP_PAYOUT_TOKEN (Access Token do Mercado Pago do Pá Pum) nas Edge Functions.' });
    if (cfg.production && !cfg.privateKey) return ok({ error: 'Em produção é preciso o segredo MP_PAYOUT_PRIVATE_KEY (chave Ed25519).' });
    const test = !cfg.production;

    const body = await req.json().catch(() => ({}));
    const action = body?.action ?? 'send';

    // ── Consulta os repasses em andamento (caso o aviso do Mercado Pago não chegue) ──
    if (action === 'refresh') {
      const { data: rows } = await db.from('courier_payouts').select('id, mp_payout_id, mp_transaction_id, test')
        .in('status', ['sending', 'processing']).not('mp_transaction_id', 'is', null).limit(100);
      let updated = 0;
      for (const r of rows ?? []) {
        try {
          const tx = await getTransaction(cfg, r.mp_payout_id, r.mp_transaction_id, r.test);
          const result = classify(tx.status, tx.status_detail);
          await db.rpc('payout_update', {
            p_payout: r.id, p_result: result, p_mp_status: tx.status ?? null, p_mp_detail: tx.status_detail ?? null,
            p_error: result === 'failed' ? friendly(tx.status, tx.status_detail) : null, p_mp_payout: null, p_mp_tx: null,
          });
          updated++;
        } catch { /* tenta de novo na próxima */ }
      }
      return ok({ refreshed: updated });
    }

    if (action !== 'send') return ok({ error: 'Ação inválida.' });

    const couriers = Array.isArray(body?.couriers) && body.couriers.length ? body.couriers.map(String) : null;
    const batch = 'ppb-' + crypto.randomUUID().replace(/-/g, '');
    const { data: prepared, error: prepErr } = await db.rpc('payout_prepare', { p_couriers: couriers, p_test: test, p_admin: user.id, p_batch: batch });
    if (prepErr) throw prepErr;
    const list = (prepared as Prepared[]) ?? [];
    if (!list.length) return ok({ sent: 0, total: 0, test, message: 'Nenhum entregador com saldo de pelo menos R$ 1,00 e chave Pix configurada.' });

    const payload = {
      external_reference: batch,
      description: 'Repasses Pa Pum',
      config: { notification_url: `${SUPABASE_URL}/functions/v1/payout-webhook` },
      transactions: list.map(p => ({
        type: 'pix',
        description: 'Repasse entregas Pa Pum',
        pix: pixFor(p.pix_key_type, p.pix_key),
        amount: { currency: 'BRL', value: Number(Number(p.amount).toFixed(2)) },
        external_reference: p.external_reference,
      })),
    };
    const raw = JSON.stringify(payload);
    const extra: Record<string, string> = { 'X-Idempotency-Key': crypto.randomUUID() };
    if (test) extra['X-enforce-signature'] = 'false';
    else { extra['X-enforce-signature'] = 'true'; extra['X-signature'] = await signBody(raw, cfg.privateKey); }

    const res = await fetch(`${MP_API}/v1/payouts`, { method: 'POST', headers: mpHeaders(cfg.token, test, extra), body: raw });
    const out = await res.json().catch(() => ({})) as { id?: string; message?: string; error?: string; transactions?: { id: string; external_reference?: string }[] };

    if (!res.ok) {
      const msg = `Mercado Pago recusou o envio (${res.status}${out?.error ? ` ${out.error}` : ''})${out?.message ? `: ${out.message}` : ''}`;
      for (const p of list) {
        await db.rpc('payout_update', { p_payout: p.payout_id, p_result: 'failed', p_mp_status: 'http_' + res.status, p_mp_detail: out?.error ?? null, p_error: msg, p_mp_payout: null, p_mp_tx: null });
      }
      return ok({ error: msg });
    }

    const byRef = new Map((out.transactions ?? []).map(t => [t.external_reference ?? '', t.id]));
    for (const p of list) {
      await db.rpc('payout_update', {
        p_payout: p.payout_id, p_result: 'processing', p_mp_status: 'created', p_mp_detail: null, p_error: null,
        p_mp_payout: out.id ?? null, p_mp_tx: byRef.get(p.external_reference) ?? null,
      });
    }
    const total = list.reduce((t, p) => t + Number(p.amount), 0);
    return ok({ sent: list.length, total: Number(total.toFixed(2)), test, payout_id: out.id ?? null });
  } catch (e) {
    console.error('courier-payout', e);
    return ok({ error: 'Não foi possível fazer o repasse agora. Tente de novo.' });
  }
});
