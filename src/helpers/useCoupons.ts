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
  status: 'pending' | 'offered' | 'approved' | 'rejected' | 'declined' | 'finished';
  requested_at: string;
  decided_at: string | null;
  admin_note: string | null;
  origin?: 'store' | 'admin';
  /** Pontos percentuais do desconto pagos pelo PaPum (o resto é da loja). */
  platform_percent?: number | null;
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
    setCoupons(((data ?? []) as CouponRow[]).map(c => ({ ...c, percent: Number(c.percent), platform_percent: c.platform_percent == null ? Number(c.percent) : Number(c.platform_percent), item_price: c.item_price == null ? null : Number(c.item_price) })));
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

  /** Admin: oferece um cupom para a loja aceitar. */
  const offer = async (o: { restaurantId: string; menuItemId: string; percent: number; uses: number; platformPercent: number }) => {
    const { error } = await supabase.from('store_coupons').insert({
      restaurant_id: o.restaurantId, menu_item_id: o.menuItemId, origin: 'admin',
      percent: o.percent, uses_total: o.uses, platform_percent: o.platformPercent,
    });
    if (error) throw new Error(/origin|platform_percent/.test(error.message) ? 'Rode o arquivo supabase-cupom-oferta.sql no Supabase.' : error.message);
    await fetch();
  };

  /** Loja: aceita ou recusa a oferta. */
  const respond = async (id: string, accept: boolean) => {
    const { error } = await supabase.rpc('respond_coupon_offer', { p_coupon: id, p_accept: accept });
    if (error) throw new Error(error.message);
    await fetch();
  };

  /** Loja (ou admin): encerra o cupom antes de acabar. */
  const end = async (id: string) => {
    const { error } = await supabase.rpc('end_store_coupon', { p_coupon: id });
    if (error) throw new Error(/end_store_coupon/.test(error.message) ? 'Rode o arquivo supabase-cupom-encerrar.sql no Supabase.' : error.message);
    await fetch();
  };

  /** Admin: altera o cupom de item. true = a loja precisa aceitar de novo. */
  const edit = async (id: string, v: { percent: number; uses: number; platformPercent: number }) => {
    const { data, error } = await supabase.rpc('admin_edit_item_coupon', { p_coupon: id, p_percent: v.percent, p_uses: v.uses, p_platform: v.platformPercent });
    if (error) throw new Error(/admin_edit_item_coupon/.test(error.message) ? 'Rode o arquivo supabase-cupom-codigo.sql no Supabase.' : error.message);
    await fetch();
    return data === 'offered';
  };
  const adminEnd = async (id: string) => {
    const { error } = await supabase.rpc('admin_end_item_coupon', { p_coupon: id });
    if (error) throw new Error(/admin_end_item_coupon/.test(error.message) ? 'Rode o arquivo supabase-cupom-codigo.sql no Supabase.' : error.message);
    await fetch();
  };

  return { coupons, loading, missing, edit, adminEnd, request, decide, offer, respond, end, refetch: fetch };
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
  offered: { label: 'Aguardando a loja', cls: 'bg-[#e8f0ff] text-[#1e4fb5]' },
  approved: { label: 'Ativo', cls: 'bg-[#e6f6ea] text-[#1b7a3a]' },
  rejected: { label: 'Não aprovado', cls: 'bg-gray-100 text-[#555]' },
  declined: { label: 'Recusado pela loja', cls: 'bg-gray-100 text-[#555]' },
  finished: { label: 'Encerrado', cls: 'bg-gray-100 text-[#555]' },
};

/* ── Regras do cupom (painel admin) ── */
export interface CouponSettings { percent: number; uses: number; cooldownDays: number }
export const DEFAULT_COUPON_SETTINGS: CouponSettings = { percent: 20, uses: 5, cooldownDays: 30 };

export function useCouponSettings() {
  const [settings, setSettings] = useState<CouponSettings>(DEFAULT_COUPON_SETTINGS);
  const [loaded, setLoaded] = useState(false);

  const fetch = useCallback(async () => {
    const { data } = await supabase.from('app_settings').select('key, value')
      .in('key', ['coupon_percent', 'coupon_uses', 'coupon_cooldown_days']);
    const m = Object.fromEntries((data ?? []).map(r => [r.key, Number(r.value)]));
    setSettings({
      percent: m.coupon_percent > 0 ? m.coupon_percent : DEFAULT_COUPON_SETTINGS.percent,
      uses: m.coupon_uses > 0 ? m.coupon_uses : DEFAULT_COUPON_SETTINGS.uses,
      cooldownDays: m.coupon_cooldown_days >= 0 && data?.some(r => r.key === 'coupon_cooldown_days') ? m.coupon_cooldown_days : DEFAULT_COUPON_SETTINGS.cooldownDays,
    });
    setLoaded(true);
  }, []);
  useEffect(() => { void fetch(); }, [fetch]);

  const save = async (s: CouponSettings) => {
    const now = new Date().toISOString();
    const { error } = await supabase.from('app_settings').upsert([
      { key: 'coupon_percent', value: String(s.percent), updated_at: now },
      { key: 'coupon_uses', value: String(s.uses), updated_at: now },
      { key: 'coupon_cooldown_days', value: String(s.cooldownDays), updated_at: now },
    ]);
    if (error) throw new Error(error.message);
    setSettings(s);
  };

  return { settings, loaded, save };
}

export const pct = (n: number) => `${String(Number(n.toFixed(2))).replace('.', ',')}%`;

/** "PaPum paga tudo", "Loja paga tudo" ou "PaPum 10% · loja 10%". */
export function splitLabel(c: { percent: number; platform_percent?: number | null }) {
  const plat = c.platform_percent == null ? c.percent : c.platform_percent;
  if (plat >= c.percent) return 'PaPum paga tudo';
  if (plat <= 0) return 'Loja paga tudo';
  return `PaPum ${pct(plat)} · loja ${pct(c.percent - plat)}`;
}

export interface CouponDeal {
  id: string; restaurant_id: string; restaurant_name: string; restaurant_city: string; restaurant_state: string;
  item_name: string; image_url: string | null; percent: number; price: number; promo_price: number; remaining: number;
}

/** Cupons ativos de todas as lojas visíveis (para o carrossel do início). Só itens disponíveis hoje. */
export function useCouponDeals() {
  const [deals, setDeals] = useState<CouponDeal[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: stores } = await supabase.from('restaurants').select('id, name, city, state').eq('hidden_by_admin', false);
      const list = (stores ?? []) as { id: string; name: string; city: string; state: string }[];
      const per = await Promise.all(list.map(s =>
        supabase.rpc('active_coupons', { p_restaurant: s.id }).then(({ data }) => (Array.isArray(data) ? data as ActiveCoupon[] : []).map(c => ({ c, s })))));
      const found = per.flat().filter(x => x.c.remaining > 0);
      if (!found.length) { if (!cancelled) { setDeals([]); setLoading(false); } return; }
      const { data: items } = await supabase.from('menu_items').select('id, name, price, image_url, available')
        .in('id', found.map(x => x.c.menu_item_id));
      const byId = new Map((items ?? []).map((i: any) => [i.id, i]));
      const out: CouponDeal[] = [];
      for (const { c, s } of found) {
        const it: any = byId.get(c.menu_item_id);
        if (!it || !it.available) continue;
        const price = Number(it.price), percent = Number(c.percent);
        out.push({
          id: c.coupon_id, restaurant_id: s.id, restaurant_name: s.name, restaurant_city: s.city, restaurant_state: s.state,
          item_name: it.name, image_url: it.image_url, percent, price,
          promo_price: Math.round(price * (1 - percent / 100) * 100) / 100, remaining: c.remaining,
        });
      }
      out.sort((a, b) => b.percent - a.percent);
      if (!cancelled) { setDeals(out); setLoading(false); }
    })().catch(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);
  return { deals, loading };
}
