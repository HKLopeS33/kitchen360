import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

/** Itens mais vendidos da loja (id → unidades), últimos 60 dias. */
export function useBestSellers(restaurantId: string | null) {
  const [counts, setCounts] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    if (!restaurantId) return;
    let cancelled = false;
    void supabase.rpc('restaurant_best_sellers', { p_restaurant: restaurantId, p_days: 60 })
      .then(({ data, error }) => {
        if (cancelled || error || !Array.isArray(data)) return; // banco sem a função: sem selo
        setCounts(new Map(data.map((r: { menu_item_id: string; qty: number }) => [r.menu_item_id, Number(r.qty)])));
      });
    return () => { cancelled = true; };
  }, [restaurantId]);
  return counts;
}

/** "Me avise quando abrir" para o cliente logado. */
export function useStoreOpenAlert(restaurantId: string | null, userId: string | null) {
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!restaurantId || !userId) { setActive(false); return; }
    let cancelled = false;
    void supabase.from('store_open_alerts').select('restaurant_id')
      .eq('restaurant_id', restaurantId).eq('user_id', userId).maybeSingle()
      .then(({ data }) => { if (!cancelled) setActive(!!data); });
    return () => { cancelled = true; };
  }, [restaurantId, userId]);

  const set = useCallback(async (on: boolean) => {
    if (!restaurantId || !userId) return;
    setBusy(true);
    const { error } = on
      ? await supabase.from('store_open_alerts').upsert({ restaurant_id: restaurantId, user_id: userId })
      : await supabase.from('store_open_alerts').delete().eq('restaurant_id', restaurantId).eq('user_id', userId);
    setBusy(false);
    if (error) throw new Error(/store_open_alerts|schema cache|does not exist/i.test(error.message)
      ? 'O aviso de abertura ainda não está disponível.'
      : error.message);
    setActive(on);
  }, [restaurantId, userId]);

  return { active, busy, set };
}

/** Emoji da categoria (para itens sem foto). */
export function categoryEmoji(category: string, name = '') {
  const t = `${category} ${name}`.toLowerCase();
  const rules: [RegExp, string][] = [
    [/burg|hamb|x[ -]?(tudo|egg|bacon|salada|calabresa)|lanche|sandu/, '🍔'],
    [/pizza/, '🍕'],
    [/a[cç]a[ií]|sorvete|milk ?shake|gelad/, '🍨'],
    [/bebida|refri|suco|água|agua|drink|cerveja|refrigerante|caf[eé]/, '🥤'],
    [/sobremesa|doce|bolo|torta|brigadeiro|pudim/, '🍰'],
    [/batata|frita|por[cç][aã]o|petisco|salgad/, '🍟'],
    [/salada|fit|saud[aá]vel|integral|light/, '🥗'],
    [/marmita|prato|almo[cç]o|refei[cç]|executivo|feijoada|arroz/, '🍱'],
    [/sushi|japon|temaki/, '🍣'],
    [/frango|espetinho|churrasco|carne|grelhad/, '🍗'],
    [/p[aã]o|padaria|caf[eé] da manh/, '🥐'],
    [/rem[eé]dio|farm[aá]cia|medic|vitamina/, '💊'],
    [/cachorro|hot ?dog/, '🌭'],
    [/tapioca|crepe|panqueca/, '🥞'],
  ];
  return rules.find(([re]) => re.test(t))?.[1] ?? '🍽️';
}
