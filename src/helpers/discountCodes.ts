import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { translateError } from '../lib/errorMessages';

/** Cupom com código (ex.: PAPUM10), criado no painel admin. O banco confere tudo de novo no pedido. */
export interface DiscountCode {
  id: string; code: string; percent: number; max_discount: number; min_order: number;
  restaurant_id: string | null; restaurant_name: string | null; first_order_only: boolean;
  uses_total: number | null; per_client: number; ends_at: string | null; active: boolean;
  used: number; cost: number;
}
export type DiscountCodeInput = Omit<DiscountCode, 'id' | 'restaurant_name' | 'used' | 'cost'>;

const notReady = (m: string) => /discount_code|schema cache|could not find|does not exist/i.test(m);
export const cleanCode = (s: string) => s.normalize('NFD').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 20);

/* ── Carrinho ── */
export interface AppliedCode { code: string; percent: number; max: number; min: number }

export async function checkCode(code: string, restaurantId: string, subtotal: number): Promise<AppliedCode> {
  const { data, error } = await supabase.rpc('check_discount_code', { p_code: code, p_restaurant: restaurantId, p_subtotal: subtotal });
  if (error) throw new Error(notReady(error.message) ? 'Os cupons ainda não estão disponíveis.' : translateError(error));
  const r = data as { ok: boolean; error?: string; code: string; percent: number; max: number; min: number };
  if (!r?.ok) throw new Error(r?.error ?? 'Cupom não encontrado. Confira o código.');
  return { code: r.code, percent: Number(r.percent), max: Number(r.max), min: Number(r.min) };
}

/** Mesma conta do banco (centavos arredondados; sobra pelo menos R$ 1 a pagar). */
export function codeDiscount(c: AppliedCode | null, subtotal: number) {
  if (!c || subtotal < c.min) return 0;
  return Math.max(0, Math.min(Math.round(subtotal * c.percent + 1e-6) / 100, c.max, Math.round((subtotal - 1) * 100) / 100));
}

/* ── Painel admin ── */
export function useDiscountCodes() {
  const [codes, setCodes] = useState<DiscountCode[]>([]);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState('');

  const refetch = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_discount_codes');
    setMissing(!!error && notReady(error.message));
    setFailed(error && !notReady(error.message) ? translateError(error) : '');
    if (!error) setCodes(((data ?? []) as DiscountCode[]).map(c => ({
      ...c, percent: Number(c.percent), max_discount: Number(c.max_discount), min_order: Number(c.min_order), cost: Number(c.cost),
    })));
    setLoading(false);
  }, []);
  useEffect(() => { void refetch(); }, [refetch]);

  const save = async (v: DiscountCodeInput, id?: string) => {
    const { error } = id ? await supabase.from('discount_codes').update(v).eq('id', id) : await supabase.from('discount_codes').insert(v);
    if (error) throw new Error(/duplicate key/i.test(error.message) ? `Já existe um cupom com o código ${v.code}.` : translateError(error));
    await refetch();
  };
  const setActive = async (id: string, active: boolean) => {
    const { error } = await supabase.from('discount_codes').update({ active }).eq('id', id);
    if (error) throw new Error(translateError(error));
    await refetch();
  };
  const remove = async (id: string) => {
    const { error } = await supabase.from('discount_codes').delete().eq('id', id);
    if (error) throw new Error(/foreign key/i.test(error.message) ? 'Este cupom já entrou em um pedido. Desative em vez de apagar.' : translateError(error));
    await refetch();
  };
  return { codes, loading, missing, failed, save, setActive, remove, refetch };
}

/* ── Desconto automático de primeiro pedido ── */
export function useFirstOrderSettings() {
  const [value, setValue] = useState<{ percent: number; max: number } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void supabase.from('app_settings').select('key, value').in('key', ['first_order_percent', 'first_order_max']).then(({ data, error }) => {
      if (error) { setFailed(true); return; }
      const m = Object.fromEntries((data ?? []).map(r => [r.key, Number(r.value)]));
      setValue({ percent: m.first_order_percent ?? 10, max: m.first_order_max ?? 15 }); // padrões do banco
    });
  }, []);
  const save = async (percent: number, max: number) => {
    const updated_at = new Date().toISOString();
    const { error } = await supabase.from('app_settings').upsert([
      { key: 'first_order_percent', value: String(percent), updated_at },
      { key: 'first_order_max', value: String(max), updated_at },
    ]);
    if (error) throw new Error(translateError(error));
    setValue({ percent, max });
  };
  return { value, failed, save };
}
