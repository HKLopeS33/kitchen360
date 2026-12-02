import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

export interface CouponRow {
  id: string;
  restaurant_id: string;
  restaurant_name: string;
  menu_item_id: string;
  item_name: string | null;
  item_price: number | null;
  percent: number;
  uses_total: number;
  used: number;
  status: 'pending' | 'approved' | 'rejected' | 'finished';
  requested_at: string;
  decided_at: string | null;
  admin_note: string | null;
}

export interface ActiveCoupon { coupon_id: string; menu_item_id: string; percent: number; remaining: number }

const missingMsg = 'Para usar cupons, rode o arquivo supabase-coupons.sql no Supabase.';
const isMissing = (m: string) => /store_coupons|coupon_overview|active_coupons|schema cache|does not exist|Could not find/i.test(m);

/** Cupons da loja (dono) ou de todas as lojas (admin, restaurantId = null). */
export function useCoupons(restaurantId: string | null, all = false) {
  const [coupons, setCoupons] = useState<CouponRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);

  const fetch = useCallback(async () => {
    if (!all && !restaurantId) return;
    const { data, error } = await supabase.rpc('coupon_overview', { p_restaurant: all ? null : restaurantId });
    if (error) setMissing(isMissing(error.message));
    setCoupons(((data ?? []) as CouponRow[]).map(c => ({ ...c, percent: Number(c.percent), item_price: c.item_price == null ? null : Number(c.item_price) })));
    setLoading(false);
  }, [restaurantId, all]);

  useEffect(() => { void fetch(); }, [fetch]);

  const request = async (menuItemId: string) => {
    if (!restaurantId) return;
    const { error } = await supabase.from('store_coupons').insert({ restaurant_id: restaurantId, menu_item_id: menuItemId });
    if (error) throw new Error(isMissing(error.message) ? missingMsg : error.message);
    await fetch();
  };

  const decide = async (id: string, status: 'approved' | 'rejected', note = '') => {
    const { error } = await supabase.from('store_coupons')
      .update({ status, decided_at: new Date().toISOString(), admin_note: note.trim() || null }).eq('id', id);
    if (error) throw new Error(error.message);
    await fetch();
  };

  return { coupons, loading, missing, request, decide, refetch: fetch };
}

/** Cupons ativos da loja, por item (para o cardápio do cliente). */
export function useActiveCoupons(restaurantId: string | null) {
  const [byItem, setByItem] = useState<Record<string, ActiveCoupon>>({});
  useEffect(() => {
    if (!restaurantId) return;
    let cancelled = false;
    void supabase.rpc('active_coupons', { p_restaurant: restaurantId }).then(({ data, error }) => {
      if (cancelled || error || !Array.isArray(data)) return;
      const map: Record<string, ActiveCoupon> = {};
      for (const c of data as ActiveCoupon[]) if (c.remaining > 0) map[c.menu_item_id] = { ...c, percent: Number(c.percent) };
      setByItem(map);
    });
    return () => { cancelled = true; };
  }, [restaurantId]);
  return byItem;
}

export const COUPON_STATUS: Record<CouponRow['status'], { label: string; cls: string }> = {
  pending: { label: 'Aguardando aprovação', cls: 'bg-[#fff4d6] text-[#7a5300]' },
  approved: { label: 'Ativo', cls: 'bg-[#e6f6ea] text-[#1b7a3a]' },
  rejected: { label: 'Não aprovado', cls: 'bg-gray-100 text-[#555]' },
  finished: { label: 'Encerrado', cls: 'bg-gray-100 text-[#555]' },
};
