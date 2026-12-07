import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Bike, Check, Copy, Loader2, Ban, RotateCcw, Wallet, X, Settings } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { translateError } from '../../lib/errorMessages';
import { money, useSignedUrl, vehicleLabel, type Courier } from '../../helpers/couriers';

type Balance = { courier_id: string; name: string; phone: string; pix_key: string; city: string; deliveries: number; to_pay: number; paid_total: number };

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
        Por corrida: cliente paga {money(total * share / 100)}, loja paga {money(total - total * share / 100)}, entregador recebe {money(courier)} e o Pá Pum fica com {money(total - courier)}.
      </p>
      <button onClick={() => void save()} disabled={busy} className="mt-3 h-10 px-4 rounded-xl bg-[#d90b12] text-white text-sm font-bold disabled:opacity-50">Salvar valores</button>
    </div>
  );
}

/** Admin → Entregadores: aprovar cadastros, bloquear e fazer os repasses por Pix. */
export function AdminCouriers() {
  const [list, setList] = useState<Courier[] | null>(null);
  const [balances, setBalances] = useState<Balance[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [docsOf, setDocsOf] = useState<string | null>(null);
  const [emails, setEmails] = useState<Record<string, string>>({});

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
  const onlineNow = list.filter(c => c.online && c.location_at && Date.now() - new Date(c.location_at).getTime() < 20 * 60 * 1000).length;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-3 gap-3">
        <div className="bg-white rounded-2xl shadow-sm p-4"><p className="text-xs text-[#888]">Para aprovar</p><p className="text-2xl font-black text-[#d90b12]">{pending.length}</p></div>
        <div className="bg-white rounded-2xl shadow-sm p-4"><p className="text-xs text-[#888]">Disponíveis agora</p><p className="text-2xl font-black text-[#2e9e4f]">{onlineNow}</p></div>
        <div className="bg-white rounded-2xl shadow-sm p-4"><p className="text-xs text-[#888]">A repassar</p><p className="text-2xl font-black text-[#1a1a1a]">{money(toPay.reduce((t, b) => t + Number(b.to_pay), 0))}</p></div>
      </div>

      <p className="text-xs text-[#777]">App do entregador: <b>drive.papumdelivery.com.br</b> (ou papumdelivery.com.br/entregador).</p>

      {pending.length > 0 && (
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

      <div className="bg-white rounded-2xl shadow-sm p-5">
        <h3 className="font-bold text-[#1a1a1a] flex items-center gap-2 mb-3"><Wallet size={16} className="text-[#e8590c]" /> Repasses por Pix</h3>
        {toPay.length === 0 ? <p className="text-sm text-[#888]">Nenhum valor a repassar.</p> : (
          <div className="divide-y divide-gray-100">
            {toPay.map(b => (
              <div key={b.courier_id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-sm text-[#1a1a1a]">{b.name} <span className="text-xs text-[#999] font-normal">· {b.city}</span></p>
                  <button onClick={() => { void navigator.clipboard.writeText(b.pix_key); toast.success('Chave Pix copiada'); }} className="text-xs text-[#555] flex items-center gap-1">Pix: <b>{b.pix_key}</b> <Copy size={11} /></button>
                </div>
                <div className="flex items-center gap-3">
                  <b className="text-[#2e9e4f]">{money(b.to_pay)}</b>
                  <button onClick={() => void pay(b)} disabled={busy === b.courier_id} className="h-9 px-3 rounded-lg bg-[#1a1a1a] text-white text-xs font-bold disabled:opacity-50">{busy === b.courier_id ? <Loader2 size={14} className="animate-spin" /> : 'Marcar pago'}</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <FeeSettings />

      <div className="bg-white rounded-2xl shadow-sm p-5">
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
      </div>
    </div>
  );
}
