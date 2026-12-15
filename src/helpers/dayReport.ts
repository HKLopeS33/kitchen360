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
  /** Soma das marmitas e dos outros itens, antes de desconto e entrega. */
  marmitaTotal: number; otherTotal: number;
}

/** Linhas de valores, iguais no PDF e no cupom. Desconto e entrega só aparecem quando houve. */
function valueRows(r: DayReport): [string, string, boolean?][] {
  const rows: [string, string, boolean?][] = [];
  if (r.marmitaTotal) rows.push(['Marmitas', brl(r.marmitaTotal)]);
  if (r.otherTotal) rows.push([r.marmitaTotal ? 'Outros itens' : 'Itens', brl(r.otherTotal)]);
  if (r.delivery) rows.push(['Entrega', brl(r.delivery)]);
  if (r.discount) rows.push(['Desconto', brl(-r.discount)]);
  return [...rows, ['Total dos pedidos', brl(r.gross), true]];
}

export function dayReport(all: Order[]): DayReport {
  const sales = all.filter(isSale);
  const items = new Map<string, { name: string; qty: number; total: number }>();
  const pays = new Map<string, { label: string; orders: number; total: number }>();
  let marmitas = 0, units = 0, marmitaTotal = 0, otherTotal = 0, gross = 0, delivery = 0;
  for (const o of sales) {
    for (const i of o.items) {
      const q = Number(i.quantity) || 1, t = q * (Number(i.price) || 0);
      const cur = items.get(i.name) ?? { name: i.name, qty: 0, total: 0 };
      cur.qty += q; cur.total += t; items.set(i.name, cur);
      units += q;
      if (/marmit/i.test(`${i.name} ${i.category ?? ''}`)) { marmitas += q; marmitaTotal += t; } else otherTotal += t;
    }
    const total = Number(o.total) || 0;
    const label = methodLabel(o);
    const p = pays.get(label) ?? { label, orders: 0, total: 0 };
    p.orders += 1; p.total += total; pays.set(label, p);
    gross += total; delivery += Number(o.delivery_fee) || 0;
  }
  return {
    orders: sales.length, cancelled: all.filter(o => o.status === 'cancelled').length, running: sales.filter(o => o.status !== 'delivered').length,
    marmitas, units,
    items: [...items.values()].sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name)),
    payments: [...pays.values()].sort((a, b) => b.total - a.total),
    gross: cents(gross), delivery: cents(delivery), discount: cents(Math.max(0, marmitaTotal + otherTotal + delivery - gross)),
    marmitaTotal: cents(marmitaTotal), otherTotal: cents(otherTotal),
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
    ['Pedidos', String(r.orders)], ['Total', brl(r.gross)],
  ];
  pdf.y += 24; cols.forEach(([l], i) => pdf.text(l, L + 16 + i * 166, { size: 10, color: '#555555' }));
  pdf.y += 26; cols.forEach(([, v], i) => pdf.text(v, L + 16 + i * 166, { size: 19, bold: true }));
  pdf.y += 28;

  title('Quantidade vendida');
  row('Item', 'Total', { mid: 'Qtd.', bold: true });
  for (const i of r.items) row(cut(i.name, 52), brl(i.total), { mid: String(i.qty) });

  title('Valores');
  for (const [l, v, bold] of valueRows(r)) row(l, v, { bold });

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
  return {
    storeName,
    date: new Date(`${day}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }),
    headline: r.marmitas ? ['Marmitas vendidas', String(r.marmitas)] : ['Itens vendidos', String(r.units)],
    sections: [
      { title: 'Quantidade vendida', rows: r.items.map(i => [times(i.qty, i.name), brl(i.total)]) },
      { title: 'Valores', rows: valueRows(r) },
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
  const [o, s] = await Promise.all([
    supabase.from('orders').select('*').eq('restaurant_id', restaurantId).neq('status', 'awaiting_payment')
      .gte('created_at', from.toISOString()).lt('created_at', to.toISOString()),
    supabase.from('restaurants').select('name').eq('id', restaurantId).maybeSingle(),
  ]);
  if (o.error) throw o.error;
  const orders = ((o.data ?? []) as Order[]).map(cleanOrder);
  if (!orders.some(isSale)) return null;
  return { r: dayReport(orders), name: (s.data?.name as string) ?? 'Loja' };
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
