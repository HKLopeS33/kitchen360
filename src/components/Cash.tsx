import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Banknote } from 'lucide-react';
import { supabase, type Restaurant } from '../lib/supabase';
import { translateError } from '../lib/errorMessages';
import type { Order } from '../helpers/useOrders';
import { pctLabel, useCashCommission } from './MercadoPagoConnect';
import { brl, changeDue, isCash, isCounter, noteOptions, parseMoney } from '../helpers/orderKind';

/** O que receber e quanto levar de troco, no pedido em dinheiro. */
export function CashBox({ order, client, className = '' }: { order: Order; client?: boolean; className?: string }) {
  if (!isCash(order) || isCounter(order) || order.status === 'cancelled') return null;
  if (order.payment_status === 'approved') return null;
  const change = changeDue(order);
  return (
    <div className={`rounded-xl bg-[#e6f6ea] text-[#14532d] px-3 py-2.5 flex items-start gap-2.5 text-[14px] ${className}`}>
      <Banknote size={18} className="mt-0.5 shrink-0" />
      <p className="min-w-0">
        <b className="block">{client ? 'Pague' : 'Receber'} {brl(order.total)} em dinheiro na entrega</b>
        {change > 0
          ? <>{client ? 'O entregador leva' : 'Levar'} {brl(change)} de troco, para {brl(Number(order.change_for))}</>
          : 'Não precisa de troco'}
      </p>
    </div>
  );
}

/** "Precisa de troco?" — value é o texto digitado; null = não precisa. */
export function ChangeField({ total, value, onChange, label = 'Precisa de troco?' }: {
  total: number; value: string | null; onChange: (v: string | null) => void; label?: string;
}) {
  const n = parseMoney(value ?? '');
  const bad = value !== null && value.trim() !== '' && !(n >= total);
  const pill = (on: boolean) => `h-10 px-4 rounded-full border text-sm font-bold ${on ? 'border-[#d90b12] bg-[#fff1f1] text-[#d90b12]' : 'border-gray-300 bg-white text-[#444]'}`;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-[#333] mr-1">{label}</span>
        <button type="button" aria-pressed={value === null} onClick={() => onChange(null)} className={pill(value === null)}>Não</button>
        <button type="button" aria-pressed={value !== null} onClick={() => onChange(value ?? '')} className={pill(value !== null)}>Sim</button>
      </div>
      {value !== null && (
        <div>
          <label htmlFor="change-for" className="block text-sm font-semibold text-[#333] mb-1.5">Troco para quanto?</label>
          <div className="flex flex-wrap items-center gap-2">
            <div className={`flex items-center gap-1.5 h-11 w-36 bg-white border rounded-xl px-3 ${bad ? 'border-red-400' : 'border-gray-300 focus-within:border-[#d90b12]'}`}>
              <span className="text-sm text-[#666]">R$</span>
              <input id="change-for" inputMode="decimal" autoComplete="off" value={value} placeholder="100,00"
                onChange={e => onChange(e.target.value.replace(/[^0-9.,]/g, '').slice(0, 9))}
                className="flex-1 min-w-0 text-sm font-semibold outline-none bg-transparent" />
            </div>
            {noteOptions(total).map(v => (
              <button key={v} type="button" onClick={() => onChange(String(v))} className="h-11 px-3 rounded-xl border border-gray-300 bg-white text-sm font-bold text-[#444]">R$ {v}</button>
            ))}
          </div>
          <p className={`text-[13px] mt-1.5 ${bad ? 'text-red-600 font-semibold' : 'text-[#666]'}`} aria-live="polite">
            {bad ? `O valor precisa ser maior que ${brl(total)}.`
              : n > total ? `Troco: ${brl(n - total)}` : 'Digite com quanto vai pagar.'}
          </p>
        </div>
      )}
    </div>
  );
}

/** Texto do campo → valor para o banco. undefined = preenchimento inválido. */
export function readChange(value: string | null, total: number): number | null | undefined {
  if (value === null) return null;
  const n = parseMoney(value);
  return n > total ? n : n === total ? null : undefined;
}

/** Configurações da loja: liga e desliga o dinheiro (só aparece se o admin liberou). */
export function CashSettingsCard({ restaurant, onChanged }: { restaurant: Restaurant; onChanged: () => void }) {
  const [on, setOn] = useState(!!restaurant.cash_enabled);
  const [busy, setBusy] = useState(false);
  const pct = useCashCommission();
  useEffect(() => { setOn(!!restaurant.cash_enabled); }, [restaurant.cash_enabled]);
  // Vindo do aviso "Pagamento em dinheiro liberado".
  useEffect(() => { if (window.location.hash === '#dinheiro') document.getElementById('dinheiro')?.scrollIntoView({ block: 'start' }); }, []);
  if (!restaurant.cash_allowed) return null;

  async function toggle() {
    if (!on && pct > 0 && !confirm(`Receber em dinheiro? Cada pedido em dinheiro entregue tem comissão de ${pctLabel(pct)}, cobrada junto com a mensalidade.`)) return;
    setBusy(true);
    const { data, error } = await supabase.from('restaurants').update({ cash_enabled: !on }).eq('id', restaurant.id).select('cash_enabled').maybeSingle();
    setBusy(false);
    if (error) { toast.error(translateError(error)); return; }
    const now = !!(data as { cash_enabled?: boolean } | null)?.cash_enabled;
    setOn(now);
    if (now === on) toast.error('O pagamento em dinheiro não está liberado para sua loja.');
    else toast.success(now ? 'Sua loja agora aceita dinheiro.' : 'Sua loja não aceita mais dinheiro.');
    onChanged();
  }

  return (
    <section id="dinheiro" className="scroll-mt-20 bg-white rounded-2xl shadow-sm p-5">
      <button type="button" role="switch" aria-checked={on} onClick={() => void toggle()} disabled={busy} className="w-full flex items-center gap-3 text-left disabled:opacity-60">
        <Banknote size={20} className="text-[#e8590c] shrink-0" />
        <span className="flex-1 min-w-0">
          <span className="block font-bold text-[#1a1a1a]">Receber em dinheiro</span>
          <span className="block text-[13px] text-[#666]">{on ? 'O cliente pode pagar em dinheiro na entrega e pedir troco.' : 'Desligado: só Pix e cartão.'}</span>
        </span>
        <span className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${on ? 'bg-[#1b7a3a]' : 'bg-gray-300'}`}>
          <span className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
        </span>
      </button>
      <ul className="mt-3 pt-3 border-t border-gray-100 text-[13px] text-[#555] space-y-1 list-disc pl-5">
          {pct > 0 && <li>Comissão de <b>{pctLabel(pct)}</b> sobre cada pedido em dinheiro entregue, cobrada junto com a mensalidade. A taxa de entrega não entra na conta.</li>}
          <li>O pedido chega sem estar pago. O pagamento é recebido na entrega.</li>
          <li>A entrega é feita pela loja ou pelo entregador dela, não pelo Entregador PaPum.</li>
          <li>O tempo para aceitar e a taxa por atraso são os mesmos dos outros pedidos.</li>
      </ul>
    </section>
  );
}
