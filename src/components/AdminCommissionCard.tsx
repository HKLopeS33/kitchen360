import { useEffect, useState } from 'react';
import { Percent, Pencil, Check, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';

type Row = {
  restaurant_id: string; restaurant_name: string;
  app_orders: number; app_gross: number; app_fee: number;
  cash_orders: number; cash_gross: number; cash_fee: number;
  counter_orders: number; counter_gross: number; counter_fee: number;
};
type OldRow = { restaurant_id: string; restaurant_name: string; orders_count: number; gross: number; commission: number };
const PARTS = [
  { key: 'app', label: 'App (Pix e cartão)' },
  { key: 'cash', label: 'Na entrega' },
  { key: 'counter', label: 'Balcão' },
] as const;
const num = (r: Row, k: string) => Number((r as unknown as Record<string, number>)[k] ?? 0);
const rowFee = (r: Row) => num(r, 'app_fee') + num(r, 'cash_fee') + num(r, 'counter_fee');

const brl = (v: number) => `R$ ${Number(v || 0).toFixed(2).replace('.', ',')}`;

/** Admin: percentual da comissão e quanto o app recebeu no mês por loja. */
export function AdminCommissionCard() {
  const [pct, setPct] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [input, setInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [oldSql, setOldSql] = useState(false);

  useEffect(() => {
    supabase.from('app_settings').select('value').eq('key', 'commission_percent').maybeSingle()
      .then(({ data }) => { const v = data?.value != null ? Number(data.value) : 2.5; setPct(v); setInput(String(v)); });
    const now = new Date();
    const from = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const to = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString();
    void supabase.rpc('admin_commissions_by_source', { p_from: from, p_to: to }).then(async ({ data, error }) => {
      if (!error) { setRows((data ?? []) as Row[]); return; }
      // SQL novo ainda não rodou: mostra só a comissão do app, como antes.
      setOldSql(true);
      const old = await supabase.rpc('admin_commission_summary', { p_from: from, p_to: to });
      setRows(((old.data ?? []) as OldRow[]).map(r => ({
        restaurant_id: r.restaurant_id, restaurant_name: r.restaurant_name,
        app_orders: r.orders_count, app_gross: r.gross, app_fee: r.commission,
        cash_orders: 0, cash_gross: 0, cash_fee: 0, counter_orders: 0, counter_gross: 0, counter_fee: 0,
      })));
    });
  }, []);

  async function save() {
    const v = Number(input.replace(',', '.'));
    if (!Number.isFinite(v) || v < 0 || v > 20) { toast.error('Use um valor entre 0 e 20%.'); return; }
    setSaving(true);
    const { error } = await supabase.from('app_settings')
      .upsert({ key: 'commission_percent', value: String(v), updated_at: new Date().toISOString() });
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    setPct(v); setEditing(false);
    toast.success('Comissão atualizada! Vale para os próximos pagamentos.');
  }

  const sumOf = (k: string) => (rows ?? []).reduce((s, r) => s + num(r, k), 0);
  const total = (rows ?? []).reduce((s, r) => s + rowFee(r), 0);
  const orders = sumOf('app_orders') + sumOf('cash_orders') + sumOf('counter_orders');
  const month = new Date().toLocaleDateString('pt-BR', { month: 'long' });

  return (
    <div className="bg-white rounded-2xl shadow-sm p-4 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs text-[#6b6b6b] font-medium flex items-center gap-1"><Percent size={12} /> Comissão por pedido pago pelo app</p>
          {editing ? (
            <div className="flex items-center gap-2 mt-1">
              <input value={input} onChange={e => setInput(e.target.value)} inputMode="decimal"
                className="border border-gray-200 rounded-lg px-2.5 py-1.5 text-sm font-bold w-20 outline-none focus:border-[#d90b12]" />
              <span className="text-sm text-[#6b6b6b]">%</span>
              <button onClick={save} disabled={saving} aria-label="Salvar"
                className="w-8 h-8 rounded-lg bg-[#d90b12] text-white flex items-center justify-center disabled:opacity-50"><Check size={14} /></button>
              <button onClick={() => { setEditing(false); setInput(String(pct ?? 2.5)); }} aria-label="Cancelar"
                className="w-8 h-8 rounded-lg bg-gray-100 text-[#6b6b6b] flex items-center justify-center"><X size={14} /></button>
            </div>
          ) : (
            <p className="text-xl font-black text-[#1a1a1a] mt-0.5">{pct == null ? '…' : `${String(pct).replace('.', ',')}%`}</p>
          )}
        </div>
        {!editing && (
          <button onClick={() => setEditing(true)}
            className="flex items-center gap-1.5 text-xs font-semibold text-[#c4080f] bg-[#fff8e1] hover:bg-[#ffefbf] px-3 py-2 rounded-xl shrink-0">
            <Pencil size={12} /> Editar
          </button>
        )}
      </div>

      <div className="rounded-xl bg-[#fffbef] border border-[#f0e6cf] p-3">
        <p className="text-xs text-[#5e5e5e]">Comissões em {month}</p>
        <p className="text-2xl font-black text-[#d90b12]">{rows == null ? '…' : brl(total)}</p>
        <p className="text-[11px] text-[#6b6b6b]">{orders} pedido{orders === 1 ? '' : 's'} com comissão · Pix e cartão caem direto na sua conta Mercado Pago; os pagos na entrega e os de balcão vêm com a mensalidade</p>
        {oldSql && <p className="mt-3 text-xs font-semibold text-[#b4432d]">Pagos na entrega e balcão ainda não aparecem aqui: rode no Supabase, nesta ordem, supabase-taxa-balcao-chatbot-fatura.sql, supabase-taxa-balcao-percentual.sql e supabase-comissoes-por-origem.sql.</p>}
        {rows && rows.length > 0 && !oldSql && (
          <div className="grid grid-cols-3 gap-2 mt-3">
            {PARTS.map(p => (
              <div key={p.key} className="bg-white rounded-lg px-2.5 py-2 border border-[#f0e6cf]">
                <p className="text-[11px] text-[#6b6b6b]">{p.label}</p>
                <p className="font-bold text-[#1a1a1a] tabular-nums">{brl(sumOf(`${p.key}_fee`))}</p>
                <p className="text-[11px] text-[#888] tabular-nums">{sumOf(`${p.key}_orders`)} pedidos · {brl(sumOf(`${p.key}_gross`))}</p>
              </div>
            ))}
          </div>
        )}
        {rows && rows.length > 0 && (
          <ul className="mt-3 space-y-1.5">
            {rows.map(r => (
              <li key={r.restaurant_id} className="flex items-start justify-between gap-3 text-xs">
                <span className="min-w-0 text-[#3d3d3d]">
                  <span className="block truncate font-semibold">{r.restaurant_name}</span>
                  <span className="block text-[#6b6b6b]">
                    {PARTS.filter(p => num(r, `${p.key}_orders`) > 0).map(p =>
                      `${p.label.split(' (')[0]}: ${num(r, `${p.key}_orders`)} pedidos · ${brl(num(r, `${p.key}_gross`))} → ${brl(num(r, `${p.key}_fee`))}`).join('  |  ')}
                  </span>
                </span>
                <span className="font-bold text-[#1a1a1a] shrink-0">{brl(rowFee(r))}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Admin: comissão dos pedidos pagos na entrega (dinheiro ou cartão), cobrada junto com a mensalidade. */
export function AdminCashCommission() {
  const [saved, setSaved] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void supabase.from('app_settings').select('value').eq('key', 'cash_commission_percent').maybeSingle()
      .then(({ data }) => { const v = String(data?.value ?? 5).replace('.', ','); setSaved(v); setInput(v); });
  }, []);
  async function save() {
    const v = Number(input.trim().replace(',', '.'));
    if (!input.trim() || !Number.isFinite(v) || v < 0 || v > 30) { toast.error('Use um valor entre 0 e 30%.'); return; }
    setBusy(true);
    const { error } = await supabase.from('app_settings').upsert({ key: 'cash_commission_percent', value: String(v), updated_at: new Date().toISOString() });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    const t = String(v).replace('.', ','); setSaved(t); setInput(t);
    toast.success('Comissão salva. Vale para os próximos pedidos entregues.');
  }
  return (
    <div className="bg-white rounded-2xl shadow-sm p-4">
      <label htmlFor="cash-pct" className="block font-bold text-sm text-[#1a1a1a]">Comissão dos pedidos pagos na entrega</label>
      <p className="text-[13px] text-[#666] mt-0.5 mb-3">Dinheiro ou cartão na maquininha. Sobre cada pedido entregue, sem a taxa de entrega. A loja paga junto com a mensalidade.</p>
      <div className="flex items-center gap-2">
        <input id="cash-pct" value={input} onChange={e => setInput(e.target.value)} inputMode="decimal" className="h-10 w-20 px-3 rounded-xl border border-gray-300 text-sm font-bold outline-none focus:border-[#d90b12]" />
        <span className="text-sm text-[#666]">%</span>
        <button onClick={() => void save()} disabled={busy || saved === null || input === saved} className="h-10 px-4 rounded-xl bg-[#d90b12] text-white text-sm font-bold disabled:bg-gray-200 disabled:text-gray-500">Salvar</button>
      </div>
    </div>
  );
}

/** Admin: porcentagem cobrada em cada pedido de balcão (entra na mensalidade) e pedidos grátis por mês. */
export function AdminCounterFee() {
  const [saved, setSaved] = useState<{ free: string; fee: string } | null>(null);
  const [free, setFree] = useState('');
  const [fee, setFee] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void supabase.from('app_settings').select('key, value').in('key', ['counter_free_orders', 'counter_fee_percent'])
      .then(({ data }) => {
        const m = Object.fromEntries(((data ?? []) as { key: string; value: string }[]).map(r => [r.key, r.value]));
        const v = { free: String(m.counter_free_orders ?? 0), fee: String(m.counter_fee_percent ?? 0).replace('.', ',') };
        setSaved(v); setFree(v.free); setFee(v.fee);
      });
  }, []);
  async function save() {
    const f = Number(free.trim());
    const v = Number(fee.trim().replace(',', '.'));
    if (!Number.isInteger(f) || f < 0 || f > 100000) { toast.error('Pedidos grátis: use um número inteiro.'); return; }
    if (!fee.trim() || !Number.isFinite(v) || v < 0 || v > 30) { toast.error('Taxa: use um valor entre 0 e 30%.'); return; }
    setBusy(true);
    const now = new Date().toISOString();
    const { error } = await supabase.from('app_settings').upsert([
      { key: 'counter_free_orders', value: String(f), updated_at: now },
      { key: 'counter_fee_percent', value: String(v), updated_at: now },
    ]);
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    const n = { free: String(f), fee: String(v).replace('.', ',') }; setSaved(n); setFree(n.free); setFee(n.fee);
    toast.success(v > 0 ? 'Taxa do balcão salva e aplicada nas faturas em aberto.' : 'Taxa do balcão desligada.');
  }
  const changed = !!saved && (free !== saved.free || fee !== saved.fee);
  return (
    <div className="bg-white rounded-2xl shadow-sm p-4">
      <p className="font-bold text-sm text-[#1a1a1a]">Taxa dos pedidos lançados no balcão</p>
      <p className="text-[13px] text-[#666] mt-0.5 mb-3">Porcentagem sobre o valor de cada pedido lançado no balcão (sem a taxa de entrega), cobrada junto com a mensalidade. Pedido cancelado não paga. Com pedidos grátis, só os que passarem disso no mês pagam. Ao salvar, as faturas ainda não pagas são recalculadas. 0% desliga.</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-[12px] text-[#666]">Grátis por mês
          <input value={free} onChange={e => setFree(e.target.value.replace(/\D/g, ''))} inputMode="numeric" className="block mt-1 h-10 w-24 px-3 rounded-xl border border-gray-300 text-sm font-bold text-[#1a1a1a] outline-none focus:border-[#d90b12]" />
        </label>
        <label className="text-[12px] text-[#666]">Taxa por pedido (%)
          <input value={fee} onChange={e => setFee(e.target.value)} inputMode="decimal" className="block mt-1 h-10 w-24 px-3 rounded-xl border border-gray-300 text-sm font-bold text-[#1a1a1a] outline-none focus:border-[#d90b12]" />
        </label>
        <button onClick={() => void save()} disabled={busy || !changed} className="h-10 px-4 rounded-xl bg-[#d90b12] text-white text-sm font-bold disabled:bg-gray-200 disabled:text-gray-500">Salvar</button>
      </div>
    </div>
  );
}
