import { useState, useEffect, useCallback } from 'react';
import { supabase, type MenuItem } from '../lib/supabase';

export function useMenuItems(restaurantId: string | null) {
  const [items, setItems] = useState<MenuItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const fetch = useCallback(async (silent = false) => {
    if (!restaurantId) { setIsLoading(false); return; }
    if (!silent) setIsLoading(true);
    // Ordem definida pela loja (sort_order); depois, ordem de cadastro.
    let { data, error } = await supabase
      .from('menu_items')
      .select('*')
      .eq('restaurant_id', restaurantId)
      .order('sort_order')
      .order('created_at');
    if (error) {
      // Banco ainda sem a coluna sort_order: ordem antiga.
      ({ data } = await supabase.from('menu_items').select('*').eq('restaurant_id', restaurantId).order('category').order('name'));
    }
    if (data || !silent) setItems(data ?? []);
    setIsLoading(false);
  }, [restaurantId]);

  useEffect(() => { fetch(); }, [fetch]);

  /** Busca de novo sem mostrar o carregamento (ex.: quantidade restante). */
  const refresh = useCallback(() => fetch(true), [fetch]);

  const createItem = async (values: Omit<MenuItem, 'id' | 'restaurant_id' | 'created_at'>) => {
    if (!restaurantId) throw new Error('Restaurante não encontrado');
    // Item novo vai para o fim da lista (só se o banco já tem a coluna sort_order).
    const hasSort = items.some(i => typeof i.sort_order === 'number');
    const sort = hasSort ? { sort_order: Math.max(0, ...items.map(i => i.sort_order ?? 0)) + 10 } : {};
    const { data, error } = await supabase
      .from('menu_items')
      .insert({ ...values, ...sort, restaurant_id: restaurantId })
      .select()
      .single();
    if (error) throw new Error(error.message);
    setItems(prev => [...prev, data]);
    return data;
  };

  const updateItem = async (id: string, values: Partial<MenuItem>) => {
    const { data, error } = await supabase
      .from('menu_items')
      .update(values)
      .eq('id', id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    setItems(prev => prev.map(i => i.id === id ? data : i));
    return data;
  };

  const deleteItem = async (id: string) => {
    const { error } = await supabase.from('menu_items').delete().eq('id', id);
    if (error) throw new Error(error.message);
    setItems(prev => prev.filter(i => i.id !== id));
  };

  /** Salva a nova ordem dos itens (lista completa, na ordem desejada). */
  const reorder = async (ordered: MenuItem[]) => {
    const prev = items;
    const next = ordered.map((it, i) => ({ ...it, sort_order: (i + 1) * 10 }));
    setItems(next);
    const changed = next.filter(n => prev.find(p => p.id === n.id)?.sort_order !== n.sort_order);
    const results = await Promise.all(changed.map(n =>
      supabase.from('menu_items').update({ sort_order: n.sort_order }).eq('id', n.id)));
    const failed = results.find(r => r.error);
    if (failed) {
      setItems(prev);
      throw new Error(/sort_order/.test(failed.error!.message)
        ? 'Para ordenar os itens, rode o arquivo supabase-store-page.sql no Supabase.'
        : failed.error!.message);
    }
  };

  const toggleAvailable = (id: string, available: boolean) => updateItem(id, { available });

  return { items, isLoading, createItem, updateItem, deleteItem, toggleAvailable, reorder, refetch: fetch, refresh };
}
