import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { ChevronDown } from 'lucide-react';
import { brl } from '../helpers/orderKind';

export interface Charge { id: string; amount: number; reason: string; created_at: string; cash_order_id?: string | null; cash_base?: number | null; kind?: string | null; counter_base?: number | null }

const isCashCharge = (c: Charge) => c.cash_base != null;
/** O que será cobrado: igual à conta da função create-subscription-payment (mínimo de R$ 1,00). */
export const billTotal = (fee: number, charges: Charge[]) =>
  Math.max(1, Math.round((Number(fee) + charges.reduce((t, c) => t + c.amount, 0)) * 100) / 100);

function Group({ title, hint, list }: { title: string; hint?: string; list: Charge[] }) {
  const [open, setOpen] = useState(false);
  if (!list.length) return null;
  const sum = list.reduce((t, c) => t + c.amount, 0);
  return (
    <div className="py-3">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="w-full flex items-start justify-between gap-3 text-left">
        <span className="min-w-0">
          <span className="font-semibold text-[#1a1a1a] flex items-center gap-1">{title} <ChevronDown size={15} className={`text-[#777] transition-transform ${open ? 'rotate-180' : ''}`} /></span>
          {hint && <span className="block text-[13px] text-[#666]">{hint}</span>}
        </span>
        <b className={`shrink-0 tabular-nums ${sum < 0 ? 'text-[#1b7a3a]' : 'text-[#1a1a1a]'}`}>{sum < 0 ? '− ' : ''}{brl(Math.abs(sum))}</b>
      </button>
      {open && (
        <ul className="mt-2 space-y-1 max-h-64 overflow-y-auto">
          {list.map(c => (
            <li key={c.id} className="text-[13px] text-[#666] flex justify-between gap-3">
              <span className="min-w-0">{new Date(c.created_at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} · {isCashCharge(c) ? c.reason.replace('Pedido em dinheiro ', 'Dinheiro ').replace('Pedido no cartão na entrega ', 'Cartão ') : c.reason}</span>
              <span className="shrink-0 tabular-nums">{c.amount < 0 ? '− ' : ''}{brl(Math.abs(c.amount))}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Próximo pagamento, com cada parte separada: mensalidade, chatbot, pedidos pagos na entrega, balcão, taxas e créditos. */
export function BillSummary({ fee, charges }: { fee: number; charges: Charge[] }) {
  const cash = charges.filter(isCashCharge);
  const sold = cash.reduce((t, c) => t + Number(c.cash_base), 0);
  const bot = charges.filter(c => !isCashCharge(c) && c.kind === 'chatbot');
  const counter = charges.filter(c => !isCashCharge(c) && c.kind === 'counter');
  const [free, setFree] = useState(0);
  useEffect(() => {
    void supabase.from('app_settings').select('value').eq('key', 'counter_free_orders').maybeSingle()
      .then(({ data }) => setFree(Number(data?.value) > 0 ? Number(data?.value) : 0));
  }, []);
  const counterSold = brl(counter.reduce((t, c) => t + Number(c.counter_base ?? 0), 0));
  const counterHint = `${counter.length} ${counter.length === 1 ? 'pedido' : 'pedidos'}${free > 0 ? ` acima dos ${free} grátis do mês` : ''}, ${counterSold} em vendas`;
  const rest = charges.filter(c => !isCashCharge(c) && c.kind !== 'chatbot' && c.kind !== 'counter');
  const total = billTotal(fee, charges);
  const raw = Math.round((Number(fee) + charges.reduce((t, c) => t + c.amount, 0)) * 100) / 100;
  return (
    <div className="text-sm">
      <div className="divide-y divide-gray-100">
        <div className="pb-3 flex items-start justify-between gap-3">
          <span><span className="block font-semibold text-[#1a1a1a]">Mensalidade</span><span className="block text-[13px] text-[#666]">30 dias de acesso</span></span>
          <b className="tabular-nums text-[#1a1a1a]">{brl(Number(fee))}</b>
        </div>
        {bot.length > 0 && (
          <div className="py-3 flex items-start justify-between gap-3">
            <span><span className="block font-semibold text-[#1a1a1a]">Chatbot WhatsApp</span><span className="block text-[13px] text-[#666]">Robô de atendimento · 30 dias</span></span>
            <b className="tabular-nums text-[#1a1a1a]">{brl(bot.reduce((t, c) => t + c.amount, 0))}</b>
          </div>
        )}
        <Group title="Comissão dos pedidos pagos na entrega" hint={`${cash.length} ${cash.length === 1 ? 'pedido entregue' : 'pedidos entregues'}, ${brl(sold)} em vendas`} list={cash} />
        <Group title="Pedidos lançados no balcão" hint={counterHint} list={counter} />
        <Group title="Outras taxas" list={rest.filter(c => c.amount >= 0)} />
        <Group title="Créditos" list={rest.filter(c => c.amount < 0)} />
      </div>
      <div className="pt-3 border-t-2 border-[#1a1a1a] flex items-baseline justify-between gap-3">
        <span className="font-bold text-[#1a1a1a]">Total</span>
        <b className="text-2xl font-black text-[#d90b12] tabular-nums">{brl(total)}</b>
      </div>
      {raw < 1 && <p className="text-[13px] text-[#666] mt-1">O pagamento mínimo é de R$ 1,00.</p>}
    </div>
  );
}
