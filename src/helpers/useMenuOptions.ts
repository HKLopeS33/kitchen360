import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

export interface MenuOption {
  id: string;
  group_id: string;
  name: string;
  price: number;
  available: boolean;
  sort_order: number;
}

export interface MenuOptionGroup {
  id: string;
  menu_item_id: string;
  name: string;
  min_select: number;
  max_select: number;
  sort_order: number;
  options: MenuOption[];
}

/** Grupo "Tamanho" (obrigatório, escolha 1, com 2 ou mais opções): o tamanho fica dentro do item. */
export function sizeGroupOf(groups?: MenuOptionGroup[]) {
  return groups?.find(g => /^tamanhos?$/i.test(g.name.trim()) && g.min_select === 1 && g.max_select === 1
    && g.options.filter(o => o.available).length >= 2);
}

const missing = (m: string) => /menu_option|schema cache|does not exist|Could not find/i.test(m);

/** Grupos de complementos de todos os itens da loja (por item). */
export function useMenuOptions(restaurantId: string | null) {
  const [byItem, setByItem] = useState<Record<string, MenuOptionGroup[]>>({});
  const [available, setAvailable] = useState(true);

  const fetch = useCallback(async () => {
    if (!restaurantId) return;
    const { data, error } = await supabase
      .from('menu_option_groups')
      .select('id, menu_item_id, name, min_select, max_select, sort_order, created_at, menu_options(id, group_id, name, price, available, sort_order, created_at)')
      .eq('restaurant_id', restaurantId)
      .order('sort_order').order('created_at');
    if (error) { if (missing(error.message)) setAvailable(false); return; }
    const map: Record<string, MenuOptionGroup[]> = {};
    for (const g of (data ?? []) as any[]) {
      const options = [...(g.menu_options ?? [])]
        .sort((a, b) => a.sort_order - b.sort_order || String(a.created_at).localeCompare(String(b.created_at)))
        .map((o: any) => ({ ...o, price: Number(o.price) }));
      (map[g.menu_item_id] ??= []).push({ ...g, options });
    }
    setByItem(map);
  }, [restaurantId]);

  useEffect(() => { void fetch(); }, [fetch]);

  return { byItem, available, refetch: fetch };
}

/* ── Edição pelo dono da loja ── */

const err = (e: { message: string } | null) => {
  if (!e) return;
  throw new Error(missing(e.message) ? 'Para usar complementos, rode o arquivo supabase-addons.sql no Supabase.' : e.message);
};

export async function createGroup(menuItemId: string, g: { name: string; min_select: number; max_select: number; sort_order: number }) {
  const { data, error } = await supabase.from('menu_option_groups')
    // restaurant_id é preenchido pelo banco a partir do item
    .insert({ menu_item_id: menuItemId, restaurant_id: '00000000-0000-0000-0000-000000000000', ...g })
    .select().single();
  err(error);
  return data as Omit<MenuOptionGroup, 'options'>;
}
export async function updateGroup(id: string, g: Partial<{ name: string; min_select: number; max_select: number; sort_order: number }>) {
  const { error } = await supabase.from('menu_option_groups').update(g).eq('id', id);
  err(error);
}
export async function deleteGroup(id: string) {
  const { error } = await supabase.from('menu_option_groups').delete().eq('id', id);
  err(error);
}
export async function createOption(groupId: string, o: { name: string; price: number; sort_order: number }) {
  const { data, error } = await supabase.from('menu_options')
    .insert({ group_id: groupId, restaurant_id: '00000000-0000-0000-0000-000000000000', available: true, ...o })
    .select().single();
  err(error);
  return { ...(data as MenuOption), price: Number((data as MenuOption).price) };
}
export async function updateOption(id: string, o: Partial<{ name: string; price: number; available: boolean; sort_order: number }>) {
  const { error } = await supabase.from('menu_options').update(o).eq('id', id);
  err(error);
}
export async function deleteOption(id: string) {
  const { error } = await supabase.from('menu_options').delete().eq('id', id);
  err(error);
}

/** Texto da regra do grupo: "Obrigatório · escolha 1", "Opcional · até 3". */
export function groupRule(g: Pick<MenuOptionGroup, 'min_select' | 'max_select'>) {
  if (g.min_select > 0) {
    return g.min_select === g.max_select
      ? `Obrigatório · escolha ${g.min_select}`
      : `Obrigatório · escolha de ${g.min_select} a ${g.max_select}`;
  }
  return g.max_select === 1 ? 'Opcional · escolha 1' : `Opcional · até ${g.max_select}`;
}
