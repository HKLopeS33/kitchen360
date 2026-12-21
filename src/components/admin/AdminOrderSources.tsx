import { useEffect, useState } from 'react';
import { Smartphone, MessageCircle, Store, Loader2, PieChart } from 'lucide-react';
import { supabase } from '../../lib/supabase';

/* Admin: por loja, quantos pedidos vieram pelo app, pelo WhatsApp e quantos foram lançados no balcão. */

interface Row {
  restaurant_id: string; restaurant_name: string;
  app: number; whatsapp: number; counter: number; cancelled: number;
  app_total: number; whatsapp_total: number; counter_total: number;
}
type Period = 'mes' | 'anterior' | '30d';
const PERIODS: { key: Period; label: string }[] = [
  { key: 'mes', label: 'Este mês' }, { key: 'anterior', label: 'Mês passado' }, { key: '30d', label: '30 dias' },
];
const SRC = [
  { key: 'app', label: 'App', icon: Smartphone, color: '#d90b12' },
  { key: 'whatsapp', label: 'WhatsApp', icon: MessageCircle, color: '#1b9e4b' },
  { key: 'counter', label: 'Balcão', icon: Store, color: '#8a6d00' },
] as const;

const brl = (n: number) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (n: number, t: number) => (t ? Math.round(n / t * 100) : 0);

function range(p: Period): [string, string] {
  const now = new Date();
  if (p === '30d') return [new Date(now.getTime() - 30 * 864e5).toISOString(), new Date(now.getTime() + 60000).toISOString()];
  const m = now.getMonth() - (p === 'anterior' ? 1 : 0);
  return [new Date(now.getFullYear(), m, 1).toISOString(), new Date(now.getFullYear(), m + 1, 1).toISOString()];
}

export function AdminOrderSources() {
  const [period, setPeriod] = useState<Period>('mes');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    setRows(null); setErr('');
    const [from, to] = range(period);
    supabase.rpc('admin_orders_by_source', { p_from: from, p_to: to }).then(({ data, error }) => {
      if (error) { setErr('Rode o arquivo supabase-relatorio-origem-pedidos.sql no Supabase.'); setRows([]); return; }
      setRows(((data ?? []) as Row[]).map(r => ({ ...r, app: +r.app, whatsapp: +r.whatsapp, counter: +r.counter, cancelled: +r.cancelled })));
    });
  }, [period]);

  const sum = (k: keyof Row) => (rows ?? []).reduce((s, r) => s + Number(r[k]), 0);
  const tot = { app: sum('app'), whatsapp: sum('whatsapp'), counter: sum('counter') };
  const all = tot.app + tot.whatsapp + tot.counter;

  return (
    <section className="bg-white rounded-2xl shadow-sm p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 className="font-bold text-[#1a1a1a] flex items-center gap-2"><PieChart size={18} className="text-[#e8590c]" /> Origem dos pedidos</h2>
        <div className="flex gap-1 bg-[#f5f3ef] rounded-xl p-1">
          {PERIODS.map(p => (
            <button key={p.key} onClick={() => setPeriod(p.key)} aria-pressed={period === p.key}
              className={`text-xs font-semibold px-2.5 py-1.5 rounded-lg ${period === p.key ? 'bg-white text-[#d90b12] shadow-sm' : 'text-[#666]'}`}>{p.label}</button>
          ))}
        </div>
      </div>

      {rows == null ? <div className="flex justify-center py-6"><Loader2 className="animate-spin text-[#d90b12]" /></div>
        : err ? <p className="text-sm text-[#b4432d]">{err}</p>
        : (
          <>
            <div className="grid grid-cols-3 gap-2">
              {SRC.map(s => (
                <div key={s.key} className="bg-[#f7f5f0] rounded-xl px-3 py-2">
                  <p className="text-[11px] text-[#777] flex items-center gap-1"><s.icon size={13} style={{ color: s.color }} />{s.label}</p>
                  <p className="text-xl font-black tabular-nums text-[#1a1a1a]">{tot[s.key]}</p>
                  <p className="text-[11px] text-[#888] tabular-nums">{pct(tot[s.key], all)}% · {brl(sum(`${s.key}_total` as keyof Row))}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-sm text-[#1a1a1a]">Total: <b className="tabular-nums">{all} pedido{all === 1 ? '' : 's'}</b> · <b className="tabular-nums">{brl(sum('app_total') + sum('whatsapp_total') + sum('counter_total'))}</b></p>
            <Bar app={tot.app} whatsapp={tot.whatsapp} counter={tot.counter} className="mt-2 h-2.5" />

            {!rows.length ? <p className="text-sm text-[#888] mt-4">Nenhum pedido no período.</p> : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-[11px] text-[#888] text-left">
                      <th className="font-semibold py-1.5 pr-2">Loja</th>
                      {SRC.map(s => <th key={s.key} className="font-semibold py-1.5 px-2 text-right">{s.label}</th>)}
                      <th className="font-semibold py-1.5 pl-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {rows.map(r => {
                      const t = r.app + r.whatsapp + r.counter;
                      return (
                        <tr key={r.restaurant_id} className="align-top">
                          <td className="py-2 pr-2 min-w-[140px]">
                            <p className="font-semibold text-[#1a1a1a] truncate max-w-[220px]">{r.restaurant_name}</p>
                            <Bar app={r.app} whatsapp={r.whatsapp} counter={r.counter} className="mt-1 h-1.5 max-w-[220px]" />
                          </td>
                          {SRC.map(s => (
                            <td key={s.key} className="py-2 px-2 text-right tabular-nums whitespace-nowrap">
                              <span className="font-bold text-[#1a1a1a]">{r[s.key]}</span>
                              <span className="block text-[11px] text-[#999]">{pct(r[s.key], t)}% · {brl(r[`${s.key}_total`])}</span>
                            </td>
                          ))}
                          <td className="py-2 pl-2 text-right tabular-nums whitespace-nowrap">
                            <span className="font-bold text-[#1a1a1a]">{t}</span>
                            <span className="block text-[11px] text-[#666] font-semibold">{brl(Number(r.app_total) + Number(r.whatsapp_total) + Number(r.counter_total))}</span>
                            {r.cancelled > 0 && <span className="block text-[11px] text-[#b4432d]">{r.cancelled} cancelado{r.cancelled > 1 ? 's' : ''}</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-[11px] text-[#999] mt-3">Conta pedidos aceitos ou em andamento; cancelados aparecem à parte e pedidos aguardando pagamento ficam de fora.</p>
          </>
        )}
    </section>
  );
}

function Bar({ app, whatsapp, counter, className }: { app: number; whatsapp: number; counter: number; className: string }) {
  const t = app + whatsapp + counter;
  if (!t) return <div className={`rounded-full bg-[#f5f3ef] ${className}`} />;
  const v = { app, whatsapp, counter };
  return (
    <div className={`flex rounded-full overflow-hidden bg-[#f5f3ef] ${className}`} aria-hidden>
      {SRC.map(s => v[s.key] > 0 && <span key={s.key} style={{ width: `${v[s.key] / t * 100}%`, background: s.color }} />)}
    </div>
  );
}
