import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

export interface Review {
  id: string;
  order_id: string;
  restaurant_id: string;
  rating: number;
  comment: string | null;
  tags: string[];
  created_at: string;
}

export interface PublicReview {
  id: string;
  rating: number;
  comment: string | null;
  tags: string[];
  client_first_name: string;
  created_at: string;
}

export interface AdminReview extends PublicReview {
  admin_status: 'new' | 'checked';
  admin_note: string | null;
  restaurant_id: string;
  restaurant_name: string;
  client_name: string;
  order_id: string;
  order_number: number | null;
}

export const POSITIVE_TAGS = ['Chegou rápido', 'Comida quente', 'Muito saboroso', 'Bem embalado', 'Bom atendimento'];
export const NEGATIVE_TAGS = ['Demorou', 'Veio frio', 'Pedido errado', 'Faltou item', 'Embalagem ruim', 'Atendimento ruim'];

const missingSchema = (msg: string) => /reviews|schema cache|does not exist|Could not find/i.test(msg);

/** Avaliação do cliente para um pedido (e envio). */
export function useOrderReview(orderId: string | null) {
  const [review, setReview] = useState<Review | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [available, setAvailable] = useState(true);

  useEffect(() => {
    if (!orderId) return;
    let cancelled = false;
    void supabase.from('reviews').select('*').eq('order_id', orderId).maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error && missingSchema(error.message)) setAvailable(false);
        setReview((data as Review) ?? null);
        setLoaded(true);
      });
    return () => { cancelled = true; };
  }, [orderId]);

  const submit = async (rating: number, comment: string, tags: string[]) => {
    if (!orderId) return;
    const { data: u } = await supabase.auth.getUser();
    const { data, error } = await supabase.from('reviews')
      // A loja é preenchida pelo banco a partir do pedido.
      .insert({ order_id: orderId, client_id: u.user?.id, rating, comment: comment.trim() || null, tags })
      .select().single();
    if (error) {
      if (/duplicate|unique/i.test(error.message)) throw new Error('Este pedido já foi avaliado.');
      if (missingSchema(error.message)) throw new Error('As avaliações ainda não estão disponíveis.');
      throw new Error(error.message);
    }
    setReview(data as Review);
  };

  return { review, loaded, available, submit };
}

/** Avaliações públicas da loja. */
export function useRestaurantReviews(restaurantId: string | null, limit = 10) {
  const [reviews, setReviews] = useState<PublicReview[]>([]);
  useEffect(() => {
    if (!restaurantId) return;
    let cancelled = false;
    void supabase.rpc('restaurant_reviews', { p_restaurant: restaurantId, p_limit: limit })
      .then(({ data, error }) => { if (!cancelled && !error && Array.isArray(data)) setReviews(data as PublicReview[]); });
    return () => { cancelled = true; };
  }, [restaurantId, limit]);
  return reviews;
}

/** Avaliações para o admin. */
export function useAdminReviews(onlyLow: boolean) {
  const [reviews, setReviews] = useState<AdminReview[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetch = useCallback(async () => {
    setIsLoading(true);
    const { data, error } = await supabase.rpc('admin_reviews', { p_only_low: onlyLow, p_limit: 200 });
    setError(error ? (missingSchema(error.message) || /admin_reviews/.test(error.message) ? 'missing' : error.message) : null);
    setReviews((data as AdminReview[]) ?? []);
    setIsLoading(false);
  }, [onlyLow]);

  useEffect(() => { void fetch(); }, [fetch]);

  const markChecked = async (id: string, note: string) => {
    const { error } = await supabase.from('reviews').update({ admin_status: 'checked', admin_note: note.trim() || null }).eq('id', id);
    if (error) throw new Error(error.message);
    setReviews(rs => rs.map(r => r.id === id ? { ...r, admin_status: 'checked', admin_note: note.trim() || null } : r));
  };

  const remove = async (id: string) => {
    const { error } = await supabase.from('reviews').delete().eq('id', id);
    if (error) throw new Error(error.message);
    setReviews(rs => rs.filter(r => r.id !== id));
  };

  return { reviews, isLoading, error, refetch: fetch, markChecked, remove };
}

export interface PlatformOverview {
  orders: number; orders_prev: number; gmv: number; gmv_prev: number; commission: number;
  orders_today: number; active_stores: number; total_stores: number; new_clients: number; total_clients: number;
  cancelled: number; reviews: number; avg_rating: number | null; low_reviews_open: number;
  daily: { day: string; orders: number; gmv: number }[];
}

export interface StoreRank {
  restaurant_id: string; name: string; image_url: string | null; orders: number; revenue: number; cancelled: number;
  rating_avg: number | null; rating_count: number; low_reviews: number; last_order_at: string | null;
  featured_until: string | null; hidden_by_admin: boolean; is_open_today: boolean;
}

/** Números da plataforma e ranking das lojas (admin). */
export function useAdminOverview(days: number) {
  const [overview, setOverview] = useState<PlatformOverview | null>(null);
  const [ranking, setRanking] = useState<StoreRank[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    void Promise.all([
      supabase.rpc('admin_platform_overview', { p_days: days }),
      supabase.rpc('admin_store_ranking', { p_days: days }),
    ]).then(([o, r]) => {
      if (cancelled) return;
      setMissing(!!(o.error || r.error));
      setOverview((o.data as PlatformOverview) ?? null);
      setRanking((r.data as StoreRank[]) ?? []);
      setIsLoading(false);
    });
    return () => { cancelled = true; };
  }, [days]);

  return { overview, ranking, isLoading, missing };
}

export const isFeatured = (until?: string | null) => !!until && new Date(until).getTime() > Date.now();
export const ratingLabel = (n?: number | null) => n == null ? '' : Number(n).toFixed(1).replace('.', ',');
