import { StoreSidebar } from '../components/StoreSidebar';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, TrendingUp, TrendingDown, ShoppingBag, Wallet, Users, Receipt, Clock, Trophy,
  Lightbulb, Download, CalendarDays, CreditCard, XCircle, ChevronRight, Repeat,
} from 'lucide-react';
import { useAuth } from '../helpers/useAuth';
import { AppLoading } from '../components/AppLoading';
import { useMyRestaurant } from '../helpers/useRestaurants';
import { useMenuItems } from '../helpers/useMenuItems';
import { useMyPromotions } from '../helpers/usePromotions';
import { supabase } from '../lib/supabase';
import type { Order } from '../helpers/useOrders';
import { NotificationBell } from '../components/NotificationBell';
import { OwnerMenu } from '../components/OwnerMenu';
import {
  PERIODS, periodRange, summarize, delta, byDay, byHour, byWeekday, topItems, customers,
  newVsReturning, paymentSplit, paymentLabel, salesTips, ordersCsv, brl, WEEKDAYS,
  type PeriodKey, type Tip,
} from '../helpers/salesReport';

const GREEN = '#e8590c';

function Card({ title, icon, children, right, id }: { title: string; icon: ReactNode; children: ReactNode; right?: ReactNode; id?: string }) {
  return (
    <section id={id} className="bg-white rounded-2xl shadow-sm p-5 animate-fade-in-up scroll-mt-20">
      <div className="flex items-center justify-between gap-3 mb-4">
        <h2 className="font-bold text-[#1a1a1a] flex items-center gap-2">{icon} {title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

function Delta({ v }: { v: number | null }) {
  if (v == null) return <span className="text-[11px] font-semibold text-[#e8590c]">novo</span>;
  if (Math.abs(v) < 0.005) return <span className="text-[11px] text-[#888]">igual ao anterior</span>;
  const up = v > 0;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-semibold ${up ? 'text-[#3d7a17]' : 'text-[#b4432d]'}`}>
      <Icon size={12} /> {up ? '+' : ''}{Math.round(v * 100)}%
    </span>
  );
}

function Kpi({ label, value, icon, d }: { label: string; value: string; icon: ReactNode; d: number | null }) {
  return (
    <div className="bg-white rounded-2xl shadow-sm p-4 flex flex-col gap-1 animate-fade-in-up">
      <span className="text-xs text-[#666] flex items-center gap-1.5">{icon}{label}</span>
      <span className="text-xl sm:text-2xl font-black text-[#1a1a1a] tabular-nums">{value}</span>
      <Delta v={d} />
    </div>
  );
}

/** Barras verticais simples (uma série) com valor ao tocar/passar o mouse. */
function Bars({ values, labels, format, height = 140, every = 1 }: {
  values: number[]; labels: string[]; format: (n: number, i: number) => string; height?: number; every?: number;
}) {
  const [sel, setSel] = useState<number | null>(null);
  const max = Math.max(...values, 0);
  const shown = sel ?? (max > 0 ? values.indexOf(max) : null);
  return (
    <div>
      <div className="h-6 text-xs text-[#444] mb-1 tabular-nums">
        {shown != null && max > 0 ? <><b>{labels[shown]}</b> · {format(values[shown], shown)}{sel == null && <span className="text-[#888]"> (maior)</span>}</> : <span className="text-[#888]">Sem vendas no período</span>}
      </div>
      <div className="flex items-end gap-[2px] border-b border-gray-200" style={{ height }} onMouseLeave={() => setSel(null)}>
        {values.map((v, i) => (
          <button
            key={i}
            type="button"
            aria-label={`${labels[i]}: ${format(v, i)}`}
            onMouseEnter={() => setSel(i)}
            onFocus={() => setSel(i)}
            onClick={() => setSel(i)}
            className="flex-1 h-full flex items-end min-w-0 group"
          >
            <span
              className="w-full rounded-t-[4px] transition-opacity"
              style={{
                height: max ? `${Math.max((v / max) * 100, v ? 3 : 0)}%` : 0,
                background: GREEN,
                opacity: shown == null || shown === i ? 1 : 0.45,
              }}
            />
          </button>
        ))}
      </div>
      <div className="flex gap-[2px] mt-1">
        {labels.map((l, i) => (
          <span key={i} className="flex-1 min-w-0 text-center text-[10px] text-[#888] truncate">{i % every === 0 ? l : ''}</span>
        ))}
      </div>
    </div>
  );
}

const LEVEL: Record<Tip['level'], { label: string; cls: string }> = {
  alta: { label: 'Importante', cls: 'bg-[#fdecea] text-[#9b2c1a]' },
  media: { label: 'Recomendado', cls: 'bg-[#fff4d6] text-[#7a5300]' },
  baixa: { label: 'Dica', cls: 'bg-[#fff6d9] text-[#d90b12]' },
};

/** Relatórios de vendas e dicas para o estabelecimento vender mais. */
export function RestaurantReports() {
  const { user, isLoading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { restaurant, isLoading } = useMyRestaurant(user?.id ?? null);
  const rid = restaurant?.id ?? null;
  const { items } = useMenuItems(rid);
  const { promotions } = useMyPromotions(rid);
  const [period, setPeriod] = useState<PeriodKey>('30d');
  const [orders, setOrders] = useState<Order[] | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user) navigate('/login');
    else if (user.role === 'client') navigate('/restaurantes');
  }, [user, authLoading, navigate]);

  useEffect(() => { window.scrollTo(0, 0); }, []);

  // Histórico completo da loja (para saber quem é cliente novo e quem voltou).
  useEffect(() => {
    if (!rid) return;
    let cancelled = false;
    void supabase.from('orders')
      .select('id, order_number, restaurant_id, client_id, client_name, client_email, items, total, status, created_at, payment_method, payment_status, source')
      .eq('restaurant_id', rid)
      .neq('status', 'awaiting_payment')
      .order('created_at', { ascending: false })
      .limit(10000)
      .then(({ data }) => {
        if (cancelled) return;
        setOrders(((data as Order[]) ?? []).map(o => ({ ...o, items: (Array.isArray(o.items) ? o.items : []).filter(i => i && i.name) })));
      });
    return () => { cancelled = true; };
  }, [rid]);

  const report = useMemo(() => {
    if (!orders || !restaurant) return null;
    const { cur, prev } = periodRange(period);
    const s = summarize(orders, cur);
    const p = summarize(orders, prev);
    const days = byDay(orders, cur);
    const hours = byHour(orders, cur);
    const week = byWeekday(orders, cur);
    const top = topItems(orders, cur);
    const allCustomers = customers(orders);
    const ret = newVsReturning(orders, cur, allCustomers);
    const pay = paymentSplit(orders, cur);
    const best = [...allCustomers.values()]
      .filter(c => c.orders >= 2)
      .sort((a, b) => b.orders - a.orders || b.total - a.total)
      .slice(0, 5);
    const tips = salesTips({ restaurant, items, promotions, orders, range: cur, summary: s, hours, top, returning: ret });
    return { cur, s, p, days, hours, week, top, ret, pay, best, tips };
  }, [orders, restaurant, items, promotions, period]);

  // Link "Dicas para vender mais" abre direto na seção.
  const ready = !!report;
  useEffect(() => {
    if (ready && window.location.hash === '#dicas') {
      requestAnimationFrame(() => document.getElementById('dicas')?.scrollIntoView({ behavior: 'smooth' }));
    }
  }, [ready]);

  const downloadCsv = () => {
    if (!orders || !report) return;
    const blob = new Blob([ordersCsv(orders, report.cur)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    const f = report.cur.from.toISOString().slice(0, 10);
    a.download = `pedidos-${f}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  if (authLoading || !user) return <AppLoading />;

  const dayFmt = (d: Date) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

  return (
    <div className="xl:pl-[88px] 2xl:pl-[348px] min-h-screen bg-[#f7f5f0]">
      <StoreSidebar />
      <header className="bg-white border-b border-gray-100 sticky top-0 z-40">
        <div className="max-w-2xl lg:max-w-3xl mx-auto safe-px h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Link to="/configuracoes" aria-label="Voltar às configurações" className="w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-[#4a4a4a] hover:bg-[#fff7dc]">
              <ArrowLeft size={20} />
            </Link>
            <span className="font-bold text-[#1a1a1a] truncate">Relatórios e vendas</span>
          </div>
          <div className="flex items-center gap-2">
            <NotificationBell userId={user.id} />
            <OwnerMenu />
          </div>
        </div>
      </header>

      <main className="max-w-2xl lg:max-w-3xl mx-auto safe-px py-6 flex flex-col gap-5">
        {isLoading || (rid && !report) ? (
          <div className="space-y-3">{[1, 2, 3].map(i => <div key={i} className="skeleton h-32" />)}</div>
        ) : !restaurant || !report ? (
          <div className="bg-white rounded-2xl shadow-sm p-6 text-center text-sm text-[#555]">
            Cadastre seu estabelecimento primeiro.
            <Link to="/meu-restaurante" className="block mt-3 font-semibold text-[#d90b12] hover:underline">Ir para o painel</Link>
          </div>
        ) : (
          <>
            {/* Período */}
            <div className="flex items-center gap-2 overflow-x-auto -mx-1 px-1 pb-1" role="tablist" aria-label="Período">
              {PERIODS.map(p => (
                <button
                  key={p.key}
                  role="tab"
                  aria-selected={period === p.key}
                  onClick={() => setPeriod(p.key)}
                  className={`shrink-0 px-4 py-2 rounded-full text-sm font-semibold transition-colors ${period === p.key ? 'bg-[#d90b12] text-white' : 'bg-white text-[#4a4a4a] shadow-sm hover:bg-[#fff7dc]'}`}
                >
                  {p.label}
                </button>
              ))}
              <button onClick={downloadCsv} className="shrink-0 ml-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-sm font-semibold text-[#d90b12] bg-white shadow-sm hover:bg-[#fff7dc]">
                <Download size={14} /> Planilha
              </button>
            </div>

            {/* Resumo */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Kpi label="Faturamento" value={brl(report.s.revenue)} icon={<Wallet size={13} />} d={delta(report.s.revenue, report.p.revenue)} />
              <Kpi label="Pedidos" value={String(report.s.orders)} icon={<ShoppingBag size={13} />} d={delta(report.s.orders, report.p.orders)} />
              <Kpi label="Pedido médio" value={brl(report.s.avgTicket)} icon={<Receipt size={13} />} d={delta(report.s.avgTicket, report.p.avgTicket)} />
              <Kpi label="Clientes" value={String(report.s.customers)} icon={<Users size={13} />} d={delta(report.s.customers, report.p.customers)} />
            </div>
            <p className="text-[11px] text-[#888] -mt-2">Comparado ao período anterior de mesmo tamanho. Conta pedidos pagos e não cancelados.</p>

            {/* Dicas */}
            <Card id="dicas" title="Dicas para vender mais" icon={<Lightbulb size={18} className="text-[#e0a100]" />}
              right={<span className="text-xs text-[#888]">{report.tips.length} {report.tips.length === 1 ? 'dica' : 'dicas'}</span>}>
              {report.tips.length === 0 ? (
                <p className="text-sm text-[#555]">Sua loja está muito bem configurada. Continue de olho nos números abaixo.</p>
              ) : (
                <ul className="flex flex-col gap-3">
                  {report.tips.map(t => (
                    <li key={t.id} className="rounded-xl border border-gray-100 p-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-bold text-[#1a1a1a]">{t.title}</h3>
                        <span className={`shrink-0 text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full ${LEVEL[t.level].cls}`}>{LEVEL[t.level].label}</span>
                      </div>
                      <p className="text-xs text-[#555] mt-1 leading-relaxed">{t.text}</p>
                      {t.action && (
                        <Link to={t.action.to} className="inline-flex items-center gap-1 mt-2 text-xs font-semibold text-[#d90b12] hover:underline">
                          {t.action.label} <ChevronRight size={13} />
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {/* Vendas por dia */}
            <Card title="Faturamento por dia" icon={<CalendarDays size={18} className="text-[#e8590c]" />}>
              <Bars
                values={report.days.map(d => d.revenue)}
                labels={report.days.map(d => dayFmt(d.date))}
                format={(n, i) => `${brl(n)} · ${report.days[i].orders} ${report.days[i].orders === 1 ? 'pedido' : 'pedidos'}`}
                every={report.days.length > 14 ? 5 : 1}
              />
            </Card>

            {/* Mais vendidos */}
            <Card title="Mais vendidos" icon={<Trophy size={18} className="text-[#e0a100]" />}>
              {report.top.length === 0 ? (
                <p className="text-sm text-[#888]">Nenhuma venda no período.</p>
              ) : (
                <ol className="flex flex-col gap-2.5">
                  {report.top.slice(0, 8).map((it, i) => {
                    const max = report.top[0].qty;
                    return (
                      <li key={it.key} className="flex items-center gap-3">
                        <span className="w-5 text-xs font-bold text-[#888] tabular-nums">{i + 1}</span>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="text-sm font-semibold text-[#1a1a1a] truncate">{it.name}</span>
                            <span className="text-xs text-[#555] tabular-nums shrink-0">{it.qty} un · {brl(it.revenue)}</span>
                          </div>
                          <div className="h-1.5 bg-[#fff7dc] rounded-full mt-1 overflow-hidden">
                            <div className="h-full rounded-full" style={{ width: `${(it.qty / max) * 100}%`, background: GREEN }} />
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </Card>

            {/* Horários */}
            <Card title="Quando seus clientes pedem" icon={<Clock size={18} className="text-[#e8590c]" />}>
              <p className="text-xs font-semibold text-[#666] mb-2">Por horário</p>
              <Bars
                values={report.hours}
                labels={report.hours.map((_, h) => `${h}h`)}
                format={n => `${n} ${n === 1 ? 'pedido' : 'pedidos'}`}
                every={3}
                height={110}
              />
              <p className="text-xs font-semibold text-[#666] mt-5 mb-2">Por dia da semana</p>
              <Bars
                values={report.week}
                labels={WEEKDAYS}
                format={n => `${n} ${n === 1 ? 'pedido' : 'pedidos'}`}
                height={90}
              />
            </Card>

            {/* Clientes */}
            <Card title="Clientes" icon={<Repeat size={18} className="text-[#e8590c]" />}>
              <div className="grid grid-cols-2 gap-3 mb-4">
                <div className="rounded-xl bg-[#f7f5f0] p-3">
                  <span className="block text-xs text-[#666]">Novos no período</span>
                  <span className="text-lg font-black text-[#1a1a1a] tabular-nums">{report.ret.fresh}</span>
                </div>
                <div className="rounded-xl bg-[#f7f5f0] p-3">
                  <span className="block text-xs text-[#666]">Voltaram a pedir</span>
                  <span className="text-lg font-black text-[#1a1a1a] tabular-nums">{report.ret.back}</span>
                </div>
              </div>
              {report.best.length > 0 && (
                <>
                  <p className="text-xs font-semibold text-[#666] mb-2">Clientes mais fiéis (todo o histórico)</p>
                  <ul className="flex flex-col divide-y divide-gray-50">
                    {report.best.map(c => (
                      <li key={c.key} className="flex items-center justify-between gap-3 py-2">
                        <span className="text-sm text-[#1a1a1a] truncate">{c.name}</span>
                        <span className="text-xs text-[#555] tabular-nums shrink-0">{c.orders} {c.orders === 1 ? 'pedido' : 'pedidos'} · {brl(c.total)}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </Card>

            {/* Pagamentos e cancelamentos */}
            <Card title="Pagamentos e cancelamentos" icon={<CreditCard size={18} className="text-[#e8590c]" />}>
              {report.pay.length === 0 ? (
                <p className="text-sm text-[#888]">Nenhuma venda no período.</p>
              ) : (
                <ul className="flex flex-col divide-y divide-gray-50 mb-3">
                  {report.pay.map(([k, v]) => (
                    <li key={k} className="flex items-center justify-between gap-3 py-2">
                      <span className="text-sm text-[#1a1a1a]">{paymentLabel(k)}</span>
                      <span className="text-xs text-[#555] tabular-nums">{v.count} {v.count === 1 ? 'pedido' : 'pedidos'} · {brl(v.total)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex items-center gap-2 text-sm text-[#555]">
                <XCircle size={15} className="text-[#b4432d]" />
                {report.s.cancelled} {report.s.cancelled === 1 ? 'pedido cancelado' : 'pedidos cancelados'}
                {report.s.cancelled > 0 && <span className="text-[#888]">({Math.round(report.s.cancelRate * 100)}%)</span>}
              </div>
            </Card>
          </>
        )}
      </main>
    </div>
  );
}
