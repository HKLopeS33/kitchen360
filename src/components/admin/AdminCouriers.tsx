import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Bike, Check, Copy, Loader2, Ban, RotateCcw, Wallet, X, Settings, Send, RefreshCw, AlertTriangle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { translateError } from '../../lib/errorMessages';
import { CourierAccessAdmin } from './CourierAccessAdmin';
import { BatchSettings } from './BatchSettings';
import { LogisticsLive } from './LogisticsLive';
import { LogisticsReport } from './LogisticsReport';
import { money, useSignedUrl, vehicleLabel, PIX_TYPES, type Courier } from '../../helpers/couriers';

type Balance = { courier_id: string; name: string; phone: string; pix_key: string; pix_key_type?: string | null; city: string; deliveries: number; to_pay: number; sending?: number; paid_total: number };
type Payout = { id: string; courier_id: string; name: string; amount: number; status: 'sending' | 'processing' | 'paid' | 'failed'; mp_status: string | null; mp_status_detail: string | null; error: string | null; test: boolean; created_at: string; updated_at: string };

const P_LABEL: Record<Payout['status'], [string, string]> = {
  sending: ['Enviando', 'bg-[#fff3cc] text-[#7a4d00]'],
  processing: ['Processando', 'bg-blue-50 text-blue-700'],
  paid: ['Pago', 'bg-green-50 text-green-700'],
  failed: ['Falhou', 'bg-red-50 text-red-600'],
};
const pixTypeLabel = (t?: string | null) => PIX_TYPES.find(x => x.value === t)?.label;

function Doc({ path, label }: { path: string | null; label: string }) {
  const url = useSignedUrl(path);
  const [open, setOpen] = useState(false);
  // Esc fecha a foto ampliada.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  if (!path) return <div className="aspect-[4/3] rounded-xl bg-gray-100 flex items-center justify-center text-xs text-[#aaa]">Sem {label}</div>;
  return (
    <>
      <button type="button" onClick={() => url && setOpen(true)} className="block w-full text-left">
        <div className="aspect-[4/3] rounded-xl bg-gray-100 overflow-hidden">{url && <img src={url} alt={label} className="w-full h-full object-cover" />}</div>
        <p className="text-[11px] text-center text-[#888] mt-1">{label} · toque para ampliar</p>
      </button>
      {open && url && (
        <div className="fixed inset-0 z-[70] bg-black/85 flex flex-col animate-fade-in" role="dialog" aria-modal="true" aria-label={label} onClick={() => setOpen(false)}>
          <div className="flex items-center justify-between px-4 py-3 text-white" onClick={e => e.stopPropagation()}>
            <span className="font-bold">{label}</span>
            <button onClick={() => setOpen(false)} className="h-10 px-4 rounded-full bg-white text-[#1a1a1a] text-sm font-bold flex items-center gap-1.5"><X size={16} /> Fechar</button>
          </div>
          <div className="flex-1 min-h-0 flex items-center justify-center p-4 pt-0">
            <img src={url} alt={label} className="max-w-full max-h-full object-contain rounded-xl" onClick={e => e.stopPropagation()} />
          </div>
        </div>
      )}
    </>
  );
}

/** Minutos em cada etapa até a corrida ser considerada atrasada. */
function AlertSettings() {
  const ALL = [['courier_alert_search_min', 'Sem ninguém aceitar (min)'], ['courier_alert_pickup_min', 'Até retirar na loja (min)'], ['courier_alert_route_min', 'Da loja ao cliente (min)'], ['sla_store_accept_min', 'Loja aceitar o pedido (min)'], ['sla_goal_pct', 'Meta no prazo (%)']] as const;
  const [v, setV] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    supabase.from('app_settings').select('key, value').in('key', ALL.map(k => k[0])).then(({ data }) =>
      setV(Object.fromEntries(((data as { key: string; value: string }[]) ?? []).map(r => [r.key, r.value]))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!v || !Object.keys(v).length) return null; // SQL da central ainda não rodado
  const KEYS = ALL.filter(([k]) => k in v);
  async function save() {
    if (KEYS.some(([k]) => !/^\d{1,3}$/.test(v![k] ?? ''))) { toast.error('Use números inteiros, de 0 a 999.'); return; }
    if (v!.sla_goal_pct && !(Number(v!.sla_goal_pct) >= 1 && Number(v!.sla_goal_pct) <= 100)) { toast.error('A meta precisa ser de 1 a 100%.'); return; }
    if (v!.sla_store_accept_min && Number(v!.sla_store_accept_min) < 1) { toast.error('O tempo para a loja aceitar precisa ser de pelo menos 1 minuto.'); return; }
    setBusy(true);
    const now = new Date().toISOString();
    const { error } = await supabase.from('app_settings').upsert(KEYS.map(([k]) => ({ key: k, value: v![k], updated_at: now })));
    setBusy(false);
    if (error) toast.error(translateError(error)); else toast.success('Prazos salvos.');
  }
  return (
    <div className="bg-white rounded-2xl shadow-sm p-5">
      <h3 className="font-bold text-[#1a1a1a] flex items-center gap-2"><AlertTriangle size={16} className="text-[#e8590c]" /> Prazos e avisos de atraso</h3>
      <p className="text-[13px] text-[#555] mt-1 mb-3">Depois desses minutos a corrida fica vermelha no painel e você recebe uma notificação. Nos três primeiros, 0 desliga o aviso. Os mesmos minutos valem como meta nos prazos (SLA).</p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {KEYS.map(([k, l]) => (
          <label key={k} className="text-xs font-semibold text-[#555]">{l}
            <input value={v[k] ?? ''} onChange={e => setV(p => ({ ...p, [k]: e.target.value.replace(/\D/g, '') }))} inputMode="numeric" className="mt-1 w-full h-10 px-3 rounded-xl border border-gray-300 text-sm text-[#1a1a1a]" />
          </label>
        ))}
      </div>
      <button onClick={() => void save()} disabled={busy} className="mt-3 h-10 px-4 rounded-xl bg-[#d90b12] text-white text-sm font-bold disabled:opacity-50">Salvar prazos</button>
    </div>
  );
}

function FeeSettings() {
  const KEYS = [
    ['courier_fee_total', 'Taxa da corrida (R$)'], ['courier_fee_courier', 'Entregador recebe (R$)'],
    ['courier_client_share', 'Cliente paga (%)'], ['courier_radius_km', 'Raio de busca (km)'],
  ] as const;
  const [v, setV] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    supabase.from('app_settings').select('key, value').in('key', KEYS.map(k => k[0])).then(({ data }) =>
      setV(Object.fromEntries(((data as { key: string; value: string }[]) ?? []).map(r => [r.key, r.value]))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function save() {
    const total = Number(v.courier_fee_total), courier = Number(v.courier_fee_courier);
    if (!(total > 0) || !(courier > 0) || courier > total) { toast.error('O entregador não pode receber mais que a taxa.'); return; }
    setBusy(true);
    const now = new Date().toISOString();
    const { error } = await supabase.from('app_settings').upsert(KEYS.map(([k]) => ({ key: k, value: String(v[k] ?? '').replace(',', '.'), updated_at: now })));
    setBusy(false);
    if (error) toast.error(translateError(error)); else toast.success('Valores salvos. Valem para os próximos pedidos.');
  }
  const total = Number(v.courier_fee_total) || 0, courier = Number(v.courier_fee_courier) || 0, share = Number(v.courier_client_share) || 0;
  return (
    <div className="bg-white rounded-2xl shadow-sm p-5">
      <h3 className="font-bold text-[#1a1a1a] flex items-center gap-2 mb-3"><Settings size={16} className="text-[#e8590c]" /> Valores da corrida</h3>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {KEYS.map(([k, l]) => (
          <label key={k} className="text-xs font-semibold text-[#666]">{l}
            <input value={v[k] ?? ''} onChange={e => setV(p => ({ ...p, [k]: e.target.value }))} inputMode="decimal"
              className="mt-1 w-full h-10 px-3 rounded-xl border border-gray-200 text-sm text-[#1a1a1a]" />
          </label>
        ))}
      </div>
      <p className="text-xs text-[#777] mt-3">
        Por corrida: cliente paga {money(total * share / 100)}, loja paga {money(total - total * share / 100)}, entregador recebe {money(courier)} e o PaPum fica com {money(total - courier)}.
      </p>
      <button onClick={() => void save()} disabled={busy} className="mt-3 h-10 px-4 rounded-xl bg-[#d90b12] text-white text-sm font-bold disabled:opacity-50">Salvar valores</button>
    </div>
  );
}

type Section = 'vivo' | 'equipe' | 'relatorio' | 'repasses' | 'ajustes';
const SECTIONS: [Section, string][] = [['vivo', 'Ao vivo'], ['equipe', 'Entregadores'], ['relatorio', 'Relatório'], ['repasses', 'Repasses'], ['ajustes', 'Ajustes']];

/** Admin → Entregadores: central ao vivo, cadastros, relatório, repasses por Pix e ajustes. */
export function AdminCouriers() {
  const [sec, setSec] = useState<Section>('vivo');
  const [list, setList] = useState<Courier[] | null>(null);
  const [balances, setBalances] = useState<Balance[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [docsOf, setDocsOf] = useState<string | null>(null);
  const [emails, setEmails] = useState<Record<string, string>>({});
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [sending, setSending] = useState<string | null>(null); // 'all' | courier_id | 'refresh'

  async function load() {
    const { data, error } = await supabase.from('couriers').select('*').order('created_at', { ascending: false });
    if (error) { setMissing(true); setList([]); return; }
    const rows = (data as Courier[]) ?? [];
    setList(rows);
    // E-mail da conta de login de cada entregador (para achar a conta certa no suporte).
    if (rows.length) {
      const { data: ps } = await supabase.from('profiles').select('id, email').in('id', rows.map(r => r.user_id));
      setEmails(Object.fromEntries(((ps as { id: string; email: string }[]) ?? []).map(p => [p.id, p.email])));
    }
    const { data: b } = await supabase.rpc('admin_courier_balances');
    setBalances((b as Balance[]) ?? []);
    const { data: po } = await supabase.rpc('admin_courier_payouts', { p_limit: 20 });
    setPayouts((po as Payout[]) ?? []);
  }

  // Repasse automático por Pix (Mercado Pago Payouts), feito pelo servidor.
  async function payPix(target: Balance | 'all') {
    const list = target === 'all' ? balances.filter(b => Number(b.to_pay) >= 1 && b.pix_key_type) : [target];
    const total = list.reduce((t, b) => t + Number(b.to_pay), 0);
    if (!list.length) { toast.error('Ninguém com saldo de pelo menos R$ 1,00 e tipo de chave Pix informado.'); return; }
    const who = target === 'all' ? `${list.length} ${list.length === 1 ? 'entregador' : 'entregadores'}` : `${target.name} (${pixTypeLabel(target.pix_key_type)}: ${target.pix_key})`;
    if (!confirm(`Enviar ${money(total)} por Pix para ${who}, saindo da conta Mercado Pago do PaPum?`)) return;
    setSending(target === 'all' ? 'all' : target.courier_id);
    const { data, error } = await supabase.functions.invoke('courier-payout', {
      body: { action: 'send', couriers: target === 'all' ? list.map(b => b.courier_id) : [target.courier_id] },
    });
    setSending(null);
    const r = data as { error?: string; sent?: number; total?: number; test?: boolean; message?: string } | null;
    if (error || r?.error) { toast.error(r?.error ?? 'Não foi possível enviar. Confira se a função courier-payout foi publicada.'); void load(); return; }
    if (!r?.sent) toast(r?.message ?? 'Nada para enviar.');
    else toast.success(`${r.sent} Pix enviado${r.sent > 1 ? 's' : ''} (${money(r.total ?? 0)})${r.test ? ' · MODO TESTE' : ''}. A confirmação chega em instantes.`);
    void load();
  }
  async function refreshPayouts() {
    setSending('refresh');
    const { data } = await supabase.functions.invoke('courier-payout', { body: { action: 'refresh' } });
    setSending(null);
    const r = data as { error?: string } | null;
    if (r?.error) toast.error(r.error);
    void load();
  }
  useEffect(() => { void load(); }, []);

  async function decide(c: Courier, approve: boolean) {
    let reason: string | null = null;
    if (!approve) { reason = prompt('Motivo da recusa (o entregador vai ver):', 'Foto da CNH ilegível'); if (reason === null) return; }
    setBusy(c.user_id);
    const { error } = await supabase.rpc('admin_decide_courier', { p_user: c.user_id, p_approve: approve, p_reason: reason });
    setBusy(null);
    if (error) { toast.error(translateError(error)); return; }
    toast.success(approve ? `${c.name} aprovado!` : 'Cadastro recusado.');
    void load();
  }
  async function block(c: Courier, b: boolean) {
    if (b && !confirm(`Bloquear ${c.name}? Ele deixa de receber corridas.`)) return;
    setBusy(c.user_id);
    const { error } = await supabase.rpc('admin_block_courier', { p_user: c.user_id, p_block: b });
    setBusy(null);
    if (error) toast.error(translateError(error)); else void load();
  }
  async function pay(b: Balance) {
    if (!confirm(`Confirma que pagou ${money(b.to_pay)} por Pix para ${b.name} (chave ${b.pix_key})?`)) return;
    setBusy(b.courier_id);
    const { error } = await supabase.rpc('admin_pay_courier', { p_courier: b.courier_id });
    setBusy(null);
    if (error) toast.error(translateError(error)); else { toast.success('Repasse registrado.'); void load(); }
  }

  if (!list) return <div className="space-y-3">{[1, 2].map(i => <div key={i} className="skeleton h-24 rounded-2xl" />)}</div>;
  if (missing) return <div className="bg-white rounded-2xl shadow-sm p-6 text-sm text-[#555]">Rode o arquivo <b>supabase-entregadores.sql</b> no Supabase para ativar os entregadores.</div>;

  const pending = list.filter(c => c.status === 'pending');
  const others = list.filter(c => c.status !== 'pending');
  const toPay = balances.filter(b => Number(b.to_pay) > 0);
  const sendingNow = balances.filter(b => Number(b.sending ?? 0) > 0);

  return (
    <div className="space-y-5">
      <nav aria-label="Operação" className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-[#ddd8cc]">
        {SECTIONS.map(([k, l]) => (
          <button key={k} onClick={() => setSec(k)} aria-current={sec === k ? 'page' : undefined}
            className={`shrink-0 h-11 px-3.5 text-sm font-bold border-b-[3px] ${sec === k ? 'border-[#d90b12] text-[#1a1a1a]' : 'border-transparent text-[#5f5b52] hover:text-[#1a1a1a]'}`}>
            {l}{k === 'equipe' && pending.length > 0 && <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-[#d90b12] text-white text-xs">{pending.length}</span>}
          </button>
        ))}
      </nav>

      {pending.length > 0 && sec !== 'equipe' && (
        <button onClick={() => setSec('equipe')} className="w-full rounded-xl bg-[#fff3cc] text-[#5c3b00] text-sm font-semibold p-3 text-left">
          {pending.length === 1 ? '1 cadastro de entregador para aprovar' : `${pending.length} cadastros de entregador para aprovar`}. <span className="underline">Ver agora</span>
        </button>
      )}

      {sec === 'vivo' && <LogisticsLive />}
      {sec === 'relatorio' && <LogisticsReport />}

      {sec === 'equipe' && <p className="text-[13px] text-[#555]">App do entregador: <b>drive.papumdelivery.com.br</b> (ou papumdelivery.com.br/entregador).</p>}

      {sec === 'equipe' && pending.length > 0 && (
        <div className="space-y-3">
          <h3 className="font-bold text-[#1a1a1a]">Cadastros para aprovar</h3>
          {pending.map(c => (
            <div key={c.user_id} className="bg-white rounded-2xl shadow-sm p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-bold text-[#1a1a1a]">{c.name}</p>
                  <p className="text-xs text-[#777]">CPF {c.cpf} · {c.phone} · {c.city}/{c.state}</p>
                  <p className="text-xs text-[#777]">{vehicleLabel(c.vehicle)}{c.plate ? ` · ${c.plate}` : ''} · Pix: {c.pix_key}</p>
                  {emails[c.user_id] && <p className="text-xs text-[#777]">Conta: <b>{emails[c.user_id]}</b></p>}
                  {(() => {
                    const dup = list.find(o => o.user_id !== c.user_id && o.cpf.replace(/\D/g, '') === c.cpf.replace(/\D/g, ''));
                    return dup ? <p className="text-xs font-semibold text-[#b4432d] mt-1">⚠ Mesmo CPF de {dup.name} ({dup.status === 'approved' ? 'aprovado' : dup.status}){emails[dup.user_id] ? `, conta ${emails[dup.user_id]}` : ''}. Pode ser conta duplicada: recuse esta e oriente a entrar com a conta original.</p> : null;
                  })()}
                </div>
                <div className="flex gap-2">
                  <button onClick={() => void decide(c, true)} disabled={busy === c.user_id} className="h-9 px-3 rounded-lg bg-[#2e9e4f] text-white text-sm font-bold flex items-center gap-1 disabled:opacity-50"><Check size={15} /> Aprovar</button>
                  <button onClick={() => void decide(c, false)} disabled={busy === c.user_id} className="h-9 px-3 rounded-lg border border-red-200 text-red-600 text-sm font-bold flex items-center gap-1 disabled:opacity-50"><X size={15} /> Recusar</button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 mt-3 max-w-md">
                <Doc path={c.cnh_photo} label="CNH" />
                <Doc path={c.selfie_photo} label="Selfie" />
              </div>
            </div>
          ))}
        </div>
      )}

      {sec === 'repasses' && <div className="bg-white rounded-2xl shadow-sm p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="font-bold text-[#1a1a1a] flex items-center gap-2"><Wallet size={16} className="text-[#e8590c]" /> Repasses por Pix</h3>
          {toPay.length > 0 && (
            <button onClick={() => void payPix('all')} disabled={!!sending} className="h-9 px-3 rounded-lg bg-[#d90b12] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50">
              {sending === 'all' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Pagar todos por Pix
            </button>
          )}
        </div>
        {toPay.length === 0 && sendingNow.length === 0 ? <p className="text-sm text-[#888]">Nenhum valor a repassar.</p> : (
          <div className="divide-y divide-gray-100">
            {[...toPay, ...sendingNow.filter(b => !toPay.includes(b))].map(b => (
              <div key={b.courier_id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-sm text-[#1a1a1a]">{b.name} <span className="text-xs text-[#999] font-normal">· {b.city}</span></p>
                  <button onClick={() => { void navigator.clipboard.writeText(b.pix_key); toast.success('Chave Pix copiada'); }} className="text-xs text-[#555] flex items-center gap-1">
                    Pix{pixTypeLabel(b.pix_key_type) ? ` (${pixTypeLabel(b.pix_key_type)})` : ''}: <b>{b.pix_key}</b> <Copy size={11} />
                  </button>
                  {!b.pix_key_type && <p className="text-[11px] font-semibold text-[#b4432d] flex items-center gap-1"><AlertTriangle size={11} /> Tipo da chave não informado: peça para o entregador escolher no Perfil (ou pague à mão).</p>}
                  {Number(b.sending ?? 0) > 0 && <p className="text-[11px] font-semibold text-blue-700">Enviando {money(b.sending)} por Pix…</p>}
                </div>
                {Number(b.to_pay) > 0 && (
                  <div className="flex items-center gap-2">
                    <b className="text-[#2e9e4f] mr-1">{money(b.to_pay)}</b>
                    {b.pix_key_type && Number(b.to_pay) >= 1 && (
                      <button onClick={() => void payPix(b)} disabled={!!sending} className="h-9 px-3 rounded-lg bg-[#d90b12] text-white text-xs font-bold flex items-center gap-1 disabled:opacity-50">
                        {sending === b.courier_id ? <Loader2 size={14} className="animate-spin" /> : <Send size={13} />} Pix
                      </button>
                    )}
                    <button onClick={() => void pay(b)} disabled={busy === b.courier_id || !!sending} title="Já paguei por fora (Pix manual)" className="h-9 px-3 rounded-lg border border-[#e6e1d6] text-[#1a1a1a] text-xs font-bold disabled:opacity-50">{busy === b.courier_id ? <Loader2 size={14} className="animate-spin" /> : 'Marcar pago'}</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        <p className="mt-3 text-[11px] text-[#999]"><b>Pix</b> envia automático da conta Mercado Pago do PaPum (precisa de saldo lá). <b>Marcar pago</b> é para quando você já pagou por fora.</p>

        {payouts.length > 0 && (
          <div className="mt-4 pt-4 border-t border-gray-100">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-bold uppercase tracking-wider text-[#999]">Últimos repasses automáticos</p>
              <button onClick={() => void refreshPayouts()} disabled={!!sending} className="text-xs font-bold text-[#555] flex items-center gap-1 disabled:opacity-50">
                <RefreshCw size={12} className={sending === 'refresh' ? 'animate-spin' : ''} /> Atualizar
              </button>
            </div>
            <div className="space-y-1.5">
              {payouts.map(p => (
                <div key={p.id} className="text-xs flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className={`px-1.5 py-0.5 rounded font-bold ${P_LABEL[p.status]?.[1] ?? 'bg-gray-100'}`}>{P_LABEL[p.status]?.[0] ?? p.status}</span>
                  <span className="font-semibold text-[#1a1a1a]">{p.name}</span>
                  <span className="text-[#555]">{money(p.amount)}</span>
                  <span className="text-[#aaa]">{new Date(p.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                  {p.test && <span className="px-1 rounded bg-gray-100 text-[#777] font-bold">TESTE</span>}
                  {p.status === 'failed' && p.error && <span className="w-full text-[#b4432d]">{p.error}</span>}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>}

      {sec === 'ajustes' && <><FeeSettings /><BatchSettings /><AlertSettings /><CourierAccessAdmin /></>}

      {sec === 'equipe' && <div className="bg-white rounded-2xl shadow-sm p-5">
        <h3 className="font-bold text-[#1a1a1a] flex items-center gap-2 mb-3"><Bike size={16} className="text-[#e8590c]" /> Entregadores ({others.length})</h3>
        {others.length === 0 ? <p className="text-sm text-[#888]">Nenhum entregador ainda.</p> : (
          <div className="divide-y divide-gray-100">
            {others.map(c => {
              const bal = balances.find(b => b.courier_id === c.user_id);
              const live = c.online && c.location_at && Date.now() - new Date(c.location_at).getTime() < 20 * 60 * 1000;
              return (
                <div key={c.user_id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-[#1a1a1a] flex items-center gap-1.5">
                      <span className={`w-2 h-2 rounded-full ${live ? 'bg-[#2e9e4f]' : 'bg-gray-300'}`} /> {c.name}
                      <span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${c.status === 'approved' ? 'bg-green-50 text-green-700' : c.status === 'blocked' ? 'bg-gray-100 text-gray-600' : 'bg-red-50 text-red-600'}`}>
                        {c.status === 'approved' ? 'Aprovado' : c.status === 'blocked' ? 'Bloqueado' : 'Recusado'}
                      </span>
                    </p>
                    <p className="text-xs text-[#777]">{c.city}/{c.state} · {vehicleLabel(c.vehicle)}{c.plate ? ` ${c.plate}` : ''} · {c.phone} · {bal?.deliveries ?? 0} corridas</p>
                    {emails[c.user_id] && <p className="text-xs text-[#999]">Conta: {emails[c.user_id]}</p>}
                  </div>
                  <button onClick={() => setDocsOf(docsOf === c.user_id ? null : c.user_id)} className="text-xs font-bold text-[#555] underline">{docsOf === c.user_id ? 'Ocultar documentos' : 'Documentos'}</button>
                  {docsOf === c.user_id && (
                    <div className="w-full grid grid-cols-2 gap-3 max-w-md">
                      <Doc path={c.cnh_photo} label="CNH" />
                      <Doc path={c.selfie_photo} label="Selfie" />
                    </div>
                  )}
                  {c.status === 'approved' && <button onClick={() => void block(c, true)} className="text-xs font-bold text-red-500 flex items-center gap-1"><Ban size={13} /> Bloquear</button>}
                  {c.status === 'blocked' && <button onClick={() => void block(c, false)} className="text-xs font-bold text-[#2e9e4f] flex items-center gap-1"><RotateCcw size={13} /> Desbloquear</button>}
                  {c.status === 'rejected' && <button onClick={() => void decide(c, true)} className="text-xs font-bold text-[#2e9e4f] flex items-center gap-1"><Check size={13} /> Aprovar mesmo assim</button>}
                </div>
              );
            })}
          </div>
        )}
      </div>}
    </div>
  );
}
