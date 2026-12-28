import { useCallback, useEffect, useMemo, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { cleanWhatsapp } from '../../helpers/social';
import { useSignedUrl } from '../../helpers/couriers';
import { mins, Timeline } from './LogisticsLive';

export type StoreLive = {
  id: string; name: string; phone: string | null; city: string; lat: number | null; lng: number | null; open: boolean; switched_on: boolean;
  open_time: string | null; close_time: string | null; courier_access: string; promise: number | null;
  pending: number; pending_since: string | null; preparing: number; on_route: number; late: number; stale: number; oldest_min: number; searching: number;
};
export type Targets = { accept: number; search: number; pickup: number; route: number; goal: number };
export type StoresLive = { now: string; targets: Targets; stores: StoreLive[] };
type Stage = { n: number; ok: number; avg: number | null };
export type Sla = {
  targets: Targets; stages: Partial<Record<'accept' | 'search' | 'pickup' | 'route' | 'total', Stage>>; prev_total: number | null; cancelled: number;
  stores: { id: string; name: string; n: number; ok: number; avg: number | null; accept_n: number; accept_ok: number }[];
  couriers: { id: string; name: string; pickup_n: number; pickup_ok: number; route_n: number; route_ok: number }[];
};
type Recent = {
  id: string; order_number: number; status: 'delivered' | 'cancelled'; store: string; courier: string | null; fleet: 'papum' | 'loja' | null;
  finished_at: string; promise: number; address: string | null; cancel_reason: string | null; minutes: number | null;
  delivery_id: string | null; pickup_photo: string | null; dropoff_photo: string | null;
};

const pct = (ok: number, n: number) => n ? Math.round(ok / n * 100) : null;
const pctTxt = (ok: number, n: number) => n ? `${pct(ok, n)}%` : '–';
const tone = (p: number | null, goal: number) => p == null ? '#777' : p >= goal ? '#1b7a3a' : p >= goal - 15 ? '#9a5b00' : '#b4080e';
const day = (back = 0) => new Date(Date.now() - back * 864e5).toLocaleDateString('sv-SE', { timeZone: 'America/Recife' });
const card = 'bg-white rounded-2xl shadow-sm p-5';

/** Minutos que o pedido mais antigo está sem a loja aceitar. */
export const pendingMin = (s: StoreLive, now: number) => s.pending_since ? (now - new Date(s.pending_since).getTime()) / 60000 : 0;
/** Avisa na metade do prazo: no fim dele o pedido é cancelado sozinho. */
export const slowToAccept = (s: StoreLive, t: Targets, now: number) => s.pending > 0 && pendingMin(s, now) >= t.accept / 2;

function storeState(s: StoreLive, t: Targets, now: number): { label: string; cls: string; rank: number } {
  if (slowToAccept(s, t, now)) return { label: `Sem aceitar há ${mins(pendingMin(s, now))}`, cls: 'bg-[#fdecec] text-[#a3070c]', rank: 0 };
  if (s.late > 0) return { label: `${s.late} ${s.late === 1 ? 'atrasado' : 'atrasados'}`, cls: 'bg-[#fdecec] text-[#a3070c]', rank: 1 };
  if (s.open) return { label: 'Aberta', cls: 'bg-[#e6f4ea] text-[#17652f]', rank: 2 };
  return { label: 'Fechada', cls: 'bg-[#efede7] text-[#555]', rank: 3 };
}

export function StoreList({ stores, targets, now, selected, onSelect }: { stores: StoreLive[]; targets: Targets; now: number; selected: string | null; onSelect: (id: string | null) => void }) {
  const [only, setOnly] = useState<'open' | 'closed' | null>('open');
  const busy = (s: StoreLive) => s.pending + s.preparing + s.on_route > 0;
  const list = stores.filter(s => only === 'open' ? s.open || busy(s) : only === 'closed' ? !s.open : true)
    .sort((a, b) => storeState(a, targets, now).rank - storeState(b, targets, now).rank || (b.pending + b.preparing + b.on_route) - (a.pending + a.preparing + a.on_route) || a.name.localeCompare(b.name));
  const nOpen = stores.filter(s => s.open).length;
  const noPlace = stores.filter(s => s.open && (s.lat == null || s.lng == null)).length;
  return (
    <>
      <div className="flex gap-2 p-3 border-b border-gray-100" role="group" aria-label="Filtrar lojas">
        {([['open', `Abertas (${nOpen})`], ['closed', `Fechadas (${stores.length - nOpen})`]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setOnly(only === k ? null : k)} aria-pressed={only === k} className={`h-9 px-3 rounded-full text-[13px] font-bold ${only === k ? 'bg-[#1a1a1a] text-white' : 'bg-[#f4f3ef] text-[#444]'}`}>{l}</button>
        ))}
      </div>
      <ul className="divide-y divide-gray-100 max-h-[420px] overflow-y-auto">
        {list.length === 0 && <li className="p-5 text-sm text-[#666] text-center">{only === 'open' ? 'Nenhuma loja aberta agora.' : 'Nenhuma loja nesta situação.'}</li>}
        {list.map(s => {
          const st = storeState(s, targets, now); const n = cleanWhatsapp(s.phone);
          const work = [s.pending && `${s.pending} para aceitar`, s.preparing && `${s.preparing} em preparo`, s.on_route && `${s.on_route} na rua`].filter(Boolean).join(', ');
          const txt = slowToAccept(s, targets, now) ? `Olá! Aqui é do PaPum. Tem pedido esperando a ${s.name} aceitar há ${mins(pendingMin(s, now))}. Consegue abrir o painel agora?` : s.late > 0 ? `Olá! Aqui é do PaPum. Tem pedido da ${s.name} passando do tempo prometido ao cliente. Como está o andamento?` : '';
          return (
            <li key={s.id} className={`flex items-center gap-2 pr-3 ${selected === s.id ? 'bg-[#f4f3ef]' : ''}`}>
              <button onClick={() => onSelect(selected === s.id ? null : s.id)} className="flex-1 min-w-0 pl-4 py-3 text-left">
                <span className="flex items-center gap-2"><b className="text-sm text-[#1a1a1a] truncate">{s.name}</b><span className={`shrink-0 text-xs font-bold px-2 py-0.5 rounded-full ${st.cls}`}>{st.label}</span></span>
                <span className="block text-[13px] text-[#555] mt-0.5">{work || 'Sem pedidos agora'}{s.searching > 0 && `, ${s.searching} sem entregador`}</span>
                <span className="block text-[13px] text-[#555]">{s.open_time && s.close_time ? `${s.open_time} às ${s.close_time}` : 'Sem horário cadastrado'}{!s.switched_on ? ' · desligada pela loja' : ''}{s.stale > 0 && ` · ${s.stale} sem finalizar`}</span>
              </button>
              {n && <a href={`https://wa.me/${n}${txt ? `?text=${encodeURIComponent(txt)}` : ''}`} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp da loja ${s.name}`} className="w-10 h-10 rounded-xl border border-[#e6e1d6] text-[#1b7a3a] flex items-center justify-center shrink-0"><MessageCircle size={17} /></a>}
            </li>
          );
        })}
      </ul>
      {noPlace > 0 && <p className="text-[13px] text-[#555] px-4 py-3 border-t border-gray-100">{noPlace === 1 ? '1 loja aberta não aparece' : `${noPlace} lojas abertas não aparecem`} no mapa: falta marcar a localização.</p>}
    </>
  );
}

/** SLA de hoje, compartilhado entre os números do topo e o quadro de etapas. */
export function useSla(on: boolean, back = 0) {
  const [sla, setSla] = useState<{ back: number; data: Sla } | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_sla', { p_from: day(back), p_to: day() });
    setFailed(!!error);
    if (!error) setSla({ back, data: data as Sla });
  }, [back]);
  useEffect(() => {
    if (!on) return;
    void load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 60000);
    return () => clearInterval(t);
  }, [on, load]);
  return { sla: sla?.back === back ? sla.data : null, failed };
}

const STAGES = [['accept', 'Loja aceita o pedido'], ['search', 'Entregador aceita a corrida'], ['pickup', 'Retirada na loja'], ['route', 'Chegada ao cliente']] as const;

export function SlaPanel() {
  const [back, setBack] = useState(0);
  const [by, setBy] = useState<'store' | 'courier'>('store');
  const { sla, failed } = useSla(true, back);
  const chip = (on: boolean) => `h-9 px-3 rounded-full text-[13px] font-bold ${on ? 'bg-[#1a1a1a] text-white' : 'bg-[#f4f3ef] text-[#444]'}`;
  const goal = sla?.targets.goal ?? 90;
  const Cell = ({ ok, n }: { ok: number; n: number }) => <td className="py-2.5 pl-2 text-right tabular-nums font-bold" style={{ color: tone(pct(ok, n), goal) }}>{pctTxt(ok, n)}</td>;
  return (
    <section aria-label="Prazos" className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold text-lg text-[#1a1a1a]">Prazos (SLA)</h3>
        <div className="flex gap-1.5">{([[0, 'Hoje'], [6, '7 dias'], [29, '30 dias']] as const).map(([b, l]) => <button key={b} onClick={() => setBack(b)} aria-pressed={back === b} className={chip(back === b)}>{l}</button>)}</div>
      </div>
      {!sla ? (failed ? <p className="mt-4 text-sm text-[#555]">Não foi possível carregar os prazos. Nova tentativa em 1 minuto.</p> : <div className="skeleton h-56 rounded-xl mt-4" />) : <>
        <ul className="mt-4 space-y-3.5">
          {STAGES.map(([k, l]) => {
            const s = sla.stages[k]; const p = s ? pct(s.ok, s.n) : null;
            return (
              <li key={k}>
                <div className="flex items-baseline justify-between gap-3 text-sm"><span className="text-[#1a1a1a]">{l} <span className="text-[13px] text-[#555]">em até {sla.targets[k]} min</span></span><b className="tabular-nums" style={{ color: tone(p, goal) }}>{p == null ? 'Sem dados' : `${p}%`}</b></div>
                <div className="h-2 rounded-full bg-[#efede7] mt-1.5 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${p ?? 0}%`, background: tone(p, goal) }} /></div>
                {s && <p className="text-[13px] text-[#555] mt-1">{s.ok} de {s.n} no prazo{s.avg != null && `, média de ${mins(s.avg)}`}</p>}
              </li>
            );
          })}
        </ul>
        <div className="flex gap-1.5 mt-5" role="group" aria-label="Detalhar por">
          <button onClick={() => setBy('store')} aria-pressed={by === 'store'} className={chip(by === 'store')}>Por loja</button>
          <button onClick={() => setBy('courier')} aria-pressed={by === 'courier'} className={chip(by === 'courier')}>Por entregador</button>
        </div>
        <div className="mt-2 max-h-64 overflow-y-auto">
          {(by === 'store' ? sla.stores : sla.couriers).length === 0 ? <p className="text-sm text-[#666] py-3">Nada medido neste período.</p> : (
            <table className="w-full text-sm">
              <thead><tr className="text-[13px] text-[#555]"><th scope="col" className="text-left font-semibold py-1.5">{by === 'store' ? 'Loja' : 'Entregador'}</th>
                {(by === 'store' ? ['Aceite', 'Entrega', 'Média'] : ['Retirada', 'Ao cliente', 'Corridas']).map(h => <th key={h} scope="col" className="text-right font-semibold py-1.5 pl-2">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-gray-100">
                {by === 'store' ? sla.stores.map(s => <tr key={s.id}><td className="py-2.5 text-[#1a1a1a] break-words">{s.name}</td><Cell ok={s.accept_ok} n={s.accept_n} /><Cell ok={s.ok} n={s.n} /><td className="py-2.5 pl-2 text-right tabular-nums whitespace-nowrap">{s.avg == null ? '–' : mins(s.avg)}</td></tr>)
                  : sla.couriers.map(c => <tr key={c.id}><td className="py-2.5 text-[#1a1a1a] break-words">{c.name}</td><Cell ok={c.pickup_ok} n={c.pickup_n} /><Cell ok={c.route_ok} n={c.route_n} /><td className="py-2.5 pl-2 text-right tabular-nums">{c.route_n}</td></tr>)}
              </tbody>
            </table>
          )}
        </div>
      </>}
    </section>
  );
}

function Photo({ path, label }: { path: string; label: string }) {
  const url = useSignedUrl(path);
  return <a href={url ?? undefined} target="_blank" rel="noopener noreferrer"><span className="text-[13px] text-[#555]">{label}</span>{url ? <img src={url} alt={label} className="mt-1 h-28 w-full object-cover rounded-xl" /> : <span className="mt-1 block skeleton h-28 rounded-xl" />}</a>;
}

export function RecentPanel() {
  const [list, setList] = useState<Recent[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [store, setStore] = useState(''); const [courier, setCourier] = useState(''); const [st, setSt] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [max, setMax] = useState(8);
  useEffect(() => {
    const load = async () => { const { data, error } = await supabase.rpc('admin_recent_deliveries'); setFailed(!!error); if (!error) setList(data as Recent[]); };
    void load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 60000);
    return () => clearInterval(t);
  }, []);
  const names = useMemo(() => ({
    stores: [...new Set((list ?? []).map(r => r.store))].sort((a, b) => a.localeCompare(b)),
    couriers: [...new Set((list ?? []).flatMap(r => r.courier ? [r.courier] : []))].sort((a, b) => a.localeCompare(b)),
  }), [list]);
  const late = (r: Recent) => r.status === 'delivered' && r.minutes != null && r.minutes > r.promise;
  const rows = (list ?? []).filter(r => (!store || r.store === store) && (!courier || r.courier === courier)
    && (!st || (st === 'late' ? late(r) : st === 'ok' ? r.status === 'delivered' && r.minutes != null && !late(r) : r.status === 'cancelled')));
  const sel = 'h-10 min-w-0 flex-1 basis-32 px-2.5 rounded-xl border border-gray-300 bg-white text-sm text-[#1a1a1a]';
  const filter = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLSelectElement>) => { set(e.target.value); setMax(8); };
  return (
    <section aria-label="Entregas recentes" className={card}>
      <h3 className="font-bold text-lg text-[#1a1a1a]">Entregas recentes</h3>
      <div className="flex flex-wrap gap-2 mt-3">
        <select aria-label="Loja" value={store} onChange={filter(setStore)} className={sel}><option value="">Todas as lojas</option>{names.stores.map(n => <option key={n}>{n}</option>)}</select>
        <select aria-label="Entregador" value={courier} onChange={filter(setCourier)} className={sel}><option value="">Todos os entregadores</option>{names.couriers.map(n => <option key={n}>{n}</option>)}</select>
        <select aria-label="Situação" value={st} onChange={filter(setSt)} className={sel}><option value="">Toda situação</option><option value="ok">No prazo</option><option value="late">Atrasadas</option><option value="cancel">Canceladas</option></select>
      </div>
      {!list ? (failed ? <p className="mt-4 text-sm text-[#555]">Não foi possível carregar as entregas. Nova tentativa em 1 minuto.</p> : <div className="skeleton h-56 rounded-xl mt-4" />) : rows.length === 0 ? <p className="text-sm text-[#666] py-5">{list.length ? 'Nenhuma entrega com esses filtros.' : 'Nenhuma entrega nos últimos 7 dias.'}</p> : (
        <ul className="divide-y divide-gray-100 mt-2">
          {rows.slice(0, max).map(r => (
            <li key={r.id}>
              <button onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id} className="w-full py-3 text-left flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block text-sm text-[#1a1a1a]"><b>#{r.order_number}</b> {r.store}</span>
                  <span className="block text-[13px] text-[#555]">{new Date(r.finished_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · {r.courier ? `${r.courier}${r.fleet === 'loja' ? ' (da loja)' : ''}` : 'entregador não informado'}</span>
                </span>
                <span className={`shrink-0 text-[13px] font-bold ${r.status === 'cancelled' ? 'text-[#666]' : late(r) ? 'text-[#b4080e]' : 'text-[#1b7a3a]'}`}>{r.status === 'cancelled' ? 'Cancelada' : r.minutes == null ? 'Entregue' : `${mins(r.minutes)}${late(r) ? ', atrasou' : ''}`}</span>
              </button>
              {open === r.id && (
                <div className="pb-4 space-y-3">
                  <p className="text-sm text-[#555]">{r.address || 'Sem endereço'}<br />{r.status === 'cancelled' ? `Motivo: ${r.cancel_reason || 'não informado'}` : `Prazo prometido pela loja: ${mins(r.promise)}`}</p>
                  {r.delivery_id && <Timeline id={r.delivery_id} />}
                  {(r.pickup_photo || r.dropoff_photo) && <div className="grid grid-cols-2 gap-3">{r.pickup_photo && <Photo path={r.pickup_photo} label="Foto da retirada" />}{r.dropoff_photo && <Photo path={r.dropoff_photo} label="Foto da entrega" />}</div>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {rows.length > max && <button onClick={() => setMax(m => m + 12)} className="mt-2 w-full min-h-11 rounded-xl border border-[#d9d3c6] text-sm font-bold text-[#1a1a1a]">Ver mais</button>}
    </section>
  );
}
