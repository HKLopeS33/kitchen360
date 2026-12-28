import type { MenuItem, Restaurant } from '../lib/supabase';
import type { Order } from './useOrders';
import { isCounter } from './orderKind';
import type { Promotion } from './usePromotions';
import { isPromoLive } from './usePromotions';

export type PeriodKey = '7d' | '30d' | 'mes' | 'mes-passado';

export const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: '7d', label: '7 dias' },
  { key: '30d', label: '30 dias' },
  { key: 'mes', label: 'Este mês' },
  { key: 'mes-passado', label: 'Mês passado' },
];

export interface Range { from: Date; to: Date }

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** Período escolhido e o período anterior de mesmo tamanho (para comparar). */
export function periodRange(key: PeriodKey, now = new Date()): { cur: Range; prev: Range } {
  const today = startOfDay(now);
  const tomorrow = addDays(today, 1);
  if (key === '7d' || key === '30d') {
    const n = key === '7d' ? 7 : 30;
    const from = addDays(tomorrow, -n);
    return { cur: { from, to: tomorrow }, prev: { from: addDays(from, -n), to: from } };
  }
  if (key === 'mes') {
    const from = new Date(now.getFullYear(), now.getMonth(), 1);
    const prevFrom = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    // Mesmo número de dias do mês anterior (1º até hoje), para a comparação ser justa.
    const days = Math.round((tomorrow.getTime() - from.getTime()) / 86400000);
    const prevTo = new Date(Math.min(addDays(prevFrom, days).getTime(), from.getTime()));
    return { cur: { from, to: tomorrow }, prev: { from: prevFrom, to: prevTo } };
  }
  const from = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const to = new Date(now.getFullYear(), now.getMonth(), 1);
  return { cur: { from, to }, prev: { from: new Date(now.getFullYear(), now.getMonth() - 2, 1), to: from } };
}

const inRange = (o: Order, r: Range) => {
  const t = new Date(o.created_at).getTime();
  return t >= r.from.getTime() && t < r.to.getTime();
};
/** Pedido que conta como venda: pago e não cancelado. */
export const isSale = (o: Order) => o.status !== 'cancelled' && o.status !== 'awaiting_payment';

export interface Summary {
  revenue: number;
  orders: number;
  avgTicket: number;
  customers: number;
  cancelled: number;
  cancelRate: number;
}

function customerKey(o: Order) {
  return o.client_id || (o.client_email || o.client_name || o.id).toLowerCase();
}

export function summarize(orders: Order[], r: Range): Summary {
  const all = orders.filter(o => inRange(o, r) && o.status !== 'awaiting_payment');
  const sales = all.filter(isSale);
  const cancelled = all.length - sales.length;
  const revenue = sales.reduce((s, o) => s + Number(o.total || 0), 0);
  return {
    revenue,
    orders: sales.length,
    avgTicket: sales.length ? revenue / sales.length : 0,
    customers: new Set(sales.filter(o => !isCounter(o)).map(customerKey)).size,
    cancelled,
    cancelRate: all.length ? cancelled / all.length : 0,
  };
}

/** Variação percentual (null quando não há base de comparação). */
export function delta(cur: number, prev: number): number | null {
  if (!prev) return cur ? null : 0;
  return (cur - prev) / prev;
}

export interface DayPoint { date: Date; revenue: number; orders: number }

export function byDay(orders: Order[], r: Range): DayPoint[] {
  const days: DayPoint[] = [];
  for (let d = startOfDay(r.from); d < r.to; d = addDays(d, 1)) days.push({ date: d, revenue: 0, orders: 0 });
  const idx = new Map(days.map((p, i) => [p.date.toDateString(), i]));
  for (const o of orders) {
    if (!isSale(o) || !inRange(o, r)) continue;
    const i = idx.get(startOfDay(new Date(o.created_at)).toDateString());
    if (i == null) continue;
    days[i].revenue += Number(o.total || 0);
    days[i].orders += 1;
  }
  return days;
}

export function byHour(orders: Order[], r: Range): number[] {
  const h = Array(24).fill(0);
  for (const o of orders) if (isSale(o) && inRange(o, r)) h[new Date(o.created_at).getHours()] += 1;
  return h;
}

export const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export function byWeekday(orders: Order[], r: Range): number[] {
  const w = Array(7).fill(0);
  for (const o of orders) if (isSale(o) && inRange(o, r)) w[new Date(o.created_at).getDay()] += 1;
  return w;
}

export interface ItemStat { key: string; id: string | null; name: string; qty: number; revenue: number }

export function topItems(orders: Order[], r: Range): ItemStat[] {
  const m = new Map<string, ItemStat>();
  for (const o of orders) {
    if (!isSale(o) || !inRange(o, r)) continue;
    for (const it of o.items ?? []) {
      const key = it.id || it.name;
      const cur = m.get(key) ?? { key, id: it.id || null, name: it.name, qty: 0, revenue: 0 };
      const q = Number(it.quantity) || 1;
      cur.qty += q;
      cur.revenue += q * (Number(it.price) || 0);
      m.set(key, cur);
    }
  }
  return [...m.values()].sort((a, b) => b.qty - a.qty || b.revenue - a.revenue);
}

export interface CustomerStat { key: string; name: string; orders: number; total: number; last: Date; first: Date }

/** Clientes da loja (todo o histórico), para saber quem é novo e quem voltou. */
export function customers(orders: Order[]): Map<string, CustomerStat> {
  const m = new Map<string, CustomerStat>();
  for (const o of orders) {
    if (!isSale(o) || isCounter(o)) continue; // no balcão não dá para saber quem é
    const k = customerKey(o);
    const t = new Date(o.created_at);
    const c = m.get(k) ?? { key: k, name: o.client_name || 'Cliente', orders: 0, total: 0, last: t, first: t };
    c.orders += 1;
    c.total += Number(o.total || 0);
    if (t > c.last) c.last = t;
    if (t < c.first) c.first = t;
    m.set(k, c);
  }
  return m;
}

export function newVsReturning(orders: Order[], r: Range, all: Map<string, CustomerStat>) {
  const inPeriod = new Set(orders.filter(o => isSale(o) && !isCounter(o) && inRange(o, r)).map(customerKey));
  let fresh = 0, back = 0;
  for (const k of inPeriod) {
    const c = all.get(k);
    if (c && c.first >= r.from) fresh += 1; else back += 1;
  }
  return { fresh, back };
}

export function paymentSplit(orders: Order[], r: Range) {
  const m = new Map<string, { count: number; total: number }>();
  for (const o of orders) {
    if (!isSale(o) || !inRange(o, r)) continue;
    const k = (isCounter(o) ? 'balcao-' : o.payment_method === 'card' ? 'entrega-' : '') + (o.payment_method || 'outro').toLowerCase();
    const cur = m.get(k) ?? { count: 0, total: 0 };
    cur.count += 1;
    cur.total += Number(o.total || 0);
    m.set(k, cur);
  }
  return [...m.entries()].sort((a, b) => b[1].count - a[1].count);
}

export const paymentLabel = (k: string): string => k === 'entrega-card' ? 'Cartão na entrega' : k.startsWith('balcao-') ? `Balcão · ${paymentLabel(k.slice(7))}` :
  ({ pix: 'Pix', cash: 'Dinheiro', later: 'Pago na saída', card: 'Cartão', cartao: 'Cartão', credit_card: 'Cartão', debit_card: 'Cartão de débito', checkout: 'Mercado Pago' } as Record<string, string>)[k] ?? k;

export const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/* ─────────────────────── Dicas para vender mais ─────────────────────── */

export type TipLevel = 'alta' | 'media' | 'baixa';
export interface Tip {
  id: string;
  level: TipLevel;
  title: string;
  text: string;
  action?: { label: string; to: string };
}

const DRINK = /bebida|refri|suco|drink|cerveja|água|agua|refrigerante/i;
const SIDE = /acompanha|porç|porc|batata|frita|petisco|entrada|sobremesa|doce/i;

export function salesTips(p: {
  restaurant: Restaurant;
  items: MenuItem[];
  promotions: Promotion[];
  orders: Order[];
  range: Range;
  summary: Summary;
  hours: number[];
  top: ItemStat[];
  returning: { fresh: number; back: number };
}): Tip[] {
  const { restaurant: r, items, promotions, orders, range, summary, hours, top, returning } = p;
  const tips: Tip[] = [];
  const available = items.filter(i => i.available);
  const MENU = '/meu-restaurante?aba=cardapio';
  const PROMO = '/meu-restaurante?aba=promocoes';
  const STORE = '/configuracoes/estabelecimento';

  if (!r.image_url) {
    tips.push({ id: 'logo', level: 'alta', title: 'Coloque a foto ou logo da loja',
      text: 'Lojas sem foto aparecem apagadas na lista e recebem bem menos cliques.',
      action: { label: 'Adicionar foto', to: STORE } });
  }

  const noPhoto = available.filter(i => !i.image_url);
  if (available.length && noPhoto.length) {
    const all = noPhoto.length === available.length;
    tips.push({ id: 'fotos', level: noPhoto.length / available.length > 0.5 ? 'alta' : 'media',
      title: all ? 'Nenhum item tem foto' : `${noPhoto.length} ${noPhoto.length === 1 ? 'item está' : 'itens estão'} sem foto`,
      text: 'Item com foto vende muito mais. Uma foto boa do lanche, tirada com o celular perto de uma janela, já faz diferença.' +
        (noPhoto.length <= 4 ? ` Sem foto: ${noPhoto.map(i => i.name).join(', ')}.` : ''),
      action: { label: 'Adicionar fotos', to: MENU } });
  }

  if (!promotions.some(x => isPromoLive(x))) {
    tips.push({ id: 'promo', level: 'alta', title: 'Você não tem nenhuma promoção ativa',
      text: 'Promoções aparecem no destaque da tela inicial do app para todos os clientes. Uma oferta da semana ou um combo atrai quem ainda não conhece a loja.',
      action: { label: 'Criar promoção', to: PROMO } });
  }

  const text = (i: MenuItem) => `${i.category} ${i.name}`;
  if (available.length && !available.some(i => DRINK.test(text(i)))) {
    tips.push({ id: 'bebidas', level: 'alta', title: 'Cadastre bebidas',
      text: 'Quase todo pedido de comida combina com uma bebida. Sem bebidas no cardápio, o cliente compra só o lanche e o valor do pedido fica menor.',
      action: { label: 'Cadastrar bebidas', to: MENU } });
  }
  if (available.length && !available.some(i => SIDE.test(text(i)))) {
    tips.push({ id: 'acomp', level: 'media', title: 'Ofereça acompanhamentos ou sobremesas',
      text: 'Batata, porções e sobremesas são itens baratos de fazer que aumentam o valor de cada pedido.',
      action: { label: 'Cadastrar itens', to: MENU } });
  }

  if (summary.orders >= 5 && summary.avgTicket > 0 && summary.avgTicket < 30) {
    tips.push({ id: 'combo', level: 'media', title: `Seu pedido médio é ${brl(summary.avgTicket)}`,
      text: 'Monte um combo (lanche + bebida + acompanhamento) com um pequeno desconto. O cliente sente que economizou e você vende mais por pedido.',
      action: { label: 'Criar combo', to: PROMO } });
  }

  if (!r.free_shipping && !r.promo_text) {
    tips.push({ id: 'frete', level: 'media', title: 'Destaque uma vantagem na sua loja',
      text: 'Frete grátis ou um aviso como "Peça 2 e ganhe refri" aparece no card da loja e chama atenção na lista.',
      action: { label: 'Editar loja', to: STORE } });
  }

  if (!r.description || r.description.trim().length < 20) {
    tips.push({ id: 'desc', level: 'baixa', title: 'Escreva uma descrição para a loja',
      text: 'Conte em uma frase o que você tem de melhor (ex.: "Hambúrguer artesanal feito na hora, desde 2019").',
      action: { label: 'Escrever descrição', to: STORE } });
  }

  const shortDesc = available.filter(i => !i.description || i.description.trim().length < 15);
  if (shortDesc.length >= 2) {
    tips.push({ id: 'itemdesc', level: 'baixa', title: `${shortDesc.length} itens sem descrição`,
      text: 'Descrever os ingredientes tira a dúvida do cliente e ajuda a decidir mais rápido.',
      action: { label: 'Completar descrições', to: MENU } });
  }

  if (available.length > 0 && available.length < 6) {
    tips.push({ id: 'poucos', level: 'media', title: 'Cardápio com poucos itens',
      text: `Você tem ${available.length} ${available.length === 1 ? 'item disponível' : 'itens disponíveis'}. Mais opções (variações, tamanhos, bebidas) dão mais motivos para o cliente pedir.`,
      action: { label: 'Adicionar itens', to: MENU } });
  }

  const off = items.filter(i => !i.available);
  if (off.length) {
    tips.push({ id: 'indisp', level: 'baixa', title: `${off.length} ${off.length === 1 ? 'item indisponível' : 'itens indisponíveis'}`,
      text: 'Itens marcados como indisponíveis não aparecem para o cliente. Reative quando voltarem ao estoque.',
      action: { label: 'Ver cardápio', to: MENU } });
  }

  if (summary.cancelled >= 2 && summary.cancelRate >= 0.1) {
    tips.push({ id: 'cancel', level: 'alta', title: `${Math.round(summary.cancelRate * 100)}% dos pedidos foram cancelados`,
      text: 'Cancelamento faz o cliente não voltar. Mantenha os itens em falta como indisponíveis e o horário da loja sempre certo.' });
  }

  // Horário de pico e horário fraco (só com dados suficientes).
  if (summary.orders >= 10) {
    const open = Number((r.open_time || '00').slice(0, 2));
    const close = Number((r.close_time || '24').slice(0, 2)) || 24;
    const openHours = Array.from({ length: 24 }, (_, h) => h).filter(h => close > open ? h >= open && h < close : h >= open || h < close);
    if (openHours.length >= 3) {
      const peak = openHours.reduce((a, b) => (hours[b] > hours[a] ? b : a), openHours[0]);
      const weak = openHours.reduce((a, b) => (hours[b] < hours[a] ? b : a), openHours[0]);
      if (hours[peak] > hours[weak] * 2) {
        tips.push({ id: 'horario', level: 'media', title: `Seu horário mais fraco é às ${weak}h`,
          text: `O pico de pedidos é às ${peak}h. Uma promoção só para o horário fraco (ex.: "das ${weak}h às ${weak + 1}h") ajuda a vender mais sem sobrecarregar a cozinha no pico.`,
          action: { label: 'Criar promoção', to: PROMO } });
      }
    }
  }

  if (returning.fresh + returning.back >= 5 && returning.back / (returning.fresh + returning.back) < 0.25) {
    tips.push({ id: 'voltar', level: 'media', title: 'Poucos clientes estão voltando',
      text: 'Só uma parte dos clientes pediu de novo. Mande um bilhete na sacola com uma oferta para o próximo pedido pelo app.' });
  }

  // Itens que não venderam nada no período.
  if (summary.orders >= 10) {
    const sold = new Set(top.map(t => t.id).filter(Boolean));
    const encalhados = available.filter(i => !sold.has(i.id) && new Date(i.created_at) < range.from);
    if (encalhados.length) {
      tips.push({ id: 'encalhado', level: 'baixa', title: `${encalhados.length} ${encalhados.length === 1 ? 'item não vendeu' : 'itens não venderam'} no período`,
        text: `${encalhados.slice(0, 3).map(i => i.name).join(', ')}${encalhados.length > 3 ? '…' : ''}. Experimente uma foto melhor, uma promoção ou tirar do cardápio.`,
        action: { label: 'Ver cardápio', to: MENU } });
    }
  }

  if (top.length && summary.orders >= 5) {
    const best = top[0];
    tips.push({ id: 'campeao', level: 'baixa', title: `"${best.name}" é seu campeão de vendas`,
      text: 'Use ele para puxar outras vendas: um combo com bebida, ou a versão "dobro" por um pouco mais.',
      action: { label: 'Criar combo', to: PROMO } });
  }

  if (!orders.length) {
    tips.push({ id: 'divulgar', level: 'alta', title: 'Divulgue o link da sua loja',
      text: 'Coloque o link da loja no Instagram, no WhatsApp e no status. Quem clica cai direto no seu cardápio, pronto para pedir.' });
  }

  const order: Record<TipLevel, number> = { alta: 0, media: 1, baixa: 2 };
  return tips.sort((a, b) => order[a.level] - order[b.level]);
}

/** CSV dos pedidos do período (abre no Excel/Planilhas). */
export function ordersCsv(orders: Order[], r: Range): string {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Pedido', 'Data', 'Cliente', 'Itens', 'Total', 'Pagamento', 'Situação']];
  const status: Record<string, string> = { pending: 'Novo', preparing: 'Preparando', ready: 'Pronto', delivered: 'Entregue', cancelled: 'Cancelado' };
  for (const o of orders) {
    if (o.status === 'awaiting_payment' || !inRange(o, r)) continue;
    rows.push([
      `#${o.order_number}`,
      new Date(o.created_at).toLocaleString('pt-BR'),
      o.client_name,
      (o.items ?? []).map(i => `${i.quantity}x ${i.name}`).join(' | '),
      Number(o.total || 0).toFixed(2).replace('.', ','),
      paymentLabel(!isCounter(o) && o.payment_method === 'card' ? 'entrega-card' : (o.payment_method || '').toLowerCase()),
      status[o.status] ?? o.status,
    ]);
  }
  return '﻿' + rows.map(r => r.map(esc).join(';')).join('\r\n');
}
