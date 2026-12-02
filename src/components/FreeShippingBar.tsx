import { Bike, CheckCircle2 } from 'lucide-react';
import { shippingStatus, type ShippingRule } from '../helpers/freeShipping';

const brl = (n: number) => `R$ ${Number(n).toFixed(2).replace('.', ',')}`;

/** "Atinja R$ 20,00 e ganhe frete grátis" com o progresso do carrinho. */
export function FreeShippingBar({ rule, total, className = '' }: { rule: ShippingRule | null; total: number; className?: string }) {
  const s = shippingStatus(rule, total);
  if (!s.offers || s.min === 0) return null;

  return (
    <div role="status" className={`rounded-2xl px-3.5 py-3 ${s.free ? 'bg-[#e6f6ea]' : 'bg-[#fff3cc]'} ${className}`}>
      <p className={`flex items-center gap-2 text-[13px] font-semibold ${s.free ? 'text-[#1b7a3a]' : 'text-[#5c3d00]'}`}>
        {s.free ? <CheckCircle2 size={16} className="shrink-0" /> : <Bike size={16} className="shrink-0" />}
        {s.free
          ? <span>Você ganhou <b>frete grátis</b>!</span>
          : total > 0
            ? <span>Faltam <b>{brl(s.missing)}</b> para ganhar <b>frete grátis</b></span>
            : <span>Atinja <b>{brl(s.min)}</b> e ganhe <b>frete grátis</b></span>}
      </p>
      <div className="mt-2 h-2 rounded-full bg-white overflow-hidden" aria-hidden>
        <div className={`h-full rounded-full transition-[width] duration-300 ${s.free ? 'bg-[#2e9e4f]' : 'bg-[#d90b12]'}`} style={{ width: `${s.progress * 100}%` }} />
      </div>
    </div>
  );
}
