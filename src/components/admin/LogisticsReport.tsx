import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { translateError } from '../../lib/errorMessages';
import { money, useSignedUrl } from '../../helpers/couriers';
import { mins, Timeline } from './LogisticsLive';

type Report = {
  total: { requested: number; delivered: number; cancelled: number; no_courier: number; accept: number | null; pickup: number | null; route: number | null; all: number | null; paid: number };
  hours: Record<string, number>;
  couriers: { id: string; name: string; city: string; delivered: number; pickup: number | null; route: number | null; earned: number; released: number; online_min: number }[];
  stores: { name: string; requested: number; delivered: number; cancelled: number; accept: number | null; pickup: number | null }[];
  runs: { id: string; status: string; requested_at: string; minutes: number | null; fee: number; pickup_photo: string | null; dropoff_photo: string | null; order_number: number; address: string | null; store: string; courier: string | null }[];
};
const day = (back = 0) => new Date(Date.now() - back * 864e5).toLocaleDateString('sv-SE', { timeZone: 'America/Recife' });
const m = (v: number | null) => v == null ? '–' : mins(v);
const ST: Record<string, string> = { searching: 'Procurando', accepted: 'Indo à loja', picked_up: 'A caminho', delivered: 'Entregue', cancelled: 'Cancelada' };

function Photo({ path, label }: { path: string | null; label: string }) {
  const url = useSignedUrl(path);
  if (!path) return <p className="text-[13px] text-[#666]">{label}: sem foto</p>;
  return <a href={url ?? undefined} target="_blank" rel="noopener noreferrer" className="block"><span className="text-[13px] text-[#555]">{label}</span>
    {url ? <img src={url} alt={label} className="mt-1 h-32 w-full object-cover rounded-xl" /> : <span className="mt-1 block skeleton h-32 rounded-xl" />}</a>;
}

/** Tabela que rola de lado no celular. */
function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto"><table className="w-full text-sm">
      <thead><tr>{head.map((h, i) => <th key={h} scope="col" className={`py-2 px-2 text-[13px] font-semibold text-[#555] whitespace-nowrap ${i ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
      <tbody className="divide-y divide-gray-100">{children}</tbody>
    </table></div>
  );
}
const td = 'py-2.5 px-2 text-right tabular-nums whitespace-nowrap';

/** Admin › Entregadores › Relatório: desempenho por entregador e por loja, horários de pico e histórico. */
export function LogisticsReport() {
  const [from, setFrom] = useState(day(6));
  const [to, setTo] = useState(day());
  const [r, setR] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    if (!from || !to) return;
    let alive = true;
    setErr(null);
    supabase.rpc('admin_logistics_report', { p_from: from, p_to: to }).then(({ data, error }) => {
      if (!alive) return;
      if (error) { setR(null); setErr(/admin_logistics_report|schema cache/i.test(error.message) ? 'Rode o arquivo supabase-logistica-entregas.sql no SQL Editor do Supabase para ver o relatório.' : translateError(error)); }
      else setR(data as Report);
    });
    return () => { alive = false; };
  }, [from, to]);
  const card = 'bg-white rounded-2xl shadow-sm p-5';
  const peak = r ? Math.max(1, ...Object.values(r.hours)) : 1;
  const hs = r ? Object.keys(r.hours).map(Number) : [];
  const h0 = Math.min(10, ...hs), h1 = Math.max(22, ...hs);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-2">
        {([['Hoje', 0], ['7 dias', 6], ['30 dias', 29]] as const).map(([l, n]) => {
          const on = to === day() && from === day(n);
          return <button key={l} onClick={() => { setFrom(day(n)); setTo(day()); }} aria-pressed={on} className={`h-10 px-4 rounded-full text-sm font-bold ${on ? 'bg-[#1a1a1a] text-white' : 'bg-white text-[#444]'}`}>{l}</button>;
        })}
        {([['De', from, setFrom], ['Até', to, setTo]] as const).map(([l, v, set]) => (
          <label key={l} className="text-xs font-semibold text-[#555]">{l}<input type="date" value={v} max={day()} onChange={e => set(e.target.value)} className="block h-10 px-3 rounded-xl border border-gray-300 bg-white text-sm text-[#1a1a1a]" /></label>
        ))}
      </div>
      {err && <p className={`${card} text-sm text-[#444]`}>{err}</p>}
      {!r && !err && <div className="skeleton h-64 rounded-2xl" />}
      {r && r.total.requested === 0 && r.couriers.length === 0 && <p className={`${card} text-sm text-[#555]`}>Nenhuma corrida neste período.</p>}
      {r && (r.total.requested > 0 || r.couriers.length > 0) && (
        <>
          <div className={card}>
            <p className="text-[#1a1a1a]"><b className="text-2xl font-black">{r.total.delivered}</b> de {r.total.requested} {r.total.requested === 1 ? 'corrida entregue' : 'corridas entregues'} · {money(r.total.paid)} para os entregadores</p>
            <p className="text-sm text-[#555] mt-1">{r.total.cancelled} {r.total.cancelled === 1 ? 'cancelada' : 'canceladas'}, {r.total.no_courier} sem ninguém aceitar.</p>
            {r.total.all != null && (
              <dl className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-4">
                {([['Até alguém aceitar', r.total.accept], ['Até retirar na loja', r.total.pickup], ['Da loja ao cliente', r.total.route], ['Tempo total', r.total.all]] as const).map(([l, v]) => (
                  <div key={l}><dt className="text-[13px] text-[#555]">{l}</dt><dd className="text-lg font-bold text-[#1a1a1a]">{m(v)}</dd></div>
                ))}
              </dl>
            )}
          </div>

          <div className={card}>
            <h3 className="font-bold text-[#1a1a1a]">Horários com mais chamados</h3>
            <div className="mt-4 flex items-end gap-1 h-36" role="img" aria-label={`Chamados por hora: ${hs.sort((a, b) => a - b).map(h => `${h}h: ${r.hours[h]}`).join(', ')}`}>
              {Array.from({ length: h1 - h0 + 1 }, (_, i) => h0 + i).map(h => {
                const n = r.hours[h] ?? 0;
                return (
                  <div key={h} className="flex-1 min-w-0 h-full flex flex-col justify-end items-center text-xs text-[#555]" title={`${h}h: ${n}`}>
                    <span className="tabular-nums text-[#1a1a1a]">{n || ''}</span>
                    <span className="w-full max-w-9 rounded-t bg-[#d90b12]" style={{ height: `${(n / peak) * 72}%`, minHeight: n ? 3 : 0 }} />
                    <span className="mt-1 border-t border-gray-200 w-full text-center">{h}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className={card}>
            <h3 className="font-bold text-[#1a1a1a]">Por entregador</h3>
            <Table head={['Entregador', 'Entregas', 'Online', 'Até retirar', 'Até o cliente', 'Saiu da corrida', 'Ganhou']}>
              {r.couriers.map(c => <tr key={c.id}><td className="py-2.5 px-2 font-semibold text-[#1a1a1a]">{c.name}</td><td className={td}>{c.delivered}</td><td className={td}>{mins(c.online_min)}</td><td className={td}>{m(c.pickup)}</td><td className={td}>{m(c.route)}</td><td className={td}>{c.released}</td><td className={td}>{money(c.earned)}</td></tr>)}
            </Table>
            <p className="text-[13px] text-[#555] mt-2">O tempo online começa a contar no dia em que a central foi ativada. "Saiu da corrida" soma as vezes em que o admin trocou ou tirou a corrida.</p>
          </div>

          {r.stores.length > 0 && <div className={card}>
            <h3 className="font-bold text-[#1a1a1a]">Por loja</h3>
            <Table head={['Loja', 'Chamados', 'Entregues', 'Cancelados', 'Até aceitar', 'Até retirar']}>
              {r.stores.map((s, i) => <tr key={i}><td className="py-2.5 px-2 font-semibold text-[#1a1a1a]">{s.name}</td><td className={td}>{s.requested}</td><td className={td}>{s.delivered}</td><td className={td}>{s.cancelled}</td><td className={td}>{m(s.accept)}</td><td className={td}>{m(s.pickup)}</td></tr>)}
            </Table>
          </div>}

          {r.runs.length > 0 && <div className={card}>
            <h3 className="font-bold text-[#1a1a1a] mb-1">Corridas{r.runs.length === 200 ? ' (últimas 200)' : ''}</h3>
            <ul className="divide-y divide-gray-100">
              {r.runs.map(x => (
                <li key={x.id}>
                  <button onClick={() => setOpen(open === x.id ? null : x.id)} aria-expanded={open === x.id} className="w-full py-3 text-left flex items-start justify-between gap-3">
                    <span className="min-w-0"><span className="block text-sm text-[#1a1a1a]"><b>#{x.order_number}</b> {x.store}</span><span className="block text-[13px] text-[#555]">{new Date(x.requested_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · {x.courier ?? 'sem entregador'}</span></span>
                    <span className="text-right shrink-0"><span className={`block text-[13px] font-bold ${x.status === 'delivered' ? 'text-[#1b7a3a]' : x.status === 'cancelled' ? 'text-[#b4080e]' : 'text-[#1a5cb0]'}`}>{ST[x.status] ?? x.status}</span><span className="block text-[13px] text-[#555]">{x.minutes != null ? mins(x.minutes) : ''}</span></span>
                  </button>
                  {open === x.id && <div className="pb-4 space-y-3"><p className="text-sm text-[#555]">{x.address}</p><Timeline id={x.id} />
                    {(x.pickup_photo || x.dropoff_photo) && <div className="grid grid-cols-2 gap-3 max-w-md"><Photo path={x.pickup_photo} label="Foto da retirada" /><Photo path={x.dropoff_photo} label="Foto da entrega" /></div>}</div>}
                </li>
              ))}
            </ul>
          </div>}
        </>
      )}
    </div>
  );
}
