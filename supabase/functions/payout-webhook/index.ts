import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

/*
  Aviso do Mercado Pago sobre os repasses Pix (Payouts).
  O aviso não tem assinatura: por isso a situação é sempre conferida
  consultando a transação no Mercado Pago antes de marcar como paga.
  Usa os mesmos segredos da função courier-payout (MP_PAYOUT_TOKEN).
*/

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

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('ok');
  const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false } });
  try {
    const n = await req.json().catch(() => null) as { id?: string; external_reference?: string; payout?: { id?: string } } | null;
    const txId = n?.id ? String(n.id) : '';
    const payoutId = n?.payout?.id ? String(n.payout.id) : '';
    if (!txId || !payoutId) return new Response('ok');

    // Acha o repasse pela transação (ou pela referência que o Pá Pum criou).
    let { data: row } = await db.from('courier_payouts').select('id, test, status').eq('mp_transaction_id', txId).maybeSingle();
    if (!row && n?.external_reference) {
      ({ data: row } = await db.from('courier_payouts').select('id, test, status').eq('external_reference', String(n.external_reference)).maybeSingle());
    }
    if (!row || row.status === 'paid' || row.status === 'failed') return new Response('ok');

    const cfg = payoutConfig();
    if (!cfg.token) return new Response('ok');
    const tx = await getTransaction(cfg, payoutId, txId, row.test);
    const result = classify(tx.status, tx.status_detail);
    await db.rpc('payout_update', {
      p_payout: row.id, p_result: result, p_mp_status: tx.status ?? null, p_mp_detail: tx.status_detail ?? null,
      p_error: result === 'failed' ? friendly(tx.status, tx.status_detail) : null, p_mp_payout: payoutId, p_mp_tx: txId,
    });
  } catch (e) {
    console.error('payout-webhook', e);
  }
  return new Response('ok');
});
