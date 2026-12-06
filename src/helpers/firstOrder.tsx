import { useEffect, useState } from 'react';
import { Gift } from 'lucide-react';
import { supabase } from '../lib/supabase';

export interface FirstOrderOffer { percent: number; max: number; }

/** Oferta de primeira compra para quem ainda não pediu (null = sem direito ou desligada). */
export function useFirstOrderOffer(userKey: string | null | undefined) {
  const [offer, setOffer] = useState<FirstOrderOffer | null>(null);
  useEffect(() => {
    let off = false;
    supabase.rpc('first_order_offer').then(({ data, error }) => {
      if (!off) setOffer(!error && data ? { percent: Number((data as any).percent), max: Number((data as any).max) } : null);
    });
    return () => { off = true; };
  }, [userKey]);
  return offer;
}

export function firstOrderDiscount(offer: FirstOrderOffer | null, total: number) {
  if (!offer) return 0;
  return Math.max(0, Math.min(Math.round(total * offer.percent) / 100, offer.max, total - 1));
}

const pct = (n: number) => String(n).replace('.', ',');

/** Faixa no início: convida a fazer o primeiro pedido. */
export function FirstOrderBanner({ userKey }: { userKey: string | null | undefined }) {
  const offer = useFirstOrderOffer(userKey);
  if (!offer) return null;
  return (
    <div className="mx-auto flex items-center gap-3 rounded-2xl bg-[#ffd000] text-[#1a1a1a] px-4 py-3 shadow-sm">
      <span className="w-10 h-10 rounded-full bg-white/70 flex items-center justify-center shrink-0"><Gift size={20} className="text-[#d90b12]" /></span>
      <p className="text-sm leading-snug">
        <b className="font-black">{pct(offer.percent)}% OFF no seu primeiro pedido!</b>{' '}
        <span className="text-[#5a4a00]">Desconto automático no carrinho, em qualquer loja (até R$ {offer.max.toFixed(2).replace('.', ',')}).</span>
      </p>
    </div>
  );
}
