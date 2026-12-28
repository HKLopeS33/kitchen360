import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Bike, Check, Clock, Loader2, MapPin, Megaphone, MessageCircle, Phone, Radio, RotateCcw, Search, Store, UserCheck, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { translateError } from '../../lib/errorMessages';
import { cleanWhatsapp } from '../../helpers/social';
import { money, vehicleLabel } from '../../helpers/couriers';
import type { FleetPin } from './FleetMap';
import { RecentPanel, SlaPanel, slowToAccept, StoreList, useSla, type StoresLive } from './OperationPanels';

const FleetMap = lazy(() => import('./FleetMap'));

type LiveCourier = {
  id: string; name: string; phone: string; vehicle: string; plate: string | null; city: string; online: boolean;
  lat: number | null; lng: number | null; location_at: string | null; since: string | null; run: string | null;
  today_runs: number; today_earned: number; today_min: number;
};
type LiveRun = {
  id: string; status: 'searching' | 'accepted' | 'picked_up'; order_number: number; courier_id: string | null;
  requested_at: string; accepted_at: string | null; picked_at: string | null; fee: number; notified: number; radius: number | null;
  order_status: string; address: string | null; client_name: string | null; client_phone: string | null;
  store_name: string; store_phone: string | null; lat: number | null; lng: number | null;
};
type Waiting = { order_id: string; order_number: number; store_name: string; store_phone: string | null; created_at: string; address: string | null };
export type Live = {
  now: string; limits: { search: number; pickup: number; route: number; radius: number };
  today: { delivered: number; cancelled: number; total_min: number | null };
  couriers: LiveCourier[]; deliveries: LiveRun[]; waiting: Waiting[];
};
type State = 'free' | 'run' | 'nosignal' | 'offline';
const STATE: Record<State, { label: string; color: string; text: string }> = {
  free: { label: 'Livre', color: '#2e9e4f', text: 'text-[#1b7a3a]' },
  run: { label: 'Em corrida', color: '#1f6fd6', text: 'text-[#1a5cb0]' },
  nosignal: { label: 'Sem sinal', color: '#e08700', text: 'text-[#8a5200]' },
  offline: { label: 'Offline', color: '#9a9a9a', text: 'text-[#666]' },
};
const ORDER: State[] = ['run', 'free', 'nosignal', 'offline'];
const STAGE = { searching: 'Procurando entregador', accepted: 'Indo buscar na loja', picked_up: 'Levando ao cliente' } as const;

export const mins = (m: number) => m < 60 ? `${Math.max(0, Math.floor(m))} min` : `${Math.floor(m / 60)}h${String(Math.floor(m % 60)).padStart(2, '0')}`;
const km = (a: { lat: number | null; lng: number | null }, b: { lat: number | null; lng: number | null }) => {
  if (a.lat == null || a.lng == null || b.lat == null || b.lng == null) return null;
  const r = (d: number) => d * Math.PI / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
};
const kmTxt = (n: number | null) => n == null ? 'sem localização' : `${n.toFixed(1).replace('.', ',')} km da loja`;
const wa = (p?: string | null) => { const n = cleanWhatsapp(p); return n ? `https://wa.me/${n}` : null; };

function Contact({ label, phone }: { label: string; phone: string | null | undefined }) {
  const link = wa(phone);
  return (
    <div className="flex items-center justify-between gap-2 py-2">
      <span className="text-sm text-[#1a1a1a] min-w-0 truncate">{label}</span>
      {phone ? (
        <span className="flex gap-1.5 shrink-0">
          <a href={`tel:${phone.replace(/\D/g, '')}`} aria-label={`Ligar para ${label}`} className="w-10 h-10 rounded-xl border border-[#e6e1d6] flex items-center justify-center text-[#1a1a1a]"><Phone size={16} /></a>
          {link && <a href={link} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp de ${label}`} className="w-10 h-10 rounded-xl bg-[#1b8a46] text-white flex items-center justify-center"><MessageCircle size={16} /></a>}
        </span>
      ) : <span className="text-xs text-[#777]">sem telefone</span>}
    </div>
  );
}

type Ev = { at: string; kind: string; courier: string | null; by_admin: boolean };
const EV: Record<string, string> = {
  requested: 'Procurando entregador', accepted: 'Aceita', picked_up: 'Pedido retirado', delivered: 'Entregue', cancelled: 'Cancelada',
  released: 'Saiu da corrida', reassigned: 'Assumiu a corrida', recalled: 'Chamada de novo',
};
export function Timeline({ id, tick }: { id: string; tick?: unknown }) {
  const [list, setList] = useState<Ev[] | null>(null);
  useEffect(() => {
    let alive = true;
    supabase.rpc('admin_delivery_timeline', { p_delivery: id }).then(({ data }) => { if (alive) setList((data as Ev[]) ?? []); });
    return () => { alive = false; };
  }, [id, tick]);
  if (!list) return <div className="skeleton h-16 rounded-xl" />;
  if (!list.length) return <p className="text-sm text-[#666]">Sem histórico: a corrida é anterior a esta tela.</p>;
  return (
    <ol className="space-y-1.5">
      {list.map((e, i) => (
        <li key={i} className="text-[13px] flex gap-2">
          <span className="tabular-nums text-[#666] shrink-0">{new Date(e.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
          <span className="text-[#1a1a1a]">{EV[e.kind] ?? e.kind}{e.courier && <> · <b>{e.courier}</b></>}{e.by_admin && <span className="text-[#666]"> (pelo admin)</span>}</span>
        </li>
      ))}
    </ol>
  );
}

function RunPanel({ run, live, stateOf, late, onClose, onDone, onOpen }: { run: LiveRun; live: Live; stateOf: (c: LiveCourier) => State; late: number; onClose: () => void; onDone: () => void; onOpen: (id: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState(false);
  const [radius, setRadius] = useState(String(Math.max(run.radius ?? 0, live.limits.radius * 2)));
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    document.addEventListener('keydown', k);
    return () => { document.removeEventListener('keydown', k); before?.focus?.(); };
  }, []);
  const courier = live.couriers.find(c => c.id === run.courier_id);
  // Entregadores em corrida que podem levar este pedido junto. null = SQL das corridas agrupadas não rodado.
  const [fit, setFit] = useState<string[] | null>(null);
  useEffect(() => {
    if (!pick) return;
    let alive = true;
    supabase.rpc('admin_batch_fit', { p_delivery: run.id }).then(({ data, error }) => { if (alive) setFit(error ? null : (data as string[]) ?? []); });
    return () => { alive = false; };
  }, [pick, run.id, live.now]);
  const runsOf = (id: string) => live.deliveries.filter(d => d.courier_id === id);
  const together = run.courier_id ? runsOf(run.courier_id).filter(d => d.id !== run.id) : [];
  const options = live.couriers.filter(c => c.id !== run.courier_id && (!c.run || (fit && runsOf(c.id).length < 3)))
    .map(c => ({ c, s: stateOf(c), d: km(c, run), n: runsOf(c.id).length, fits: !!fit?.includes(c.id) }))
    .map(o => ({ ...o, rank: o.fits ? 0 : o.s === 'free' ? 1 : o.n ? 4 : o.s === 'nosignal' ? 2 : 3 }))
    .sort((a, b) => a.rank - b.rank || (a.d ?? 999) - (b.d ?? 999));

  async function act(fn: string, args: Record<string, unknown>, okMsg: string | ((r: unknown) => string), ask?: string) {
    if (ask && !confirm(ask)) return;
    setBusy(true);
    const { data, error } = await supabase.rpc(fn, args);
    setBusy(false);
    if (error) { toast.error(translateError(error)); onDone(); return; }
    toast.success(typeof okMsg === 'function' ? okMsg(data) : okMsg);
    setPick(false);
    onDone();
  }
  const called = (n: unknown) => Number(n) > 0 ? `${n} ${Number(n) === 1 ? 'entregador avisado' : 'entregadores avisados'}.` : 'Nenhum entregador livre neste raio. Designe um ou aumente o raio.';
  const btn = 'min-h-11 px-3 rounded-xl text-sm font-bold flex items-center justify-center gap-1.5 disabled:opacity-50';
  return (
    <div className="fixed inset-0 z-[60] bg-black/50 flex justify-end" onClick={onClose}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Corrida do pedido ${run.order_number}`} onClick={e => e.stopPropagation()}
        className="w-full max-w-md h-full bg-white overflow-y-auto outline-none p-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)] space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-xl font-black text-[#1a1a1a]">Pedido #{run.order_number}</h3>
            <p className={`text-sm font-semibold ${late > 0 ? 'text-[#b4080e]' : 'text-[#555]'}`}>{STAGE[run.status]}{late > 0 ? ` · ${mins(late)} além do limite` : ''}</p>
          </div>
          <button onClick={onClose} aria-label="Fechar" className="w-10 h-10 rounded-full bg-[#f4f3ef] flex items-center justify-center shrink-0"><X size={18} /></button>
        </div>

        <div className="divide-y divide-gray-100 border-y border-gray-100">
          <Contact label={`Loja: ${run.store_name}`} phone={run.store_phone} />
          <Contact label={`Cliente: ${run.client_name || 'sem nome'}`} phone={run.client_phone} />
          {courier && <Contact label={`Entregador: ${courier.name}`} phone={courier.phone} />}
          <p className="text-sm text-[#555] py-2.5 flex gap-1.5"><MapPin size={15} className="mt-0.5 shrink-0" /> {run.address || 'Sem endereço'}</p>
        </div>

        {together.length > 0 && (
          <div className="rounded-xl bg-[#f4f3ef] p-3">
            <p className="text-sm font-bold text-[#1a1a1a]">Leva junto</p>
            <div className="flex flex-wrap gap-2 mt-2">{together.map(d => <button key={d.id} onClick={() => onOpen(d.id)} className="min-h-10 px-3 rounded-lg bg-white text-[13px] text-[#1a1a1a] text-left"><b>#{d.order_number}</b> {d.store_name}</button>)}</div>
          </div>
        )}

        {run.status === 'searching' && (
          <div className="space-y-2">
            <p className="text-sm text-[#555]">{run.notified > 0 ? `${run.notified} ${run.notified === 1 ? 'entregador foi avisado' : 'entregadores foram avisados'} na última chamada.` : 'Nenhum entregador livre foi avisado na última chamada.'}</p>
            <div className="flex items-end gap-2">
              <label className="text-xs font-semibold text-[#555]">Raio (km)
                <input value={radius} onChange={e => setRadius(e.target.value.replace(/[^\d.,]/g, ''))} inputMode="decimal" className="block mt-1 w-24 h-11 px-3 rounded-xl border border-gray-300 text-sm text-[#1a1a1a]" />
              </label>
              <button disabled={busy} className={`${btn} flex-1 bg-[#d90b12] text-white`}
                onClick={() => {
                  const r = Number(radius.replace(',', '.'));
                  if (!(r >= 1 && r <= 100)) { toast.error('Use um raio de 1 a 100 km.'); return; }
                  void act('admin_delivery_recall', { p_delivery: run.id, p_radius: r }, called);
                }}><Radio size={16} /> Chamar de novo</button>
            </div>
          </div>
        )}

        <div className="space-y-2">
          <button disabled={busy} onClick={() => setPick(p => !p)} aria-expanded={pick} className={`${btn} w-full ${run.courier_id ? 'border border-[#d9d3c6] text-[#1a1a1a]' : 'bg-[#1a1a1a] text-white'}`}>
            <UserCheck size={16} /> {run.courier_id ? 'Trocar entregador' : 'Escolher um entregador'}
          </button>
          {pick && (options.length === 0 ? <p className="text-sm text-[#666]">Não há outro entregador disponível.</p> : (
            <ul className="divide-y divide-gray-100 border border-gray-200 rounded-xl">
              {options.map(({ c, s, d, n, fits }) => (
                <li key={c.id}>
                  <button disabled={busy} className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#faf9f6] disabled:opacity-50"
                    onClick={() => void act('admin_delivery_assign', { p_delivery: run.id, p_courier: c.id }, `Corrida passada para ${c.name.split(' ')[0]}.`,
                      `Passar o pedido #${run.order_number} para ${c.name}?${n ? ` Já está com ${n === 1 ? '1 pedido' : `${n} pedidos`}${fits ? ' na mesma direção.' : ', e este não é na mesma direção ou a retirada já foi feita: a entrega pode atrasar.'}` : ''}${s === 'offline' || s === 'nosignal' ? ' O celular está sem sinal agora: ligue para confirmar.' : ''}${run.status === 'picked_up' ? ' O pedido já foi retirado: os dois precisam se encontrar, e o valor da corrida fica com quem concluir.' : ''}`)}>
                    <span className="min-w-0"><b className="block text-sm text-[#1a1a1a] truncate">{c.name}</b><span className="text-xs text-[#666]">{vehicleLabel(c.vehicle)} · {kmTxt(d)}{n > 0 && `, com ${n === 1 ? '1 pedido' : `${n} pedidos`}`}</span></span>
                    <span className={`text-xs font-bold shrink-0 ${fits ? 'text-[#1b7a3a]' : STATE[s].text}`}>{fits ? 'Mesma direção' : STATE[s].label}</span>
                  </button>
                </li>
              ))}
            </ul>
          ))}
          {run.status === 'accepted' && (
            <button disabled={busy} className={`${btn} w-full border border-[#d9d3c6] text-[#1a1a1a]`}
              onClick={() => void act('admin_delivery_release', { p_delivery: run.id }, called, `Tirar a corrida de ${courier?.name ?? 'quem aceitou'} e procurar outro entregador?`)}><RotateCcw size={16} /> Tirar a corrida e procurar outro</button>
          )}
          {run.courier_id && (
            <button disabled={busy} className={`${btn} w-full border border-[#d9d3c6] text-[#1a1a1a]`}
              onClick={() => void act('admin_delivery_finish', { p_delivery: run.id }, 'Entrega concluída.', `Marcar o pedido #${run.order_number} como entregue, sem foto? ${money(run.fee)} entram no saldo de ${courier?.name ?? 'quem levou'}.`)}><Check size={16} /> Marcar como entregue</button>
          )}
          <button disabled={busy} className={`${btn} w-full text-[#b4080e]`}
            onClick={() => void act('admin_delivery_cancel', { p_delivery: run.id }, 'Corrida cancelada. A loja foi avisada.', `Cancelar a corrida do pedido #${run.order_number}? O pedido continua aberto e a loja pode chamar outro entregador.`)}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : <X size={16} />} Cancelar corrida
          </button>
        </div>

        <div>
          <h4 className="font-bold text-sm text-[#1a1a1a] mb-2">Histórico</h4>
          <Timeline id={run.id} tick={`${run.status}${run.courier_id}${run.requested_at}${run.notified}`} />
        </div>
      </div>
    </div>
  );
}

const CALL = 'Muito pedido agora! Abra o app e fique disponível para receber corridas.';
function Message({ couriers, stateOf, open, setOpen }: { couriers: LiveCourier[]; stateOf: (c: LiveCourier) => State; open: boolean; setOpen: (o: boolean) => void }) {
  const [text, setText] = useState(CALL);
  const [who, setWho] = useState<'off' | 'all'>('off');
  const [busy, setBusy] = useState(false);
  const off = couriers.filter(c => ['offline', 'nosignal'].includes(stateOf(c)) && !c.run);
  const target = who === 'off' ? off : couriers;
  async function send() {
    if (text.trim().length < 3) { toast.error('Escreva o recado.'); return; }
    setBusy(true);
    const { data, error } = await supabase.rpc('admin_message_couriers', { p_message: text, p_users: target.map(c => c.id) });
    setBusy(false);
    if (error) { toast.error(translateError(error)); return; }
    toast.success(`Recado enviado para ${data} ${Number(data) === 1 ? 'entregador' : 'entregadores'}.`);
    setText(CALL); setOpen(false);
  }
  if (!open) return (
    <button onClick={() => setOpen(true)}
      className="w-full min-h-11 rounded-xl border border-[#d9d3c6] bg-white text-sm font-bold text-[#1a1a1a] flex items-center justify-center gap-1.5"><Megaphone size={16} /> Mandar recado</button>
  );
  return (
    <div id="recado-entregadores" className="bg-white rounded-2xl shadow-sm p-4 space-y-3 scroll-mt-32">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Quem recebe">
        {([['off', `Fora do ar (${off.length})`], ['all', `Todos (${couriers.length})`]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setWho(k)} aria-pressed={who === k} className={`h-9 px-3 rounded-full text-[13px] font-bold ${who === k ? 'bg-[#1a1a1a] text-white' : 'bg-[#f4f3ef] text-[#444]'}`}>{l}</button>
        ))}
      </div>
      <textarea value={text} onChange={e => setText(e.target.value)} maxLength={300} rows={3} aria-label="Recado" className="w-full rounded-xl border border-gray-300 p-3 text-sm text-[#1a1a1a]" />
      <div className="flex gap-2">
        <button onClick={() => void send()} disabled={busy || !target.length} className="flex-1 min-h-11 rounded-xl bg-[#d90b12] text-white text-sm font-bold disabled:opacity-50">{busy ? 'Enviando…' : 'Enviar recado'}</button>
        <button onClick={() => setOpen(false)} className="min-h-11 px-4 rounded-xl text-sm font-bold text-[#555]">Fechar</button>
      </div>
    </div>
  );
}

type Reason = { bad: boolean; text: string; action?: string; go?: () => void };
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Como está a operação agora e o que pede ação. */
function Situation({ reasons, children }: { reasons: Reason[]; children?: React.ReactNode }) {
  const bad = reasons.some(r => r.bad);
  const [bg, fg, title] = !reasons.length ? ['bg-[#e6f4ea]', 'text-[#17652f]', 'Operação normal'] : bad ? ['bg-[#fdecec]', 'text-[#8f0a0f]', 'Precisa de ação agora'] : ['bg-[#fff3cc]', 'text-[#6b4400]', 'Atenção'];
  return (
    <section aria-label="Situação da operação" className={`rounded-2xl p-4 ${bg}`}>
      <p className={`font-black text-lg flex items-center gap-2 ${fg}`} role="status">{reasons.length ? <AlertTriangle size={19} /> : <Check size={19} />} {title}</p>
      {reasons.length === 0 && <p className="text-sm text-[#17652f] mt-0.5">Nenhum pedido parado e nenhuma corrida atrasada.</p>}
      <ul className="mt-1 space-y-1">
        {reasons.map((r, i) => (
          <li key={i} className="flex flex-wrap items-center gap-x-3 text-sm text-[#1a1a1a]"><span>{r.text}</span>
            {r.action && <button onClick={r.go} className={`min-h-9 font-bold underline ${fg}`}>{r.action}</button>}</li>
        ))}
      </ul>
      {children}
    </section>
  );
}

function Kpi({ label, value, of, note, color }: { label: string; value: string; of?: string; note: string; color?: string }) {
  return (
    <div className="bg-white rounded-2xl shadow-sm p-4 min-w-0">
      <p className="text-[13px] text-[#555]">{label}</p>
      <p className="text-2xl font-black tabular-nums text-[#1a1a1a]" style={color ? { color } : undefined}>{value}{of && <span className="text-sm font-semibold text-[#555]"> {of}</span>}</p>
      <p className="text-[13px] text-[#555]">{note}</p>
    </div>
  );
}

/** Admin › Operação › Ao vivo: lojas, entregadores, corridas, prazos e entregas recentes. */
export function LogisticsLive() {
  const [live, setLive] = useState<Live | null>(null);
  const [error, setError] = useState<'sql' | 'net' | null>(null);
  const [offset, setOffset] = useState(0); // relógio do servidor - relógio do aparelho
  const [, setTick] = useState(0);
  const [sel, setSel] = useState<string | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [filter, setFilter] = useState<State | 'all'>('all');
  const [op, setOp] = useState<StoresLive | null>(null);
  const [noOp, setNoOp] = useState(false); // supabase-central-operacao.sql ainda não rodado
  const [side, setSide] = useState<'couriers' | 'stores'>('couriers');
  const [msg, setMsg] = useState(false);
  const { sla } = useSla(!!op);

  const load = useCallback(async () => {
    const [{ data, error: e }, stores] = await Promise.all([supabase.rpc('admin_logistics_live'), supabase.rpc('admin_stores_live')]);
    if (!stores.error) { setOp(stores.data as StoresLive); setNoOp(false); }
    else if (/admin_stores_live|does not exist|schema cache/i.test(stores.error.message)) setNoOp(true);
    if (e) { setError(/admin_logistics_live|does not exist|schema cache/i.test(e.message) ? 'sql' : 'net'); return; }
    const l = data as Live;
    setOffset(new Date(l.now).getTime() - Date.now());
    setLive(l); setError(null);
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 10000);
    const c = setInterval(() => setTick(x => x + 1), 5000);
    const v = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', v);
    return () => { clearInterval(t); clearInterval(c); document.removeEventListener('visibilitychange', v); };
  }, [load]);

  const now = Date.now() + offset;
  const ago = (iso: string | null) => iso ? (now - new Date(iso).getTime()) / 60000 : Infinity;
  const stateOf = (c: LiveCourier): State => c.run ? (ago(c.location_at) > 3 ? 'nosignal' : 'run') : !c.online ? 'offline' : ago(c.location_at) > 3 ? 'nosignal' : 'free';
  const stage = (r: LiveRun) => r.status === 'searching' ? r.requested_at : r.status === 'accepted' ? r.accepted_at : r.picked_at;
  const lateBy = (r: LiveRun) => {
    if (!live) return 0;
    const lim = live.limits[r.status === 'searching' ? 'search' : r.status === 'accepted' ? 'pickup' : 'route'];
    return lim > 0 ? Math.max(0, ago(stage(r)) - lim) : 0;
  };

  const pins = useMemo<FleetPin[]>(() => {
    if (!live) return [];
    const out: FleetPin[] = [];
    const stores = new Map<string, FleetPin>();
    if (op) for (const s of op.stores) {
      if (s.lat == null || s.lng == null) continue;
      const n = s.pending + s.preparing;
      stores.set(s.id, { id: s.id, lat: s.lat, lng: s.lng, label: `${s.name} · ${s.open ? 'aberta' : 'fechada'}${n ? ` · ${n} em andamento` : ''}`, color: s.late || slowToAccept(s, op.targets, new Date(op.now).getTime()) ? '#d90b12' : s.open ? '#ffd000' : '#b9b5ab', kind: 'store', faded: !s.open });
    }
    else for (const r of live.deliveries) if (r.lat != null && r.lng != null) stores.set(`${r.lat},${r.lng}`, { id: `s${r.lat},${r.lng}`, lat: r.lat, lng: r.lng, label: r.store_name, color: '#ffd000', kind: 'store' });
    out.push(...stores.values());
    for (const c of live.couriers) {
      const s = stateOf(c);
      if (s === 'offline' || c.lat == null || c.lng == null) continue;
      out.push({ id: c.id, lat: c.lat, lng: c.lng, label: `${c.name} · ${STATE[s].label}`, color: STATE[s].color, kind: 'courier', faded: s === 'nosignal' });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, op]);

  if (error === 'sql') return <div className="bg-white rounded-2xl shadow-sm p-6 text-sm text-[#444]">Para ligar o acompanhamento ao vivo, rode o arquivo <b>supabase-logistica-entregas.sql</b> no SQL Editor do Supabase e atualize a página.</div>;
  if (!live) return error ? (
    <div className="bg-white rounded-2xl shadow-sm p-6 text-sm text-[#444]">Não foi possível carregar. <button onClick={() => void load()} className="font-bold text-[#d90b12] underline">Tentar de novo</button></div>
  ) : <div className="space-y-3"><div className="skeleton h-20 rounded-2xl" /><div className="skeleton h-80 rounded-2xl" /></div>;

  const count = (s: State) => live.couriers.filter(c => stateOf(c) === s).length;
  const late = live.deliveries.filter(r => lateBy(r) > 0);
  const list = live.couriers.filter(c => filter === 'all' || stateOf(c) === filter)
    .sort((a, b) => ORDER.indexOf(stateOf(a)) - ORDER.indexOf(stateOf(b)) || a.name.localeCompare(b.name));
  const run = live.deliveries.find(r => r.id === runId);
  const nameOf = (id: string | null) => live.couriers.find(c => c.id === id)?.name;
  const signal = (c: LiveCourier) => { const m = ago(c.location_at); return !Number.isFinite(m) ? 'nunca enviou sinal' : m < 1 ? 'sinal agora' : m < 1440 ? `último sinal há ${mins(m)}` : `último sinal em ${new Date(c.location_at!).toLocaleDateString('pt-BR')}`; };

  const searching = live.deliveries.filter(r => r.status === 'searching').length;
  const free = count('free');
  const online = live.couriers.length - count('offline');
  const openStores = op?.stores.filter(s => s.open) ?? [];
  const fleetStores = openStores.filter(s => s.courier_access !== 'off').length;
  const callAll = () => { setSide('couriers'); setMsg(true); setTimeout(() => document.getElementById('recado-entregadores')?.scrollIntoView({ block: 'center' }), 60); };
  const seeStores = () => { setSide('stores'); setTimeout(() => document.getElementById('lista-operacao')?.scrollIntoView({ block: 'nearest' }), 60); };
  const reasons: Reason[] = [];
  if (searching > free) reasons.push({ bad: free === 0, text: `${plural(searching, 'pedido procurando entregador', 'pedidos procurando entregador')} e ${free === 0 ? 'ninguém livre' : plural(free, 'entregador livre', 'entregadores livres')}.`, action: 'Chamar quem está fora do ar', go: callAll });
  else if (op && online === 0 && fleetStores > 0) reasons.push({ bad: false, text: `Nenhum entregador online e ${plural(fleetStores, 'loja aberta que usa', 'lojas abertas que usam')} a frota PaPum.`, action: 'Chamar entregadores', go: callAll });
  const slow = op?.stores.filter(s => slowToAccept(s, op.targets, now)) ?? [];
  if (slow.length) reasons.push({ bad: true, text: slow.length === 1 ? `${slow[0].name} está demorando para aceitar pedido.` : `${slow.length} lojas estão demorando para aceitar pedido.`, action: 'Ver lojas', go: seeStores });
  const lateOrders = op?.stores.reduce((n, s) => n + s.late, 0) ?? 0;
  if (lateOrders) reasons.push({ bad: false, text: `${plural(lateOrders, 'pedido passou', 'pedidos passaram')} do tempo prometido ao cliente.`, action: 'Ver lojas', go: seeStores });
  if (late.length) reasons.push({ bad: late.length > 2, text: `${plural(late.length, 'corrida atrasada', 'corridas atrasadas')}:` });
  const total = sla?.stages.total;
  const onTime = total?.n ? Math.round(total.ok / total.n * 100) : null;
  const diff = total?.avg != null && sla?.prev_total != null ? total.avg - sla.prev_total : null;

  return (
    <div className="space-y-5">
      {error === 'net' && <p role="status" className="rounded-xl bg-[#fff3cc] text-[#6b4400] text-sm font-semibold p-3">Sem conexão. Mostrando os últimos dados recebidos.</p>}

      {noOp && <p className="rounded-xl bg-white text-[#444] text-sm p-4">Para ver as lojas ao vivo, os prazos e as entregas recentes, rode o arquivo <b>supabase-central-operacao.sql</b> no SQL Editor do Supabase.</p>}

      <Situation reasons={reasons}>
        {late.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-2">
            {late.map(r => (
              <li key={r.id}><button onClick={() => setRunId(r.id)} className="min-h-10 px-3 rounded-xl bg-white text-left text-[13px] text-[#1a1a1a]"><b>#{r.order_number}</b> {r.store_name} · {STAGE[r.status].toLowerCase()} há {mins(ago(stage(r)))}</button></li>
            ))}
          </ul>
        )}
      </Situation>

      {op && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Kpi label="Entregadores online" value={String(online)} of={`de ${live.couriers.length}`} note={`${plural(free, 'livre', 'livres')}, ${live.couriers.filter(c => c.run).length} em corrida`} />
          <Kpi label="Lojas abertas" value={String(openStores.length)} of={`de ${op.stores.length}`} note={`${op.stores.filter(s => s.pending + s.preparing + s.on_route > 0).length} com pedido agora`} />
          <Kpi label="Entregas no prazo hoje" value={onTime == null ? '–' : `${onTime}%`} color={onTime == null ? undefined : onTime >= sla!.targets.goal ? '#1b7a3a' : '#b4080e'} note={total?.n ? `${total.ok} de ${total.n}, meta ${sla!.targets.goal}%` : 'Nenhuma entrega ainda'} />
          <Kpi label="Tempo médio do pedido" value={total?.avg == null ? '–' : mins(total.avg)} note={diff == null ? 'Do pedido à entrega' : diff === 0 ? 'Igual a ontem' : `${mins(Math.abs(diff))} ${diff < 0 ? 'a menos' : 'a mais'} que ontem`} />
        </div>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_380px] gap-5 items-start">
        <div className="space-y-2">
          <Suspense fallback={<div className="skeleton h-72 xl:h-[520px] rounded-2xl" />}>
            <FleetMap pins={pins} selected={sel} onSelect={setSel} className="h-72 xl:h-[520px]" />
          </Suspense>
          {op && (
            <ul aria-label="Legenda do mapa" className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-[#555]">
              {([['Entregador livre', STATE.free.color, false], ['Em corrida', STATE.run.color, false], ['Sem sinal', STATE.nosignal.color, false], ['Loja aberta', '#ffd000', true], ['Loja com atraso', '#d90b12', true], ['Loja fechada', '#b9b5ab', true]] as const).map(([l, c, sq]) => (
                <li key={l} className="flex items-center gap-1.5"><span className={`w-3 h-3 ${sq ? 'rounded-[3px]' : 'rounded-full'}`} style={{ background: c }} />{l}</li>
              ))}
            </ul>
          )}
          <p className="text-[13px] text-[#555]">
            Frota PaPum hoje: <b>{live.today.delivered}</b> {live.today.delivered === 1 ? 'entrega concluída' : 'entregas concluídas'}, <b>{live.today.cancelled}</b> {live.today.cancelled === 1 ? 'cancelada' : 'canceladas'}
            {live.today.total_min != null && <>, em média <b>{mins(live.today.total_min)}</b> do chamado à entrega</>}.
          </p>
        </div>

        <section aria-label="Entregadores e lojas" id="lista-operacao" className="space-y-3 scroll-mt-32">
          <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
            {op && (
              <div className="grid grid-cols-2 border-b border-gray-100">
                {([['couriers', 'Entregadores'], ['stores', 'Lojas']] as const).map(([k, l]) => (
                  <button key={k} onClick={() => setSide(k)} aria-pressed={side === k} className={`h-12 text-sm font-bold border-b-[3px] ${side === k ? 'border-[#d90b12] text-[#1a1a1a]' : 'border-transparent text-[#5f5b52]'}`}>{l}</button>
                ))}
              </div>
            )}
            {op && side === 'stores' ? <StoreList stores={op.stores} targets={op.targets} now={now} selected={sel} onSelect={setSel} /> : <>
            <div className="grid grid-cols-4 border-b border-gray-100">
              {(['free', 'run', 'nosignal', 'offline'] as State[]).map(s => (
                <button key={s} onClick={() => setFilter(f => f === s ? 'all' : s)} aria-pressed={filter === s}
                  className={`px-1 py-3 text-center ${filter === s ? 'bg-[#f4f3ef]' : 'hover:bg-[#faf9f6]'}`}>
                  <span className={`block text-xl font-black tabular-nums ${STATE[s].text}`}>{count(s)}</span>
                  <span className="block text-xs text-[#555]">{STATE[s].label}</span>
                </button>
              ))}
            </div>
            <ul className="divide-y divide-gray-100 max-h-[410px] overflow-y-auto">
              {list.length === 0 && <li className="p-5 text-sm text-[#666] text-center">{filter === 'all' ? 'Nenhum entregador aprovado ainda.' : 'Ninguém nesta situação agora.'}</li>}
              {list.map(c => {
                const s = stateOf(c); const link = wa(c.phone);
                return (
                  <li key={c.id} className={`flex items-center gap-2 pr-3 ${sel === c.id ? 'bg-[#f4f3ef]' : ''}`}>
                    <button onClick={() => setSel(sel === c.id ? null : c.id)} className="flex-1 min-w-0 pl-4 py-3 text-left">
                      <span className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: STATE[s].color }} />
                        <b className="text-sm text-[#1a1a1a] truncate">{c.name}</b>
                        <span className={`text-xs font-bold shrink-0 ${STATE[s].text}`}>{STATE[s].label}</span>
                      </span>
                      <span className="block text-[13px] text-[#555] mt-0.5">{vehicleLabel(c.vehicle)}{c.plate ? ` ${c.plate}` : ''} · {signal(c)}</span>
                      <span className="block text-[13px] text-[#555]">Hoje: {mins(c.today_min)} online, {c.today_runs} {c.today_runs === 1 ? 'entrega' : 'entregas'}, {money(c.today_earned)}</span>
                    </button>
                    {c.run && <span className="flex flex-col shrink-0">{live.deliveries.filter(d => d.courier_id === c.id).map(d => <button key={d.id} onClick={() => setRunId(d.id)} aria-label={`Abrir a corrida do pedido ${d.order_number}`} className="text-xs font-bold underline text-[#1a5cb0] min-h-9 px-1">#{d.order_number}</button>)}</span>}
                    {link && <a href={link} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp de ${c.name}`} className="w-10 h-10 rounded-xl border border-[#e6e1d6] text-[#1b7a3a] flex items-center justify-center shrink-0"><MessageCircle size={17} /></a>}
                  </li>
                );
              })}
            </ul>
            </>}
          </div>
          {(side === 'couriers' || !op) && <Message couriers={live.couriers} stateOf={stateOf} open={msg} setOpen={setMsg} />}
        </section>
      </div>

      <section aria-label="Pedidos em andamento">
        <h3 className="font-bold text-lg text-[#1a1a1a] mb-3">Pedidos em andamento</h3>
        <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
          {([
            ['Sem entregador chamado', Store, null], ['Procurando entregador', Search, 'searching'], ['Indo buscar na loja', Bike, 'accepted'], ['Levando ao cliente', MapPin, 'picked_up'],
          ] as const).map(([title, Icon, st]) => {
            const rows = st ? live.deliveries.filter(r => r.status === st).sort((a, b) => ago(stage(b)) - ago(stage(a))) : [];
            const n = st ? rows.length : live.waiting.length;
            return (
              <div key={title} className="bg-[#ebe8e0] rounded-2xl p-3">
                <p className="text-sm font-bold text-[#333] flex items-center gap-1.5 px-1 pb-2"><Icon size={15} /> {title} <span className="ml-auto tabular-nums">{n}</span></p>
                <ul className="space-y-2">
                  {n === 0 && <li className="text-[13px] text-[#5f5b52] px-1 pb-1">Nenhum pedido</li>}
                  {!st && live.waiting.map(w => (
                    <li key={w.order_id} className="bg-white rounded-xl px-3 pt-2 pb-1">
                      <p className="text-sm"><b>#{w.order_number}</b> <span className="text-[#555]">feito há {mins(ago(w.created_at))}</span></p>
                      <Contact label={w.store_name} phone={w.store_phone} />
                    </li>
                  ))}
                  {rows.map(r => {
                    const l = lateBy(r);
                    return (
                      <li key={r.id}>
                        <button onClick={() => setRunId(r.id)} className={`w-full text-left rounded-xl p-3 ${l > 0 ? 'bg-[#fdecec]' : 'bg-white'}`}>
                          <span className="flex items-center justify-between gap-2 text-sm"><b>#{r.order_number}</b>
                            <span className={`text-[13px] font-bold tabular-nums flex items-center gap-1 ${l > 0 ? 'text-[#b4080e]' : 'text-[#555]'}`}><Clock size={13} /> {mins(ago(stage(r)))}</span></span>
                          <span className="block text-sm text-[#1a1a1a] truncate">{r.store_name}</span>
                          <span className="block text-[13px] text-[#555] truncate">{r.courier_id ? nameOf(r.courier_id) ?? 'Entregador' : `${r.notified} ${r.notified === 1 ? 'avisado' : 'avisados'}`}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      {op && <div className="grid grid-cols-[minmax(0,1fr)] xl:grid-cols-2 gap-5 items-start"><SlaPanel /><RecentPanel /></div>}

      {run && <RunPanel key={run.id} run={run} live={live} stateOf={stateOf} late={lateBy(run)} onClose={() => setRunId(null)} onDone={() => void load()} onOpen={setRunId} />}
    </div>
  );
}
