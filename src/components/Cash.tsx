import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Banknote, CreditCard } from 'lucide-react';
import { supabase, type Restaurant } from '../lib/supabase';
import { translateError } from '../lib/errorMessages';
import type { Order } from '../helpers/useOrders';
import { pctLabel, useCashCommission } from './MercadoPagoConnect';
import { brl, changeDue, isPickup, isCardOnDelivery, paysOnDelivery, noteOptions, parseMoney } from '../helpers/orderKind';

/** O que receber na entrega: dinheiro (com o troco a levar) ou cartão na maquininha. */
export function CashBox({ order, client, className = '' }: { order: Order; client?: boolean; className?: string }) {
  if (!paysOnDelivery(order) || isPickup(order) || order.status === 'cancelled') return null;
  if (order.payment_status === 'approved') return null;
  const change = changeDue(order), card = isCardOnDelivery(order), Icon = card ? CreditCard : Banknote;
  return (
    <div className={`rounded-xl bg-[#e6f6ea] text-[#14532d] px-3 py-2.5 flex items-start gap-2.5 text-[14px] ${className}`}>
      <Icon size={18} className="mt-0.5 shrink-0" />
      <p className="min-w-0">
        <b className="block">{client ? 'Pague' : 'Receber'} {brl(order.total)} {card ? 'no cartão' : 'em dinheiro'}, na entrega</b>
        {card ? (client ? 'O entregador leva a maquininha' : 'Levar a maquininha')
          : change > 0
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

type Way = 'cash_enabled' | 'card_delivery_enabled';
const WAYS = [
  { key: 'cash_enabled', Icon: Banknote, title: 'Receber em dinheiro', on: 'O cliente pode pagar em dinheiro na entrega e pedir troco.', off: 'Desligado.',
    ask: 'Receber em dinheiro?', yes: 'Sua loja agora aceita dinheiro.', no: 'Sua loja não aceita mais dinheiro.' },
  { key: 'card_delivery_enabled', Icon: CreditCard, title: 'Receber no cartão, na entrega', on: 'O cliente paga na maquininha. O entregador da loja precisa levar.', off: 'Desligado. Ligue se a sua loja tem maquininha.',
    ask: 'Receber no cartão, na entrega?', yes: 'Sua loja agora aceita cartão na entrega.', no: 'Sua loja não aceita mais cartão na entrega.' },
] as const;

/** Configurações da loja: liga e desliga o pagamento na entrega (só aparece se o admin liberou). */
export function CashSettingsCard({ restaurant, onChanged }: { restaurant: Restaurant; onChanged: () => void }) {
  const [on, setOn] = useState<Record<Way, boolean>>({ cash_enabled: !!restaurant.cash_enabled, card_delivery_enabled: !!restaurant.card_delivery_enabled });
  const [busy, setBusy] = useState(false);
  const pct = useCashCommission();
  useEffect(() => { setOn({ cash_enabled: !!restaurant.cash_enabled, card_delivery_enabled: !!restaurant.card_delivery_enabled }); }, [restaurant.cash_enabled, restaurant.card_delivery_enabled]);
  // Vindo do aviso "Pagamento na entrega liberado".
  useEffect(() => { if (window.location.hash === '#dinheiro') document.getElementById('dinheiro')?.scrollIntoView({ block: 'start' }); }, []);
  if (!restaurant.cash_allowed) return null;
  // Sem o SQL novo a coluna não existe: mostra só o dinheiro.
  const ways = WAYS.filter(w => w.key === 'cash_enabled' || restaurant.card_delivery_enabled !== undefined);

  async function toggle(w: (typeof WAYS)[number]) {
    const was = on[w.key];
    if (!was && pct > 0 && !confirm(`${w.ask} Cada pedido entregue tem comissão de ${pctLabel(pct)}, cobrada junto com a mensalidade.`)) return;
    setBusy(true);
    const { data, error } = await supabase.from('restaurants').update({ [w.key]: !was }).eq('id', restaurant.id).select(w.key).maybeSingle();
    setBusy(false);
    if (error) { toast.error(translateError(error)); return; }
    const now = !!(data as Partial<Record<Way, boolean>> | null)?.[w.key];
    setOn(o => ({ ...o, [w.key]: now }));
    if (now === was) toast.error('O pagamento na entrega não está liberado para sua loja.');
    else toast.success(now ? w.yes : w.no);
    onChanged();
  }

  return (
    <section id="dinheiro" className="scroll-mt-20 bg-white rounded-2xl shadow-sm p-5">
      <h2 className="font-bold text-[#1a1a1a]">Pagamento na entrega</h2>
      <div className="divide-y divide-gray-100">
        {ways.map(w => (
          <button key={w.key} type="button" role="switch" aria-checked={on[w.key]} onClick={() => void toggle(w)} disabled={busy} className="w-full py-3.5 flex items-center gap-3 text-left disabled:opacity-60">
            <w.Icon size={20} className="text-[#e8590c] shrink-0" />
            <span className="flex-1 min-w-0">
              <span className="block font-bold text-[#1a1a1a]">{w.title}</span>
              <span className="block text-[13px] text-[#666]">{on[w.key] ? w.on : w.off}</span>
            </span>
            <span className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${on[w.key] ? 'bg-[#1b7a3a]' : 'bg-gray-300'}`}>
              <span className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${on[w.key] ? 'translate-x-5' : ''}`} />
            </span>
          </button>
        ))}
      </div>
      <ul className="pt-3 border-t border-gray-100 text-[13px] text-[#555] space-y-1 list-disc pl-5">
          {pct > 0 && <li>Comissão de <b>{pctLabel(pct)}</b> sobre cada pedido pago na entrega, cobrada junto com a mensalidade. A taxa de entrega não entra na conta.</li>}
          <li>O pedido chega sem estar pago. O pagamento é recebido na entrega.</li>
          <li>A entrega é feita pela loja ou pelo entregador dela, não pelo Entregador PaPum.</li>
          <li>O tempo para aceitar e a taxa por atraso são os mesmos dos outros pedidos.</li>
      </ul>
    </section>
  );
}
