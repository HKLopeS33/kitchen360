import { supabase } from '../lib/supabase';
import { cleanOrder, type Order } from './useOrders';
import { isSale } from './salesReport';
import { methodLabel } from './orderKind';
import { desktop, type PrintResult } from './desktop';
import { daySlipHtml, type DaySlip } from './receipt';
import { PDF_MARGIN, PDF_RIGHT, SimplePdf } from './pdf';

const brl = (n: number) => `${n < 0 ? '-' : ''}R$ ${Math.abs(n).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
const cents = (n: number) => Math.round(n * 100) / 100;

export interface DayReport {
  orders: number; cancelled: number; running: number; marmitas: number; units: number;
  items: { name: string; qty: number; total: number }[];
  payments: { label: string; orders: number; total: number }[];
  gross: number; delivery: number; discount: number;
  /** Comissão do PaPum e Entregador PaPum. A taxa do Mercado Pago não fica salva no pedido. */
  commission: number; courier: number; net: number;
  online: boolean;
}

/** usedCourier: pedidos entregues por Entregador PaPum. courierFee: taxa atual da corrida. */
export function dayReport(all: Order[], usedCourier: Set<string>, courierFee: number): DayReport {
  const sales = all.filter(isSale);
  const items = new Map<string, { name: string; qty: number; total: number }>();
  const pays = new Map<string, { label: string; orders: number; total: number }>();
  let marmitas = 0, units = 0, itemsTotal = 0, gross = 0, delivery = 0, commission = 0, courier = 0;
  for (const o of sales) {
    for (const i of o.items) {
      const q = Number(i.quantity) || 1, t = q * (Number(i.price) || 0);
      const cur = items.get(i.name) ?? { name: i.name, qty: 0, total: 0 };
      cur.qty += q; cur.total += t; items.set(i.name, cur);
      units += q; itemsTotal += t;
      if (/marmit/i.test(`${i.name} ${i.category ?? ''}`)) marmitas += q;
    }
    const total = Number(o.total) || 0, fee = Number(o.platform_fee) || 0, ride = Number(o.courier_fee_total) || 0;
    const label = methodLabel(o);
    const p = pays.get(label) ?? { label, orders: 0, total: 0 };
    p.orders += 1; p.total += total; pays.set(label, p);
    gross += total; delivery += Number(o.delivery_fee) || 0;
    // platform_fee junta comissão e corrida. Se a própria loja entregou, a corrida volta como crédito.
    commission += fee >= ride ? fee - ride : fee;
    if (usedCourier.has(o.id)) courier += ride || courierFee;
    else if (o.status !== 'delivered' && fee >= ride) courier += ride;
  }
  return {
    orders: sales.length, cancelled: all.filter(o => o.status === 'cancelled').length, running: sales.filter(o => o.status !== 'delivered').length,
    marmitas, units,
    items: [...items.values()].sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name)),
    payments: [...pays.values()].sort((a, b) => b.total - a.total),
    gross: cents(gross), delivery: cents(delivery), discount: cents(Math.max(0, itemsTotal + delivery - gross)),
    commission: cents(commission), courier: cents(courier), net: cents(gross - commission - courier),
    online: sales.some(o => o.source !== 'counter' && o.payment_method !== 'cash'),
  };
}

export function dayReportPdf(r: DayReport, storeName: string, day: string) {
  const pdf = new SimplePdf(), L = PDF_MARGIN, R = PDF_RIGHT, QTY = 400;
  const date = new Date(`${day}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
  const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}...` : s);
  const title = (t: string) => { pdf.y += 18; pdf.room(60); pdf.text(t, L, { size: 13, bold: true }); pdf.y += 9; pdf.line(); pdf.y += 17; };
  const row = (a: string, b: string, o: { mid?: string; bold?: boolean; color?: string } = {}) => {
    pdf.room(18); pdf.text(a, L, o); if (o.mid) pdf.text(o.mid, QTY, { ...o, right: true }); pdf.text(b, R, { ...o, right: true }); pdf.y += 18;
  };
  const note = (t: string) => { pdf.room(14); pdf.text(t, L, { size: 9, color: '#555555' }); pdf.y += 13; };

  pdf.y += 10;
  pdf.text(cut(storeName, 42), L, { size: 20, bold: true }); pdf.y += 22;
  pdf.text(`Relatório de vendas · ${date}`, L, { size: 12, color: '#555555' }); pdf.y += 20;

  pdf.box(70, '#f3f0ea');
  const cols: [string, string][] = [
    r.marmitas ? ['Marmitas vendidas', String(r.marmitas)] : ['Itens vendidos', String(r.units)],
    ['Valor bruto', brl(r.gross)], ['Valor líquido', brl(r.net)],
  ];
  pdf.y += 24; cols.forEach(([l], i) => pdf.text(l, L + 16 + i * 166, { size: 10, color: '#555555' }));
  pdf.y += 26; cols.forEach(([, v], i) => pdf.text(v, L + 16 + i * 166, { size: 19, bold: true }));
  pdf.y += 28;

  title('Quantidade vendida');
  row('Item', 'Total', { mid: 'Qtd.', bold: true });
  for (const i of r.items) row(cut(i.name, 52), brl(i.total), { mid: String(i.qty) });

  title('Valores');
  if (r.delivery || r.discount) {
    row('Itens', brl(r.gross - r.delivery + r.discount));
    if (r.delivery) row('Entrega paga pelos clientes', brl(r.delivery));
    if (r.discount) row('Descontos', brl(-r.discount));
  }
  row('Valor bruto', brl(r.gross), { bold: true });
  row('Comissão do PaPum', brl(-r.commission));
  if (r.courier) row('Entregador PaPum', brl(-r.courier));
  row('Valor líquido', brl(r.net), { bold: true });
  if (r.online) note('O líquido ainda não desconta a taxa do Mercado Pago sobre Pix e cartão.');
  if (r.payments.some(p => p.label === 'Dinheiro')) note('A comissão dos pedidos em dinheiro é cobrada na mensalidade.');

  title('Formas de pagamento');
  for (const p of r.payments) row(p.label, brl(p.total), { mid: `${p.orders}` });

  title('Pedidos');
  row('Vendidos', String(r.orders));
  row('Cancelados (fora dos valores)', String(r.cancelled));
  if (r.running) { row('Ainda em andamento', String(r.running)); note('Há pedidos em andamento: os valores deste dia ainda podem mudar.'); }
  pdf.y += 8;
  note(`Gerado pelo PaPum em ${new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`);
  return pdf.blob();
}

/** O mesmo resumo, no formato do papel de cupom. */
export function daySlip(r: DayReport, storeName: string, day: string): DaySlip {
  const times = (n: number, s: string) => `${n}x ${s}`;
  const notes = [
    r.online ? 'O líquido ainda não desconta a taxa do Mercado Pago sobre Pix e cartão.' : '',
    r.payments.some(p => p.label === 'Dinheiro') ? 'A comissão dos pedidos em dinheiro é cobrada na mensalidade.' : '',
  ].filter(Boolean);
  return {
    storeName,
    date: new Date(`${day}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }),
    headline: r.marmitas ? ['Marmitas vendidas', String(r.marmitas)] : ['Itens vendidos', String(r.units)],
    sections: [
      { title: 'Quantidade vendida', rows: r.items.map(i => [times(i.qty, i.name), brl(i.total)]) },
      {
        title: 'Valores', notes, rows: [
          ...(r.delivery || r.discount ? [['Itens', brl(r.gross - r.delivery + r.discount)] as [string, string]] : []),
          ...(r.delivery ? [['Entrega dos clientes', brl(r.delivery)] as [string, string]] : []),
          ...(r.discount ? [['Descontos', brl(-r.discount)] as [string, string]] : []),
          ['BRUTO', brl(r.gross), true],
          ['Comissão do PaPum', brl(-r.commission)],
          ...(r.courier ? [['Entregador PaPum', brl(-r.courier)] as [string, string]] : []),
          ['LÍQUIDO', brl(r.net), true],
        ],
      },
      { title: 'Formas de pagamento', rows: r.payments.map(p => [`${p.label} (${p.orders})`, brl(p.total)]) },
      {
        title: 'Pedidos', notes: r.running ? ['Há pedidos em andamento: os valores ainda podem mudar.'] : [], rows: [
          ['Vendidos', String(r.orders)], ['Cancelados (fora dos valores)', String(r.cancelled)],
          ...(r.running ? [['Ainda em andamento', String(r.running)] as [string, string]] : []),
        ],
      },
    ],
  };
}

/** Busca o dia no banco. null = não houve venda nesse dia. */
async function loadDay(restaurantId: string, day: string): Promise<{ r: DayReport; name: string } | null> {
  const from = new Date(`${day}T00:00:00`), to = new Date(from);
  to.setDate(to.getDate() + 1);
  const [o, s, f] = await Promise.all([
    supabase.from('orders').select('*').eq('restaurant_id', restaurantId).neq('status', 'awaiting_payment')
      .gte('created_at', from.toISOString()).lt('created_at', to.toISOString()),
    supabase.from('restaurants').select('name').eq('id', restaurantId).maybeSingle(),
    supabase.from('app_settings').select('value').eq('key', 'courier_fee_total').maybeSingle(),
  ]);
  if (o.error) throw o.error;
  const orders = ((o.data ?? []) as Order[]).map(cleanOrder);
  if (!orders.some(isSale)) return null;
  // Corrida pedida até dois dias depois cobre pedido de perto da meia-noite.
  const d = await supabase.from('deliveries').select('order_id').eq('restaurant_id', restaurantId).eq('status', 'delivered')
    .gte('requested_at', from.toISOString()).lt('requested_at', new Date(to.getTime() + 2 * 86400000).toISOString());
  if (d.error) throw d.error;
  return { r: dayReport(orders, new Set((d.data ?? []).map(x => x.order_id as string)), Number(f.data?.value) || 8), name: (s.data?.name as string) ?? 'Loja' };
}

/** Baixa o PDF do dia. false = sem venda. */
export async function downloadDayReport(restaurantId: string, day: string): Promise<boolean> {
  const d = await loadDay(restaurantId, day);
  if (!d) return false;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(dayReportPdf(d.r, d.name, day));
  a.download = `vendas-${day}.pdf`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return true;
}

/** Extrato do dia: direto na impressora escolhida (programa) ou na janela já aberta do navegador. */
export async function printDaySlip(restaurantId: string, day: string, win: Window | null): Promise<PrintResult> {
  const app = desktop();
  if (!app && !win) return { ok: false, error: 'O navegador bloqueou a janela de impressão. Libere os pop-ups do PaPum.' };
  const conf = app ? await app.settings() : null;
  if (conf && !conf.printer) return { ok: false, error: 'Escolha a impressora em Configurações > Impressora.' };
  const d = await loadDay(restaurantId, day);
  if (!d) { win?.close(); return { ok: false, error: 'Nenhuma venda nesse dia.' }; }
  const html = daySlipHtml(daySlip(d.r, d.name, day), { sideMargin: conf?.sideMargin });
  if (app) return app.print({ html });
  const w = win!;
  w.document.write(html);
  w.document.close();
  w.onafterprint = () => w.close();
  setTimeout(() => { w.focus(); w.print(); }, 250);
  return { ok: true };
}
