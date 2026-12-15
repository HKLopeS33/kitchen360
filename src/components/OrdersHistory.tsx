import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Calendar, FileDown, Loader2, Printer } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { cleanOrder, type Order } from '../helpers/useOrders';
import { openPrintWindow } from '../helpers/desktop';
import { methodLabel } from '../helpers/orderKind';
import { formatPrice } from './orderShared';

type Period = 'today' | 'yesterday' | 'date' | 'all';

/** Dia no fuso do aparelho, no formato do <input type="date">. */
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };
const br = (day: string) => day.split('-').reverse().join('/');

/** O banco devolve no máximo 1000 pedidos por busca: dia mais antigo que isso é buscado à parte. */
const PAGE = 1000;

/** Histórico por dia: hoje (padrão), ontem, uma data ou todos. */
export function useOrdersHistory(restaurantId: string, orders: Order[], historyOrders: Order[]) {
  const [period, setPeriod] = useState<Period>('today');
  const [date, setDate] = useState('');
  const [old, setOld] = useState<{ day: string; orders: Order[]; failed?: boolean } | null>(null);

  const today = daysAgo(0);
  const day = period === 'today' ? today : period === 'yesterday' ? daysAgo(1) : period === 'date' ? date || today : null;
  const oldest = orders.length >= PAGE ? orders[orders.length - 1].created_at : null;
  const needsOld = !!day && !!oldest && day <= ymd(new Date(oldest));

  useEffect(() => {
    if (!needsOld || !day) return;
    let alive = true;
    const from = new Date(`${day}T00:00:00`), to = new Date(from);
    to.setDate(to.getDate() + 1);
    void supabase.from('orders').select('*').eq('restaurant_id', restaurantId).in('status', ['delivered', 'cancelled'])
      .gte('created_at', from.toISOString()).lt('created_at', to.toISOString()).order('created_at', { ascending: false })
      .then(({ data, error }) => { if (alive) setOld({ day, orders: ((data ?? []) as Order[]).map(cleanOrder), failed: !!error }); });
    return () => { alive = false; };
  }, [needsOld, day, restaurantId]);

  const shown = useMemo(() => {
    if (!day) return historyOrders;
    const list = historyOrders.filter(o => ymd(new Date(o.created_at)) === day);
    if (!needsOld || old?.day !== day) return list;
    const ids = new Set(list.map(o => o.id));
    return [...list, ...old.orders.filter(o => !ids.has(o.id))];
  }, [historyOrders, day, needsOld, old]);

  return { period, setPeriod, date: date || today, setDate, today, day, shown, loading: needsOld && old?.day !== day, failed: needsOld && old?.day === day && !!old.failed };
}

export function OrdersHistoryFilter({ h, restaurantId }: { h: ReturnType<typeof useOrdersHistory>; restaurantId: string }) {
  const [busy, setBusy] = useState<'pdf' | 'print' | null>(null);
  async function savePdf() {
    if (!h.day) return;
    setBusy('pdf');
    try {
      const { downloadDayReport } = await import('../helpers/dayReport');
      if (await downloadDayReport(restaurantId, h.day)) toast.success('Relatório do dia gerado.');
      else toast.error('Nenhuma venda nesse dia.');
    } catch (e) { console.error('relatório do dia:', e); toast.error('Não foi possível gerar o relatório. Tente de novo.'); }
    setBusy(null);
  }
  async function printDay() {
    if (!h.day) return;
    const win = openPrintWindow(); // já no toque, senão o navegador bloqueia
    setBusy('print');
    try {
      const { printDaySlip } = await import('../helpers/dayReport');
      const r = await printDaySlip(restaurantId, h.day, win);
      if (!r.ok) toast.error(r.error ?? 'Não imprimiu.');
      else if (!win) toast.success('Extrato enviado para a impressora.');
    } catch (e) { console.error('extrato do dia:', e); win?.close(); toast.error('Não foi possível imprimir o extrato. Tente de novo.'); }
    setBusy(null);
  }
  const delivered = h.shown.filter(o => o.status === 'delivered');
  const cancelled = h.shown.length - delivered.length;
  const pays = new Map<string, { orders: number; total: number }>();
  for (const o of delivered) {
    const p = pays.get(methodLabel(o)) ?? { orders: 0, total: 0 };
    pays.set(methodLabel(o), { orders: p.orders + 1, total: p.total + Number(o.total) });
  }
  const pill = (on: boolean) => `h-11 px-4 rounded-full text-[14px] font-bold transition ${on ? 'bg-[#1a1a1a] text-white' : 'bg-[#f3f0ea] text-[#555] hover:bg-[#ebe6dc]'}`;
  const action = 'h-11 px-4 rounded-full border-2 border-[#d90b12] text-[#d90b12] text-[14px] font-bold inline-flex items-center gap-2 hover:bg-[#fff5f5] disabled:opacity-50';
  const options: [Period, string][] = [['today', 'Hoje'], ['yesterday', 'Ontem'], ['all', 'Todos']];
  return (
    <div className="mb-4">
      <div className="flex flex-wrap items-center gap-2">
        {options.map(([k, l]) => (
          <button key={k} type="button" aria-pressed={h.period === k} onClick={() => h.setPeriod(k)} className={pill(h.period === k)}>{l}</button>
        ))}
        <label className={`${pill(h.period === 'date')} inline-flex items-center gap-2 cursor-pointer focus-within:ring-2 focus-within:ring-[#d90b12]`}>
          <Calendar size={16} className="shrink-0" />
          <span className="sr-only">Escolher a data</span>
          <input type="date" max={h.today} value={h.day ?? h.date}
            onChange={e => { if (e.target.value) { h.setDate(e.target.value); h.setPeriod('date'); } }}
            className={`bg-transparent outline-none font-bold cursor-pointer ${h.period === 'date' ? '[color-scheme:dark]' : ''}`} />
        </label>
        {h.day && (
          <>
            <button type="button" onClick={() => void printDay()} disabled={!!busy} className={action}>
              {busy === 'print' ? <Loader2 size={16} className="animate-spin" /> : <Printer size={16} />} Imprimir extrato do dia
            </button>
            <button type="button" onClick={() => void savePdf()} disabled={!!busy} className={action}>
              {busy === 'pdf' ? <Loader2 size={16} className="animate-spin" /> : <FileDown size={16} />} Salvar em PDF
            </button>
          </>
        )}
      </div>
      <p className="mt-3 text-sm text-[#666]" aria-live="polite">
        {h.loading ? 'Buscando os pedidos desse dia…' : h.failed ? 'Não foi possível buscar os pedidos desse dia. Escolha a data de novo.' : (
          <>
            <b className="text-[#1a1a1a]">{h.day ? (h.day === h.today ? 'Hoje' : br(h.day)) : 'Todos os dias'}:</b>{' '}
            {delivered.length} {delivered.length === 1 ? 'entregue' : 'entregues'} ({formatPrice(delivered.reduce((s, o) => s + Number(o.total), 0))})
            {cancelled > 0 && ` · ${cancelled} ${cancelled === 1 ? 'cancelado' : 'cancelados'}`}
          </>
        )}
      </p>
      {!h.loading && !h.failed && pays.size > 0 && (
        <ul aria-label="Entregues por forma de pagamento" className="mt-2 flex flex-wrap gap-2">
          {[...pays].sort((a, b) => b[1].total - a[1].total).map(([label, p]) => (
            <li key={label} className="rounded-xl bg-[#f7f5f0] px-3 py-2 text-[13px] text-[#555] tabular-nums">
              {label} <b className="text-[#1a1a1a]">{formatPrice(p.total)}</b> · {p.orders} {p.orders === 1 ? 'pedido' : 'pedidos'}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
