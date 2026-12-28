import type { Order } from './useOrders';
import { METHOD_LABEL, changeDue, counterAddress, isCardOnDelivery, isCash, isCounter, paysOnDelivery } from './orderKind';

/* Comanda de 80 mm, igual no programa de Windows e no navegador.
   Tudo em preto puro: impressora térmica não imprime cinza. */

export interface ReceiptInfo { storeName?: string; phone?: string | null; courier?: string | null; sideMargin?: number; width?: number; ruler?: boolean }

/* O papel tem 80 mm, mas a maioria das impressoras só imprime 72 mm de largura.
   A loja ajusta neste computador, olhando a régua da impressão de teste. */
const WIDTH_KEY = 'papum-print-width';
export const PRINT_WIDTHS = [80, 78, 76, 74, 72, 70, 68, 66, 64, 60, 56, 52, 48];
export function printWidth() {
  try { const n = Number(localStorage.getItem(WIDTH_KEY)); return PRINT_WIDTHS.includes(n) ? n : 72; } catch { return 72; }
}
export function savePrintWidth(n: number) { try { localStorage.setItem(WIDTH_KEY, String(n)); } catch { /* sem armazenamento */ } }

const RULER = `<div class="ruler">${Array.from({ length: 16 }, (_, i) => `<i style="left:${(i + 1) * 5}mm"></i>${i % 2 ? `<b style="left:${(i + 1) * 5}mm">${(i + 1) * 5}</b>` : ''}`).join('')}</div>`;

const esc = (t: unknown) => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const brl = (n: number) => `R$ ${Number(n).toFixed(2).replace('.', ',')}`;

export function formatPhone(p?: string | null) {
  let d = (p ?? '').replace(/\D/g, '');
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
  return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
    : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : (p ?? '').trim();
}

export function orderPayment(o: Pick<Order, 'payment_method' | 'payment_status' | 'source' | 'client_id' | 'client_email'>) {
  const m = METHOD_LABEL[o.payment_method ?? ''] ?? o.payment_method ?? '';
  if (o.payment_method === 'later') return o.payment_status === 'approved' ? 'PAGO' : 'RECEBER NA SAÍDA';
  return [m, o.payment_status === 'approved' ? 'PAGO' : paysOnDelivery(o) || isCounter(o) ? 'RECEBER' : ''].filter(Boolean).join(' - ');
}

/** Papel, fonte e classes da comanda e do extrato do dia. side: margem já limitada por sideOf. */
const sideOf = (m?: number) => Math.min(8, Math.max(2, Number(m) || 2));
const receiptHead = (title: string, side: number, width: number) => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${title}</title><style>
@page{margin:0}
*{box-sizing:border-box;margin:0;padding:0}
html{width:80mm;background:#fff}body{width:${width}mm}
body{padding:2mm ${side}mm;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.35;color:#000;overflow-wrap:anywhere}
.c{text-align:center}.b{font-weight:700}
.store{font-size:16px;font-weight:700}
.num{font-size:26px;font-weight:900;line-height:1.2;margin:1.5mm 0 .5mm}
hr{border:0;border-top:1px dashed #000;margin:3mm 0}
h2{font-size:12px;font-weight:700;letter-spacing:.5px;margin-bottom:1.5mm}
.f{margin-bottom:1.8mm}.f:last-child{margin-bottom:0}.f small{display:block;font-size:11px}.f strong{display:block;font-size:15px;line-height:1.3}
.item{display:flex;gap:2mm;font-size:14px;font-weight:700}.q{flex:none}.n{flex:1;min-width:0}.p{flex:none;white-space:nowrap}
.place{font-size:22px;font-weight:900;line-height:1.2;margin-bottom:1.8mm}
.counter .item{font-size:17px}.counter .opt{font-size:15px}
.opt{padding-left:7mm;font-size:13px}.gap{height:2mm}
.row{display:flex;justify-content:space-between;gap:2mm;margin-bottom:1mm}
.total{font-size:20px;font-weight:900;margin:1.5mm 0}
.box{border:1px solid #000;padding:2mm;margin-top:2mm;font-weight:700}
.line{border-bottom:1px solid #000;height:8mm}
.ruler{position:relative;width:80mm;height:9mm;margin:0 0 2mm -${side}mm;border-top:1px solid #000}
.ruler i{position:absolute;top:0;height:3mm;border-right:1px solid #000}.ruler b{position:absolute;top:3.5mm;font-size:11px;transform:translateX(-100%);white-space:nowrap}
.item,.row,.f,.box{break-inside:avoid}
</style></head>`;

export function receiptHtml(o: Order, { storeName, phone, courier, sideMargin = 2, width = printWidth(), ruler }: ReceiptInfo = {}) {
  const side = sideOf(sideMargin);
  const items = o.items.map(i => `
    <div class="item"><span class="q">${i.quantity}x</span><span class="n">${esc(i.name)}</span><span class="p">${brl(i.price * i.quantity)}</span></div>
    ${(i.options ?? []).map(op => `<div class="opt">+ ${esc(op.name)}</div>`).join('')}
    ${i.note ? `<div class="opt b">OBS: ${esc(i.note)}</div>` : ''}`).join('<div class="gap"></div>');
  const subtotal = o.items.reduce((t, i) => t + i.price * i.quantity, 0);
  const fee = Number(o.delivery_fee ?? 0);
  const discount = subtotal + fee - Number(o.total);
  const row = (l: string, v: string, c = '') => `<div class="row ${c}"><span>${l}</span><span>${v}</span></div>`;
  const pay = orderPayment(o);
  const counter = isCounter(o), trip = counterAddress(o), due = o.payment_status !== 'approved', change = isCash(o) ? changeDue(o) : 0;
  const people = counter ? `
<div class="c place">${esc(trip ? 'Para viagem' : o.delivery_address || 'Balcão')}</div>
${o.client_name && o.client_name !== 'Cliente do balcão' ? `<div class="f"><small>Cliente</small><strong>${esc(o.client_name)}</strong></div>` : ''}
${trip ? `<div class="f"><small>Endereço</small><strong>${esc(trip)}</strong></div>` : ''}` : `
<div class="f"><small>Cliente</small><strong>${esc(o.client_name || 'Cliente')}</strong></div>
<div class="f"><small>Telefone</small><strong>${esc(formatPhone(phone)) || 'Não informado'}</strong></div>
<div class="f"><small>Endereço</small><strong>${esc(o.delivery_address || 'Não informado')}</strong></div>`;
  return `${receiptHead(`Pedido #${esc(o.order_number)}`, side, width)}<body${counter ? ' class="counter"' : ''}>${ruler ? `<div class="b">Qual é o último número que aparece na régua?</div>${RULER}` : ''}
<div class="c"><div class="store">${esc(storeName || 'PaPum')}</div><div class="num">PEDIDO #${esc(o.order_number)}</div><div>${new Date(o.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'America/Recife' })}</div></div>
<hr>
${people}
${o.notes ? `<div class="box">OBS: ${esc(o.notes)}</div>` : ''}
<hr>
<h2>ITENS</h2>${items}
<hr>
${fee > 0 || discount > 0.009 ? row('Subtotal', brl(subtotal)) : ''}${fee > 0 ? row('Entrega', brl(fee)) : ''}${discount > 0.009 ? row('Desconto', `- ${brl(discount)}`) : ''}
${row('TOTAL', brl(o.total), 'total')}
${pay ? row('Pagamento', esc(pay), 'b') : ''}
${change > 0 ? `<div class="box">${row('Troco para', brl(Number(o.change_for)))}${row(counter && !(trip && due) ? 'Troco' : 'Levar de troco', brl(change))}</div>` : isCash(o) && !counter ? row('Troco', 'Não precisa') : isCardOnDelivery(o) && due ? '<div class="box c">LEVAR A MAQUININHA</div>' : ''}
${counter && !trip ? '' : `<hr>
<div class="f"><small>Entregador</small>${courier ? `<strong>${esc(courier)}</strong>` : '<div class="line"></div>'}</div>`}
<hr><div class="c">papumdelivery.com.br</div>
</body></html>`;
}

/** Extrato do dia para a impressora de cupom. Cada linha vem pronta: [texto, valor]. */
export interface DaySlip {
  storeName: string; date: string; headline: [string, string];
  sections: { title: string; rows: [string, string, strong?: boolean][]; notes?: string[] }[];
}
export function daySlipHtml(d: DaySlip, { sideMargin, width = printWidth() }: Pick<ReceiptInfo, 'sideMargin' | 'width'> = {}) {
  const row = ([l, v, strong]: [string, string, boolean?]) => `<div class="row${strong ? ' b' : ''}" style="font-size:${strong ? 16 : 14}px"><span>${esc(l)}</span><span style="white-space:nowrap">${esc(v)}</span></div>`;
  return `${receiptHead('Extrato do dia', sideOf(sideMargin), width)}<body>
<div class="c"><div class="store">${esc(d.storeName)}</div><div class="num" style="font-size:22px">EXTRATO DO DIA</div><div class="b">${esc(d.date)}</div></div>
<hr>
<div class="c"><div>${esc(d.headline[0])}</div><div class="num">${esc(d.headline[1])}</div></div>
${d.sections.map(s => `<hr>
<h2>${esc(s.title.toUpperCase())}</h2>${s.rows.map(row).join('')}${(s.notes ?? []).map(n => `<div style="font-size:12px;margin-top:1mm">${esc(n)}</div>`).join('')}`).join('')}
<hr><div class="c">Impresso em ${esc(new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }))}<br>papumdelivery.com.br</div>
</body></html>`;
}
