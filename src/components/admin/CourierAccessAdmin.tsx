import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Search, Store } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { translateError } from '../../lib/errorMessages';
import { money } from '../../helpers/couriers';

type Access = 'off' | 'free' | 'paid';
type Row = { id: string; name: string; city: string | null; courier_access: Access };
const OPTIONS: [Access, string, string][] = [
  ['off', 'Desativado', 'bg-[#1a1a1a] text-white'],
  ['free', 'Grátis', 'bg-[#e6f6ea] text-[#1b7a3a]'],
  ['paid', 'Mensal', 'bg-[#d90b12] text-white'],
];

/** Admin → Entregadores: liga/desliga a função por loja e define o valor mensal. */
export function CourierAccessAdmin() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [missing, setMissing] = useState(false);
  const [fee, setFee] = useState('');       // texto do campo
  const [saved, setSaved] = useState(0);    // valor que está valendo
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null); // 'fee' | id da loja

  async function load() {
    const [stores, setting] = await Promise.all([
      supabase.from('restaurants').select('id, name, city, courier_access').order('name'),
      supabase.from('app_settings').select('value').eq('key', 'courier_monthly_fee').maybeSingle(),
    ]);
    if (stores.error) { setMissing(true); return; }
    setMissing(false);
    setRows((stores.data as Row[]) ?? []);
    const n = Number(setting.data?.value) || 0;
    setSaved(n);
    setFee(n > 0 ? n.toFixed(2).replace('.', ',') : '');
  }
  useEffect(() => { void load(); }, []);

  async function saveFee() {
    const n = Math.round(Number(fee.trim().replace(',', '.')) * 100) / 100;
    if (!(n > 0) || n > 10000) { toast.error('Digite um valor mensal válido. Ex.: 49,90'); return; }
    setBusy('fee');
    const { error } = await supabase.from('app_settings').upsert({ key: 'courier_monthly_fee', value: String(n), updated_at: new Date().toISOString() });
    setBusy(null);
    if (error) { toast.error(translateError(error)); return; }
    setSaved(n);
    toast.success('Valor mensal salvo. Vale para as próximas cobranças.');
  }

  async function change(r: Row, access: Access) {
    if (access === r.courier_access) return;
    if (access === 'paid' && !(saved > 0)) { toast.error('Salve o valor mensal antes de cobrar.'); return; }
    const msg = access === 'paid' ? `Cobrar ${money(saved)} por mês de ${r.name}? O valor entra na próxima mensalidade.`
      : access === 'off' ? `Desativar os entregadores de ${r.name}? A loja não poderá mais pedir entregador${r.courier_access === 'paid' ? ' e a cobrança mensal pendente será removida' : ''}.`
        : r.courier_access === 'paid' ? `Liberar grátis para ${r.name}? A cobrança mensal pendente será removida.` : '';
    if (msg && !confirm(msg)) return;
    setBusy(r.id);
    const { error } = await supabase.rpc('admin_set_courier_access', { p_restaurant: r.id, p_access: access });
    setBusy(null);
    if (error) { toast.error(translateError(error)); return; }
    setRows(list => list?.map(x => (x.id === r.id ? { ...x, courier_access: access } : x)) ?? null);
    toast.success('Alterado. A loja foi avisada.');
  }

  const term = q.trim().toLowerCase();
  const shown = (rows ?? []).filter(r => !term || `${r.name} ${r.city ?? ''}`.toLowerCase().includes(term));

  return (
    <div className="bg-white rounded-2xl shadow-sm p-5">
      <h3 className="font-bold text-[#1a1a1a] flex items-center gap-2 mb-1"><Store size={16} className="text-[#e8590c]" /> Lojas que podem chamar entregador</h3>
      {missing ? <p className="text-sm text-[#b4432d]">Rode o supabase-entregador-por-loja.sql no SQL Editor para usar esta opção.</p>
        : !rows ? <Loader2 size={18} className="animate-spin text-[#d90b12] mt-3" /> : (
          <>
            <p className="text-xs text-[#777] mb-3">Lojas novas começam desativadas e podem pedir a ativação pelo painel delas.</p>
            <div className="flex items-end gap-2 mb-4">
              <label className="text-xs font-semibold text-[#666] flex-1 max-w-[200px]">Valor mensal (R$)
                <input value={fee} onChange={e => setFee(e.target.value)} inputMode="decimal" placeholder="Ex.: 49,90"
                  className="mt-1 w-full h-10 px-3 rounded-xl border border-gray-200 text-sm text-[#1a1a1a]" />
              </label>
              <button onClick={() => void saveFee()} disabled={busy === 'fee'} className="h-10 px-4 rounded-xl bg-[#d90b12] text-white text-sm font-bold disabled:opacity-50">Salvar</button>
            </div>
            {rows.length > 8 && (
              <label className="flex items-center gap-2 h-10 px-3 mb-2 rounded-xl border border-gray-200">
                <Search size={15} className="text-[#777]" />
                <input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar loja ou cidade" aria-label="Buscar loja" className="flex-1 min-w-0 text-sm outline-none" />
              </label>
            )}
            <div className="divide-y divide-gray-100 max-h-[420px] overflow-y-auto">
              {shown.map(r => (
                <div key={r.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="min-w-0 flex-1 basis-[160px] font-semibold text-sm text-[#1a1a1a] truncate">{r.name}{r.city && <span className="text-xs text-[#777] font-normal"> · {r.city}</span>}</p>
                  <div className="flex gap-1 p-1 rounded-xl bg-gray-100" role="group" aria-label={`Entregadores de ${r.name}`}>
                    {OPTIONS.map(([k, label, on]) => (
                      <button key={k} onClick={() => void change(r, k)} disabled={busy === r.id} aria-pressed={r.courier_access === k}
                        className={`h-8 px-3 rounded-lg text-xs font-bold disabled:opacity-50 ${r.courier_access === k ? on : 'text-[#666]'}`}>{label}</button>
                    ))}
                  </div>
                </div>
              ))}
              {shown.length === 0 && <p className="py-3 text-sm text-[#777]">Nenhuma loja encontrada.</p>}
            </div>
          </>
        )}
    </div>
  );
}
