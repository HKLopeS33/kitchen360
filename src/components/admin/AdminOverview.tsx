import { useState, type ReactNode } from 'react';
import {
  TrendingUp, TrendingDown, ShoppingBag, Wallet, Percent, Store, Users, Star, AlertTriangle, CalendarDays,
  Trophy, Moon, Zap, MessageSquareWarning, ChevronRight,
} from 'lucide-react';
import { useAdminOverview, isFeatured, ratingLabel, type StoreRank } from '../../helpers/useReviews';

const brl = (n: number) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const BAR = '#d90b12';

function Delta({ cur, prev }: { cur: number; prev: number }) {
  if (!prev) return cur ? <span className="text-[11px] font-semibold text-[#1b7a3a]">novo</span> : null;
  const v = (cur - prev) / prev;
  if (Math.abs(v) < 0.005) return <span className="text-[11px] text-[#888]">igual</span>;
  const up = v > 0; const I = up ? TrendingUp : TrendingDown;
  return <span className={`inline-flex items-center gap-0.5 text-[11px] font-semibold ${up ? 'text-[#1b7a3a]' : 'text-[#b4432d]'}`}><I size={11} />{up ? '+' : ''}{Math.round(v * 100)}%</span>;
}

function Kpi({ icon, label, value, extra, dark }: { icon: ReactNode; label: string; value: string; extra?: ReactNode; dark?: boolean }) {
  return (
    <div className={`rounded-2xl xl:rounded-3xl shadow-sm p-3.5 xl:px-5 xl:py-4 flex flex-col gap-0.5 ${dark ? 'bg-white xl:bg-[#141416]' : 'bg-white'}`}>
      <span className={`text-[11px] xl:text-[13px] flex items-center gap-1 ${dark ? 'text-[#777] xl:text-[#bdbdc4]' : 'text-[#777]'}`}>{icon}{label}</span>
      <span className={`text-lg xl:text-[26px] font-black tabular-nums leading-tight ${dark ? 'text-[#1a1a1a] xl:text-[#ffd000]' : 'text-[#1a1a1a]'}`}>{value}</span>
      <span className="h-4">{extra}</span>
    </div>
  );
}

function DailyBars({ data }: { data: { day: string; orders: number; gmv: number }[] }) {
  const [sel, setSel] = useState<number | null>(null);
  const max = Math.max(0, ...data.map(d => d.gmv));
  const shown = sel ?? (max > 0 ? data.findIndex(d => d.gmv === max) : null);
  const fmt = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  const every = data.length > 31 ? 15 : data.length > 14 ? 5 : 1;
  return (
    <div>
      <div className="h-5 text-xs text-[#444] mb-1 tabular-nums">
        {shown != null && max > 0
          ? <><b>{fmt(data[shown].day)}</b> · {brl(data[shown].gmv)} · {data[shown].orders} {data[shown].orders === 1 ? 'pedido' : 'pedidos'}{sel == null && <span className="text-[#888]"> (melhor dia)</span>}</>
          : <span className="text-[#888]">Sem vendas no período</span>}
      </div>
      <div className="flex items-end gap-[2px] h-32 border-b border-gray-200" onMouseLeave={() => setSel(null)}>
        {data.map((d, i) => (
          <button key={d.day} type="button" aria-label={`${fmt(d.day)}: ${brl(d.gmv)}`}
            onMouseEnter={() => setSel(i)} onFocus={() => setSel(i)} onClick={() => setSel(i)}
            className="flex-1 h-full flex items-end min-w-0">
            <span className="w-full rounded-t-[4px]" style={{
              height: max ? `${Math.max((d.gmv / max) * 100, d.gmv ? 3 : 0)}%` : 0,
              background: BAR, opacity: shown == null || shown === i ? 1 : 0.45,
            }} />
          </button>
        ))}
      </div>
      <div className="flex gap-[2px] mt-1">
        {data.map((d, i) => <span key={d.day} className="flex-1 min-w-0 text-center text-[9px] text-[#888] truncate">{i % every === 0 ? fmt(d.day) : ''}</span>)}
      </div>
    </div>
  );
}

const daysSince = (d: string | null) => d ? Math.floor((Date.now() - new Date(d).getTime()) / 86400000) : null;

/** Visão geral da plataforma para o admin. */
export function AdminOverview({ onOpenReviews, onOpenStores }: { onOpenReviews: () => void; onOpenStores: () => void }) {
  const [days, setDays] = useState(30);
  const { overview: o, ranking, isLoading, missing } = useAdminOverview(days);

  if (missing) {
    return (
      <div className="bg-white rounded-2xl shadow-sm p-5 text-sm text-[#555]">
        Para ver os números da plataforma, rode o arquivo <b>supabase-reviews-admin.sql</b> no SQL Editor do Supabase.
      </div>
    );
  }
  if (isLoading || !o) return <div className="space-y-3">{[1, 2, 3].map(i => <div key={i} className="h-28 rounded-2xl bg-white animate-pulse" />)}</div>;

  // Alertas: lojas que precisam de atenção.
  const lowRated = ranking.filter(r => r.rating_count >= 3 && Number(r.rating_avg) < 3.5);
  const withLow = ranking.filter(r => r.low_reviews > 0 && !lowRated.includes(r));
  const inactive = ranking.filter(r => !r.hidden_by_admin && (daysSince(r.last_order_at) ?? 999) >= 14);
  const top = ranking.filter(r => r.orders > 0).slice(0, 5);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        {[7, 30, 90].map(d => (
          <button key={d} onClick={() => setDays(d)}
            className={`h-9 px-4 rounded-full text-sm font-semibold transition-colors ${days === d ? 'bg-[#d90b12] xl:bg-[#141416] text-white' : 'bg-white text-[#555] shadow-sm hover:bg-[#fff7dc]'}`}>
            {d} dias
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <Kpi icon={<ShoppingBag size={12} />} label="Pedidos" value={String(o.orders)} extra={<Delta cur={o.orders} prev={o.orders_prev} />} />
        <Kpi icon={<Wallet size={12} />} dark label="Vendido nas lojas" value={brl(o.gmv)} extra={<Delta cur={Number(o.gmv)} prev={Number(o.gmv_prev)} />} />
        <Kpi icon={<Percent size={12} />} label="Sua comissão" value={brl(o.commission)} />
        <Kpi icon={<CalendarDays size={12} />} label="Pedidos hoje" value={String(o.orders_today)} />
        <Kpi icon={<Store size={12} />} label="Lojas vendendo" value={`${o.active_stores}/${o.total_stores}`} />
        <Kpi icon={<Users size={12} />} label="Clientes novos" value={String(o.new_clients)} extra={<span className="text-[11px] text-[#888]">{o.total_clients} no total</span>} />
        <Kpi icon={<Star size={12} />} label="Nota média" value={o.avg_rating != null ? `${ratingLabel(o.avg_rating)} ★` : '—'} extra={<span className="text-[11px] text-[#888]">{o.reviews} avaliações</span>} />
        <button onClick={onOpenReviews} className="text-left">
          <Kpi icon={<MessageSquareWarning size={12} />} label="Notas baixas a verificar" value={String(o.low_reviews_open)}
            extra={o.low_reviews_open > 0 ? <span className="text-[11px] font-semibold text-[#d90b12] inline-flex items-center">Ver agora <ChevronRight size={11} /></span> : <span className="text-[11px] text-[#1b7a3a]">tudo em dia</span>} />
        </button>
      </div>

      <div className="space-y-4 xl:space-y-0 xl:grid xl:grid-cols-3 xl:gap-4 xl:items-start">
      <section className="bg-white rounded-2xl shadow-sm p-4 xl:p-5 xl:rounded-3xl xl:col-span-2">
        <h3 className="text-sm xl:text-[18px] font-bold xl:font-black text-[#1a1a1a] mb-2">Vendas por dia (todas as lojas)</h3>
        <DailyBars data={o.daily ?? []} />
      </section>

      {(lowRated.length > 0 || withLow.length > 0 || inactive.length > 0) && (
        <section className="bg-white rounded-2xl shadow-sm p-4 xl:p-5 xl:rounded-3xl">
          <h3 className="text-sm xl:text-[18px] font-bold xl:font-black text-[#1a1a1a] mb-3 flex items-center gap-2"><AlertTriangle size={15} className="text-[#e8590c]" /> Precisa de atenção</h3>
          <ul className="space-y-2">
            {lowRated.map(r => (
              <AlertRow key={'l' + r.restaurant_id} r={r} tone="red" text={`Nota média ${ratingLabel(r.rating_avg)}★ em ${r.rating_count} avaliações`} action="Ver avaliações" onClick={onOpenReviews} />
            ))}
            {withLow.map(r => (
              <AlertRow key={'w' + r.restaurant_id} r={r} tone="orange" text={`${r.low_reviews} ${r.low_reviews === 1 ? 'avaliação baixa' : 'avaliações baixas'} no período`} action="Ver avaliações" onClick={onOpenReviews} />
            ))}
            {inactive.map(r => (
              <AlertRow key={'i' + r.restaurant_id} r={r} tone="gray"
                text={r.last_order_at ? `Sem pedidos há ${daysSince(r.last_order_at)} dias` : 'Ainda não recebeu pedidos'}
                action="Impulsionar" onClick={onOpenStores} icon={<Moon size={13} />} />
            ))}
          </ul>
        </section>
      )}

      <section className="bg-white rounded-2xl shadow-sm p-4 xl:p-5 xl:rounded-3xl xl:col-span-2">
        <h3 className="text-sm xl:text-[18px] font-bold xl:font-black text-[#1a1a1a] mb-3 flex items-center gap-2"><Trophy size={15} className="text-[#e0a100]" /> Lojas que mais vendem</h3>
        {top.length === 0 ? <p className="text-sm text-[#888]">Nenhuma venda no período.</p> : (
          <ol className="space-y-2.5">
            {top.map((r, i) => (
              <li key={r.restaurant_id} className="flex items-center gap-3">
                <span className="w-5 text-xs font-bold text-[#888] tabular-nums">{i + 1}</span>
                <div className="w-9 h-9 rounded-lg overflow-hidden bg-[#fff7dc] shrink-0">
                  {r.image_url && <img src={r.image_url} alt="" className="w-full h-full object-cover" loading="lazy" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-[#1a1a1a] truncate flex items-center gap-1.5">
                    {r.name} {isFeatured(r.featured_until) && <Zap size={12} className="fill-[#ffd000] text-[#e0a100]" />}
                  </p>
                  <p className="text-[11px] text-[#777]">
                    {r.orders} pedidos · {brl(r.revenue)}{r.rating_count ? ` · ${ratingLabel(r.rating_avg)}★` : ''}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
      </div>
    </div>
  );
}

function AlertRow({ r, text, action, onClick, tone, icon }: {
  r: StoreRank; text: string; action: string; onClick: () => void; tone: 'red' | 'orange' | 'gray'; icon?: ReactNode;
}) {
  const cls = tone === 'red' ? 'bg-[#fdecea] text-[#9b2c1a]' : tone === 'orange' ? 'bg-[#fff4d6] text-[#7a5300]' : 'bg-gray-100 text-[#555]';
  return (
    <li className="flex items-center gap-3">
      <span className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${cls}`}>{icon ?? <Star size={13} />}</span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-[#1a1a1a] truncate">{r.name}</p>
        <p className="text-[11px] text-[#777]">{text}</p>
      </div>
      <button onClick={onClick} className="text-xs font-semibold text-[#d90b12] hover:underline shrink-0">{action}</button>
    </li>
  );
}
