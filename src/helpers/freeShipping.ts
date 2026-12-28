import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

/** Regra de frete da loja. min vazio/0 = grátis em todo pedido. */
export type ShippingRule = { free_shipping?: boolean | null; free_shipping_min?: number | null; cash_allowed?: boolean; cash_enabled?: boolean; card_delivery_enabled?: boolean };

const brl = (n: number) => `R$ ${Number(n).toFixed(2).replace('.', ',')}`;
const cents = (n: number) => Math.round(Number(n) * 100);

/** Situação do frete para um valor de carrinho (conta em centavos). */
export function shippingStatus(r: ShippingRule | null | undefined, total: number) {
  const offers = !!r?.free_shipping;
  const min = Math.max(0, Number(r?.free_shipping_min) || 0);
  const missing = offers ? Math.max(0, cents(min) - cents(total)) / 100 : 0;
  return {
    offers,
    min,
    missing,
    free: offers && missing === 0,
    progress: min > 0 ? Math.min(1, total / min) : 1,
  };
}

/** "Frete grátis" ou "Frete grátis acima de R$ 20,00" (null se a loja não oferece). */
export function shippingLabel(r: ShippingRule): string | null {
  if (!r.free_shipping) return null;
  const min = Number(r.free_shipping_min) || 0;
  return min > 0 ? `Frete grátis a partir de ${brl(min)}` : 'Frete grátis';
}

/** Regra de frete da loja do carrinho. */
export function useShippingRule(restaurantId: string | null) {
  const [rule, setRule] = useState<ShippingRule | null>(null);
  useEffect(() => {
    setRule(null);
    if (!restaurantId) return;
    let cancelled = false;
    // select('*') funciona mesmo antes de a coluna nova existir no banco.
    void supabase.from('restaurants').select('*').eq('id', restaurantId).maybeSingle()
      .then(({ data }) => { if (!cancelled) setRule(data ?? null); });
    return () => { cancelled = true; };
  }, [restaurantId]);
  return rule;
}
