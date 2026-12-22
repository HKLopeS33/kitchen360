import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase, type Restaurant } from '../lib/supabase';
import { sameCity, type City } from './useCity';

/** Lojas da cidade escolhida (sem diferenciar maiúsculas/acentos no nome da cidade). */
export function useRestaurants(city: City) {
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const fetchRestaurants = useCallback(async () => {
    setIsLoading(true);
    const { data } = await supabase
      .from('restaurants')
      .select('*')
      .eq('state', city.state.toUpperCase())
      .order('name');
    // Lojas ocultadas pelo admin não aparecem para os clientes.
    setRestaurants((data ?? []).filter(r => !r.hidden_by_admin && sameCity(r, city)));
    setIsLoading(false);
  }, [city.city, city.state]);

  useEffect(() => {
    fetchRestaurants();
  }, [fetchRestaurants]);

  return { restaurants, isLoading, refetch: fetchRestaurants };
}

export function useMyRestaurant(ownerId: string | null) {
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadedOnce = useRef(false);
  const [retry, setRetry] = useState(0);
  const fetch = useCallback(async () => {
    if (!ownerId) { setIsLoading(false); return; }
    // Atualizações em segundo plano não mostram o "carregando" de novo.
    if (!loadedOnce.current) setIsLoading(true);
    const { data, error } = await supabase
      .from('restaurants')
      .select('*')
      .eq('owner_id', ownerId)
      .maybeSingle();
    // Falha de conexão na abertura: segue "carregando" e tenta de novo,
    // em vez de mostrar "Cadastre seu estabelecimento" para quem já tem loja.
    if (error && !loadedOnce.current) { setTimeout(() => setRetry(n => n + 1), 3000); return; }
    if (!error) setRestaurant(data ?? null);
    loadedOnce.current = true;
    setIsLoading(false);
  }, [ownerId]);

  useEffect(() => { fetch(); }, [fetch, retry]);

  const createRestaurant = async (values: Omit<Restaurant, 'id' | 'owner_id' | 'created_at' | 'city' | 'state'> & { city?: string; state?: string }) => {
    if (!ownerId) throw new Error('Usuário não autenticado');
    const { data, error } = await supabase
      .from('restaurants')
      .insert({ ...values, owner_id: ownerId, city: values.city || 'Floresta', state: (values.state || 'PE').toUpperCase() })
      .select()
      .single();
    if (error) throw new Error(error.message);
    setRestaurant(data);
    return data;
  };

  const updateRestaurant = async (values: Partial<Restaurant>) => {
    if (!restaurant) throw new Error('Restaurante não encontrado');
    const { data, error } = await supabase
      .from('restaurants')
      .update(values)
      .eq('id', restaurant.id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    setRestaurant(data);
    return data;
  };

  const toggleOpenToday = async (isOpen: boolean) => {
    return updateRestaurant({ is_open_today: isOpen });
  };

  return { restaurant, isLoading, createRestaurant, updateRestaurant, toggleOpenToday, refetch: fetch };
}

// ---------------------------------------------------------------------
// Hooks de administração (perfil "admin"/superusuário): listar todos os
// restaurantes como assinantes, gerenciar status da assinatura e o valor
// global da mensalidade cobrada de todos.
// ---------------------------------------------------------------------

export function useAdminSubscriptions() {
  const [restaurants, setRestaurants] = useState<(Restaurant & { owner_email?: string; owner_name?: string })[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const fetchAll = useCallback(async () => {
    setIsLoading(true);
    const { data: rests } = await supabase
      .from('restaurants')
      .select('*')
      .order('created_at', { ascending: false });

    const ownerIds = Array.from(new Set((rests ?? []).map(r => r.owner_id)));
    let profilesMap: Record<string, { name: string; email: string }> = {};
    if (ownerIds.length) {
      const { data: profiles } = await supabase
        .from('profiles')
        .select('id, name, email')
        .in('id', ownerIds);
      profilesMap = Object.fromEntries((profiles ?? []).map(p => [p.id, { name: p.name, email: p.email }]));
    }

    setRestaurants((rests ?? []).map(r => ({
      ...r,
      owner_name: profilesMap[r.owner_id]?.name,
      owner_email: profilesMap[r.owner_id]?.email,
    })));
    setIsLoading(false);
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const updateSubscription = async (
    restaurantId: string,
    values: Partial<Pick<Restaurant, 'subscription_status' | 'subscription_active_until' | 'trial_ends_at'>>
  ) => {
    const { data, error } = await supabase
      .from('restaurants')
      .update(values)
      .eq('id', restaurantId)
      .select()
      .single();
    if (error) throw new Error(error.message);
    setRestaurants(rs => rs.map(r => r.id === restaurantId ? { ...r, ...data } : r));
    return data;
  };

  /** Marca como pago: define active + estende o acesso por 30 dias a partir de hoje (ou da data de expiração atual, se ainda no futuro). */
  const registerPayment = async (restaurant: Restaurant) => {
    const base = restaurant.subscription_active_until && new Date(restaurant.subscription_active_until) > new Date()
      ? new Date(restaurant.subscription_active_until)
      : new Date();
    base.setDate(base.getDate() + 30);
    return updateSubscription(restaurant.id, {
      subscription_status: 'active',
      subscription_active_until: base.toISOString(),
    });
  };

  /** Oculta/mostra a loja no app (lista, promoções e novos pedidos). */
  const setHidden = async (restaurantId: string, hidden: boolean) => {
    const { data, error } = await supabase
      .from('restaurants')
      .update({ hidden_by_admin: hidden })
      .eq('id', restaurantId)
      .select()
      .single();
    if (error) throw new Error(error.message);
    if (!!data?.hidden_by_admin !== hidden) throw new Error('Rode o SQL supabase-hide-restaurants.sql antes de ocultar lojas.');
    setRestaurants(rs => rs.map(r => r.id === restaurantId ? { ...r, ...data } : r));
  };

  const suspend = (restaurantId: string) => updateSubscription(restaurantId, { subscription_status: 'suspended' });
  const reactivate = (restaurantId: string) => updateSubscription(restaurantId, { subscription_status: 'active' });

  /** Destaca a loja por N dias (0 = remove o destaque). */
  const setFeatured = async (restaurantId: string, days: number) => {
    const until = days > 0 ? new Date(Date.now() + days * 86400000).toISOString() : null;
    const { data, error } = await supabase
      .from('restaurants')
      .update({ featured_until: until })
      .eq('id', restaurantId)
      .select()
      .single();
    if (error) throw new Error(/featured_until/.test(error.message) ? 'Rode o SQL supabase-reviews-admin.sql antes de destacar lojas.' : error.message);
    setRestaurants(rs => rs.map(r => r.id === restaurantId ? { ...r, ...data } : r));
  };

  return { restaurants, isLoading, refetch: fetchAll, registerPayment, suspend, reactivate, updateSubscription, setHidden, setFeatured };
}

export function useMonthlyFee() {
  const [fee, setFee] = useState<number>(49);
  const [isLoading, setIsLoading] = useState(true);

  const fetchFee = useCallback(async () => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase.from('app_settings').select('value').eq('key', 'monthly_fee').maybeSingle();
      if (!error && data?.value) setFee(Number(data.value));
    } catch { /* tabela ainda não criada — mantém valor padrão */ }
    setIsLoading(false);
  }, []);

  useEffect(() => { fetchFee(); }, [fetchFee]);

  const updateFee = async (value: number) => {
    const { error } = await supabase
      .from('app_settings')
      .upsert({ key: 'monthly_fee', value: String(value), updated_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
    setFee(value);
  };

  return { fee, isLoading, updateFee, refetch: fetchFee };
}
