import { inTimeWindow } from '../components/MenuTools';
import { catalogWords } from '../lib/categories';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useState, useEffect, useRef } from 'react';
import { ChevronLeft, Clock, MapPin, Phone, Plus, Minus, Tag, Bell, BellRing, Flame, Moon, Share2, Star, Zap, Bike, MessageCircle, AtSign, Search, X, Gift } from 'lucide-react';
import { toast } from 'sonner';
import { supabase, type Restaurant, type MenuItem } from '../lib/supabase';
import { useCart } from '../helpers/useCart';
import { useAuth } from '../helpers/useAuth';
import { returnTo } from '../helpers/afterLogin';
import { STEP, track } from '../helpers/track';
import { useMenuItems } from '../helpers/useMenuItems';
import { useRestaurantPromotions, applyPromo } from '../helpers/usePromotions';
import { FloatingCart } from '../components/FloatingCart';
import { useBestSellers, useStoreOpenAlert, categoryEmoji } from '../helpers/useStorePage';
import { getPushState, enablePush } from '../helpers/webPush';
import { RatingBadge, Stars } from '../components/Stars';
import { useRestaurantReviews, isFeatured } from '../helpers/useReviews';
import { useCity, sameCity, cityLabel } from '../helpers/useCity';
import { sizeGroupOf, useMenuOptions } from '../helpers/useMenuOptions';
import { ItemSheet } from '../components/ItemSheet';
import { openLabel, useNow } from '../helpers/storeHours';
import { storeUrl } from '../helpers/siteUrl';
import { whatsappLink, instagramLink } from '../helpers/social';
import { useShowSocialButtons } from '../components/AdminSocialToggle';
import { shippingLabel } from '../helpers/freeShipping';
import { FreeShippingBar } from '../components/FreeShippingBar';
import { useActiveCoupons } from '../helpers/useCoupons';
import type { ChosenOption } from '../helpers/useCart';
import { useFirstOrderOffer } from '../helpers/firstOrder';

function formatTime(t: string) { return t?.slice(0, 5) ?? '--:--'; }
function formatPrice(p: number) { return `R$ ${Number(p).toFixed(2).replace('.', ',')}` ; }

const pct = (n: number) => String(n).replace('.', ',');
/** Texto sem acentos e em minúsculas, para a busca. */
const norm = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** "Marmita M (segunda)" → { base: "Marmita (segunda)", size: "M" }; sem tamanho → null. */
function sizeOf(name: string) {
  const m = name.trim().match(/^(.+?)\s+(PP|P|M|G|GG)(\s*\(.+\))?$/);
  return m ? { base: `${m[1]}${m[3] ?? ''}`.trim(), size: m[2] } : null;
}

function groupByCategory(items: MenuItem[]) {
  return items.reduce<Record<string, MenuItem[]>>((acc, item) => {
    if (!acc[item.category]) acc[item.category] = [];
    acc[item.category].push(item);
    return acc;
  }, {});
}

export function RestaurantMenu() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const showSocial = useShowSocialButtons();
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [loadingRestaurant, setLoadingRestaurant] = useState(true);

  const { items: rawMenuItems, isLoading: loadingMenu } = useMenuItems(id ?? null);
  const promotions = useRestaurantPromotions(id ?? null);
  // Cupom de lançamento (10% nas primeiras unidades), aplicado sobre o preço do item.
  const coupons = useActiveCoupons(id ?? null);
  // Itens já com o preço promocional e o cupom aplicados (o banco cobra o mesmo valor).
  const menuItems = rawMenuItems.map(i => {
    const it = applyPromo(i, promotions);
    const c = coupons[i.id];
    if (!c) return it;
    return {
      ...it,
      price: Math.round(Number(it.price) * (1 - c.percent / 100) * 100) / 100,
      original_price: it.original_price ?? Number(i.price),
      promo_badge: `Cupom -${String(c.percent).replace('.', ',')}%`,
    };
  });
  // Promoções sem item ligado (combos, avisos) aparecem como destaque no topo.
  const generalPromos = promotions.filter(p => !p.menu_item_id);
  const { items: cartItems, restaurantId, addItem, updateQty } = useCart();
  const { user, isLoading: authLoading } = useAuth();
  const isOwner = user?.role === 'restaurant_owner';
  const bestCounts = useBestSellers(id ?? null);
  const reviews = useRestaurantReviews(id ?? null, 10);
  const { city: myCity, setCity } = useCity();
  const now = useNow();
  const { byItem: optionGroups } = useMenuOptions(id ?? null);
  const [sheet, setSheet] = useState<{ item: MenuItem; preset?: string } | null>(null);
  const sheetItem = sheet?.item ?? null;
  const setSheetItem = (item: MenuItem | null, preset?: string) => setSheet(item && { item, preset });
  const hasOptions = (itemId: string) => !!optionGroups[itemId]?.some(g => g.options.some(o => o.available));
  const openAlert = useStoreOpenAlert(id ?? null, user?.role === 'client' ? user.id : null);
  // Desconto de 1º pedido (só aparece para quem ainda tem direito).
  const firstOffer = useFirstOrderOffer(user?.id ?? null);

  const toggleOpenAlert = async () => {
    if (!user) { returnTo(`/restaurantes/${id}`); navigate('/login'); return; }
    try {
      if (openAlert.active) { await openAlert.set(false); toast('Aviso cancelado.'); return; }
      await openAlert.set(true);
      // Pede permissão de notificação no celular (o toque no botão permite).
      try {
        const st = await getPushState();
        if (st === 'off') await enablePush();
      } catch { /* sem push: o aviso ainda aparece no sino do app */ }
      toast.success('Pronto! Vamos te avisar quando a loja abrir.');
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  useEffect(() => {
    if (!id) return;
    supabase.from('restaurants').select('*').eq('id', id).maybeSingle().then(({ data }) => {
      setRestaurant(data ?? null);
      setLoadingRestaurant(false);
    });
  }, [id]);

  // Total do item no carrinho (todas as combinações) e da linha simples (sem complementos).
  const getQty = (itemId: string) => cartItems.filter(c => c.item.id === itemId).reduce((t, c) => t + c.quantity, 0);
  const sizeQty = (itemId: string, optionId: string) => cartItems
    .filter(c => c.item.id === itemId && c.options?.some(o => o.id === optionId)).reduce((t, c) => t + c.quantity, 0);
  const plainQty = (itemId: string) => cartItems.find(c => c.key === itemId)?.quantity ?? 0;

  // Loja de outra cidade: o cliente não pode pedir (o banco também recusa).
  const otherCity = !!restaurant && !isOwner && user?.role !== 'admin' && !sameCity(restaurant, myCity);

  // Funil: abriu a loja (e se ela estava fechada ou é de outra cidade).
  useEffect(() => {
    if (!restaurant || authLoading) return;
    track(STEP.store, restaurant.id, { reason: otherCity ? 'outra_cidade' : openLabel(restaurant, new Date()).open ? undefined : 'loja_fechada' });
  }, [restaurant?.id, authLoading, otherCity]);

  const handleAdd = (item: MenuItem, extra?: { options?: ChosenOption[]; note?: string; quantity?: number }) => {
    if (otherCity) {
      toast.error(`Esta loja fica em ${cityLabel(restaurant)}. Só é possível pedir de lojas da sua cidade.`);
      return;
    }
    if (isOwner) {
      toast.error('Contas de estabelecimento não podem fazer pedidos. Use uma conta de cliente.');
      return;
    }
    if (restaurantId && restaurantId !== item.restaurant_id) {
      toast('Seu carrinho tem itens de outro restaurante. Deseja limpar e adicionar este?', {
        action: {
          label: 'Sim, trocar',
          onClick: () => { addItem(item, extra); track(STEP.item, item.restaurant_id); toast.success(`${item.name} adicionado!`); },
        },
      });
      return;
    }
    if (item.stock_left != null && getQty(item.id) + (extra?.quantity ?? 1) > item.stock_left) {
      toast.error(item.stock_left === 1 ? `Só resta 1 unidade de "${item.name}".` : `Só restam ${item.stock_left} unidades de "${item.name}".`);
      return;
    }
    addItem(item, extra);
    track(STEP.item, item.restaurant_id);
    toast.success(`${item.name} adicionado!`, { duration: 1500 });
  };

  const available = menuItems.filter(i => i.available && inTimeWindow(i));
  // Acabou a quantidade de hoje: continua na lista, em cinza, com "Esgotado".
  const isSoldOut = (i: MenuItem) => !i.available && !!i.sold_out && (!i.weekdays?.length || i.weekdays.includes(now.getDay()));
  const listed = menuItems.filter(i => (i.available || isSoldOut(i)) && inTimeWindow(i));
  const onSale = available.filter(i => i.original_price);
  // Mais pedidos: até 3 itens com pelo menos 3 unidades vendidas.
  const bestIds = new Set(
    available
      .filter(i => (bestCounts.get(i.id) ?? 0) >= 3)
      .sort((a, b) => (bestCounts.get(b.id) ?? 0) - (bestCounts.get(a.id) ?? 0))
      .slice(0, 3)
      .map(i => i.id),
  );

  // Busca no cardápio (lupa do topo): ignora acentos e maiúsculas.
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const q = norm(query.trim());
  const searching = q.length > 0;
  const shown = searching
    ? listed.filter(i => norm(`${i.name} ${i.description ?? ''} ${i.category}`).includes(q))
    : listed;
  const grouped = groupByCategory(shown);
  // Categorias na ordem definida pela loja (ordem dos itens).
  const categories = Object.keys(groupByCategory(listed));

  // Filtro por categoria: -1 = Todos; tocar numa categoria mostra só os itens dela.
  const [activeCat, setActiveCat] = useState(-1);
  const tabsRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const catKey = categories.join('|');
  useEffect(() => { setActiveCat(-1); }, [catKey]);
  useEffect(() => {
    // Rola só a barra de abas na horizontal (scrollIntoView interrompia a rolagem da página no celular).
    const bar = tabsRef.current;
    const tab = bar?.querySelector<HTMLElement>(`[data-tab="${activeCat}"]`);
    if (bar && tab) bar.scrollLeft = tab.offsetLeft - bar.clientWidth / 2 + tab.clientWidth / 2;
  }, [activeCat]);
  useEffect(() => { if (searchOpen) searchRef.current?.focus(); }, [searchOpen]);
  const toTop = () => {
    // Se a lista já passou do topo, volta para o começo dela (as abas ficam fixas no topo).
    const anchor = document.getElementById('menu-top');
    if (anchor) {
      const top = anchor.getBoundingClientRect().top + window.scrollY;
      if (window.scrollY > top) window.scrollTo({ top, behavior: 'smooth' });
    }
  };
  const goTo = (i: number) => { setActiveCat(i); toTop(); };
  const openSearch = () => { setSearchOpen(true); setActiveCat(-1); toTop(); };
  const closeSearch = () => { setSearchOpen(false); setQuery(''); };

  // Destaque do topo (só em "Todos", sem busca):
  // 1) itens do mesmo prato em tamanhos (ex.: "Marmita M" e "Marmita G") viram um card com um botão por tamanho;
  //    o mesmo vale para o único item do dia com o grupo "Tamanho" dentro dele;
  // 2) sem tamanhos, o mais pedido (ou em promoção) com foto.
  type Size = { size: string; item: MenuItem; optionId?: string };
  const featured = (() => {
    if (searching || activeCat >= 0) return null;
    const bySize = new Map<string, { base: string; sizes: Size[] }>();
    for (const i of available) {
      const s = sizeOf(i.name);
      if (!s) continue;
      const key = `${i.category}|${s.base}`;
      const g = bySize.get(key) ?? { base: s.base, sizes: [] };
      if (!g.sizes.some(x => x.size === s.size)) g.sizes.push({ size: s.size, item: i });
      bySize.set(key, g);
    }
    const group = [...bySize.values()].find(g => g.sizes.length >= 2);
    if (group) {
      const sizes = [...group.sizes].sort((a, b) => Number(a.item.price) - Number(b.item.price));
      const photo = sizes.find(s => s.item.image_url)?.item;
      return { title: group.base, sizes, photo, single: null as MenuItem | null };
    }
    const sized = available.filter(i => sizeGroupOf(optionGroups[i.id]));
    if (sized.length === 1) {
      const item = sized[0];
      const sizes: Size[] = sizeGroupOf(optionGroups[item.id])!.options.filter(o => o.available)
        .map(o => ({
          size: sizeOf(o.name)?.size ?? o.name, optionId: o.id,
          item: { ...item, price: Number(item.price) + o.price, original_price: item.original_price ? Number(item.original_price) + o.price : item.original_price },
        }))
        .sort((a, b) => a.item.price - b.item.price);
      if (sizes.length <= 3) return { title: item.name, sizes, photo: item.image_url ? item : undefined, single: null as MenuItem | null };
    }
    const single = [...available.filter(i => bestIds.has(i.id)).sort((a, b) => (bestCounts.get(b.id) ?? 0) - (bestCounts.get(a.id) ?? 0)), ...onSale]
      .find(i => i.image_url);
    return single ? { title: single.name, sizes: [] as Size[], photo: single, single } : null;
  })();
  const featuredIds = new Set(featured ? (featured.single ? [featured.single.id] : featured.sizes.map(s => s.item.id)) : []);
  const listFor = (cat: string) => (grouped[cat] ?? []).filter(i => !featuredIds.has(i.id));
  const visibleCats = (activeCat >= 0 && categories[activeCat] ? [categories[activeCat]] : categories)
    .filter(c => listFor(c).length > 0);

  const share = async () => {
    if (!id) return;
    const url = storeUrl(id);
    try {
      if (navigator.share) await navigator.share({ title: restaurant?.name ?? 'PaPum', text: `Confira ${restaurant?.name ?? 'esta loja'} no PaPum!`, url });
      else { await navigator.clipboard.writeText(url); toast.success('Link copiado!'); }
    } catch { /* cancelado */ }
  };

  if (loadingRestaurant) {
    return (
      <div className="min-h-screen bg-[#f7f4ee] flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-[#d90b12] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  // Oculta pelo admin: só o dono e o admin ainda abrem a página.
  const hiddenForMe = !!restaurant?.hidden_by_admin
    && user?.role !== 'admin' && !(isOwner && restaurant?.owner_id === user?.id);

  if (!restaurant || hiddenForMe) {
    return (
      <div className="min-h-screen bg-[#f7f4ee] flex flex-col items-center justify-center gap-4">
        <p className="text-[#5e5e5e] px-6 text-center">{hiddenForMe ? 'Este estabelecimento não está disponível no momento.' : 'Restaurante não encontrado.'}</p>
        <Link to="/restaurantes" className="text-[#d90b12] font-semibold hover:underline">Voltar</Link>
      </div>
    );
  }
  const words = catalogWords(restaurant.category);
  const wa = showSocial ? whatsappLink(restaurant) : null, ig = showSocial ? instagramLink(restaurant.instagram) : null;

  const promoStrips = generalPromos.length > 0 ? generalPromos : [];
  // Aberto = chave "Aberto" ligada E dentro do horário de funcionamento.
  const status = openLabel(restaurant, now);
  const open = status.open;
  const outsideHours = !!restaurant.is_open_today && !open;

  // Controle de adicionar (botão redondo "+" ou − n +), usado na lista.
  const addControl = (item: MenuItem) => {
    if (isOwner) return null;
    const qty = getQty(item.id);
    const opts = hasOptions(item.id);
    if (!opts && plainQty(item.id) > 0) {
      return (
        <div className="h-9 rounded-full bg-[#d90b12] text-white flex items-center shadow-md ring-[3px] ring-white" onClick={e => e.stopPropagation()}>
          <button onClick={() => updateQty(item.id, plainQty(item.id) - 1)} aria-label={`Diminuir ${item.name}`}
            className="w-9 h-9 rounded-full flex items-center justify-center active:scale-90"><Minus size={15} /></button>
          <b className="min-w-[14px] text-center text-[14px] tabular-nums">{plainQty(item.id)}</b>
          <button onClick={() => handleAdd(item)} aria-label={`Aumentar ${item.name}`}
            className="w-9 h-9 rounded-full flex items-center justify-center active:scale-90"><Plus size={15} /></button>
        </div>
      );
    }
    return (
      <button onClick={e => { e.stopPropagation(); if (opts) setSheetItem(item); else handleAdd(item); }} disabled={!open || otherCity}
        aria-label={opts ? `Escolher ${item.name}` : `Adicionar ${item.name}`}
        className="relative w-9 h-9 rounded-full bg-[#d90b12] text-white flex items-center justify-center ring-[3px] ring-white shadow-[0_4px_10px_rgba(217,11,18,0.3)] active:scale-90 transition-transform disabled:bg-[#cfcfcf] disabled:shadow-none">
        <Plus size={18} strokeWidth={2.8} />
        {qty > 0 && <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#ffd000] text-[#1a1a1a] text-[10px] font-black flex items-center justify-center ring-2 ring-white">{qty}</span>}
      </button>
    );
  };
  const fewLeft = (item?: MenuItem | null) => item?.available && item.stock_left != null && item.stock_left > 0 && item.stock_left <= 5
    ? <p className="mt-0.5 text-[11px] font-bold text-[#c2410c]">{item.stock_left === 1 ? 'Última unidade!' : `Restam ${item.stock_left} unidades`}</p>
    : null;
  const itemBadge = (item: MenuItem) => isSoldOut(item)
    ? <span className="text-[10px] font-black uppercase bg-[#e7e2d8] text-[#555] px-2 py-0.5 rounded-full">Esgotado</span>
    : item.original_price
    ? <span className="text-[10px] font-black uppercase bg-[#d90b12] text-white px-2 py-0.5 rounded-full">{item.promo_badge || `${Math.round((1 - item.price / item.original_price) * 100)}% OFF`}</span>
    : bestIds.has(item.id)
      ? <span className="text-[10px] font-black uppercase bg-[#fde8e8] text-[#d90b12] px-2 py-0.5 rounded-full flex items-center gap-0.5"><Flame size={10} /> Mais pedido</span>
      : null;
  const subtitle = [restaurant.category, restaurant.neighborhood, restaurant.city].filter(Boolean)
    .map(t => String(t).charAt(0).toUpperCase() + String(t).slice(1)).join(' · ');
  const headBtn = 'w-10 h-10 rounded-full bg-white/[0.18] text-white flex items-center justify-center active:scale-95 hover:bg-white/25';
  const sectionLabel = 'text-[12px] font-bold tracking-[0.08em] uppercase text-[#8a6d00]';
  const pickSize = ({ item, optionId }: Size) => {
    // Com o tamanho dentro do item, a janela usa o item do cardápio (o preço do tamanho vem da opção).
    if (optionId) setSheetItem(menuItems.find(i => i.id === item.id) ?? null, optionId);
    else if (hasOptions(item.id)) setSheetItem(item); else handleAdd(item); };

  return (
    <div className="min-h-screen bg-[#f7f4ee] pb-28">
      {/* Topo vermelho compacto: logo, nome e selos */}
      <header className="bg-[#d90b12] text-white">
        <div className="max-w-2xl lg:max-w-3xl mx-auto safe-px pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] pb-[18px] flex flex-col gap-3.5">
          <div className="flex items-center justify-between">
            <button onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/restaurantes'))} aria-label="Voltar" className={headBtn}>
              <ChevronLeft size={22} />
            </button>
            <div className="flex gap-2">
              {categories.length > 0 && (
                <button onClick={() => (searchOpen ? closeSearch() : openSearch())} aria-label="Buscar no cardápio" className={headBtn}>
                  <Search size={19} />
                </button>
              )}
              <button onClick={share} aria-label="Compartilhar loja" className={headBtn}><Share2 size={18} /></button>
            </div>
          </div>
          <div className="flex items-center gap-3.5 animate-fade-in-up">
            <div className="w-[68px] h-[68px] rounded-[18px] bg-white border-[3px] border-[#ffd000] overflow-hidden shrink-0 flex items-center justify-center text-3xl">
              {restaurant.logo_url
                ? <img src={restaurant.logo_url} alt={`Logo ${restaurant.name}`} className="w-full h-full object-cover" />
                : restaurant.image_url
                  ? <img src={restaurant.image_url} alt="" className="w-full h-full object-cover" />
                  : <span aria-hidden>{categoryEmoji(restaurant.category, restaurant.name)}</span>}
            </div>
            <div className="min-w-0">
              <h1 className="text-[26px] leading-[1.05] font-black tracking-tight">{restaurant.name}</h1>
              {subtitle && <p className="mt-1 text-[13px] text-white/90 truncate">{subtitle}</p>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2 text-[12px] font-bold">
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 bg-white ${open ? 'text-[#1b7a3a]' : 'text-[#9b2c1a]'}`}>
              <span className={`w-2 h-2 rounded-full ${open ? 'bg-[#1b9e4b]' : 'bg-[#d90b12]'}`} />
              {open ? `Aberto até ${formatTime(restaurant.close_time)}` : status.label}
            </span>
            {!!restaurant.rating_count && (
              <a href="#avaliacoes" className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 bg-black/[0.18] text-white">
                <Star size={12} className="fill-[#ffd000] text-[#ffd000]" /> {Number(restaurant.rating_avg).toFixed(1).replace('.', ',')}
              </a>
            )}
            <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 bg-black/[0.18]"><Clock size={12} /> {restaurant.delivery_time_min}–{restaurant.delivery_time_max} min</span>
            {restaurant.free_shipping && (
              <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 bg-[#ffd000] text-[#1a1a1a]"><Bike size={12} /> {shippingLabel(restaurant)}</span>
            )}
            {isFeatured(restaurant.featured_until) && (
              <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 bg-black/[0.18]">
                <Zap size={12} className="fill-[#ffd000] text-[#ffd000]" /> {restaurant.featured_label || 'Destaque'}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Faixa de desconto: 1º pedido pelo app (ou o aviso de promoção da loja) */}
      {(firstOffer || restaurant.promo_text) && !isOwner && (
        <div className="bg-white border-b border-[#ece7dc]">
          <div className="max-w-2xl lg:max-w-3xl mx-auto safe-px py-3 flex items-center gap-2.5">
            {firstOffer ? <Gift size={18} className="text-[#d90b12] shrink-0" /> : <Flame size={18} className="text-[#d90b12] shrink-0" />}
            <p className="text-[13px] leading-snug text-[#1a1a1a]">
              {firstOffer
                ? <><b>{pct(firstOffer.percent)}% OFF no 1º pedido pelo app</b> · até {formatPrice(firstOffer.max)}, direto no carrinho.</>
                : <b>{restaurant.promo_text}</b>}
            </p>
          </div>
        </div>
      )}

      <div id="menu-top" aria-hidden className="h-0" />
      {/* Abas de categoria (fixas ao rolar) ou campo de busca */}
      {!loadingMenu && (categories.length > 1 || searchOpen) && (
        <nav aria-label="Categorias" className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-[#ece7dc] shadow-[0_6px_14px_rgba(0,0,0,0.05)]">
          <div className="max-w-2xl lg:max-w-3xl mx-auto px-3 py-2.5">
            {searchOpen ? (
              <div className="flex items-center gap-2 h-10 px-3 rounded-full bg-[#f3efe6]">
                <Search size={16} className="text-[#7a7a7a] shrink-0" />
                <input ref={searchRef} value={query} onChange={e => setQuery(e.target.value)} placeholder={`Buscar ${words.in}`}
                  aria-label="Buscar no cardápio" className="flex-1 min-w-0 bg-transparent text-[14px] outline-none placeholder:text-[#9a9a9a]" />
                <button onClick={closeSearch} aria-label="Fechar busca" className="w-7 h-7 rounded-full bg-white text-[#555] flex items-center justify-center"><X size={15} /></button>
              </div>
            ) : (
              <div ref={tabsRef} role="tablist" aria-label={`Categorias: ${words.Title.toLowerCase()}`} className="flex gap-1.5 overflow-x-auto scrollbar-none">
                {[{ c: 'Todos', i: -1 }, ...categories.map((c, i) => ({ c, i }))].map(({ c, i }) => (
                  <button key={`${i}-${c}`} role="tab" aria-selected={activeCat === i} data-tab={i} onClick={() => goTo(activeCat === i && i >= 0 ? -1 : i)}
                    className={`shrink-0 h-10 px-3.5 rounded-full text-[13px] whitespace-nowrap transition-colors ${
                      activeCat === i ? 'bg-[#1a1a1a] text-white font-bold' : 'bg-[#f3efe6] text-[#444] font-semibold hover:text-[#1a1a1a]'
                    }`}>
                    {c}
                  </button>
                ))}
              </div>
            )}
          </div>
        </nav>
      )}

      <main className="max-w-2xl lg:max-w-3xl mx-auto safe-px pt-4 pb-24 flex flex-col gap-3">
        {/* Loja de outra cidade */}
        {otherCity && (
          <div className="rounded-2xl p-4 bg-[#fdecea] border border-[#f5c2bc] animate-fade-in-up">
            <p className="font-bold text-[#9b2c1a] flex items-center gap-2"><MapPin size={16} /> Esta loja fica em {cityLabel(restaurant)}</p>
            <p className="text-sm text-[#7a2a1d] mt-1">
              Sua cidade é <b>{cityLabel(myCity)}</b>. No PaPum você só pode pedir de lojas da sua cidade.
            </p>
            <button
              onClick={async () => {
                if (!confirm(`Você está em ${cityLabel(restaurant)}? Sua cidade será trocada e você passará a ver as lojas de lá.`)) return;
                try { await setCity({ city: restaurant.city, state: restaurant.state }); toast.success(`Cidade alterada para ${cityLabel(restaurant)}.`); }
                catch (err: any) { toast.error(err.message); }
              }}
              className="mt-3 w-full h-11 rounded-xl bg-white border border-[#f5c2bc] text-[#9b2c1a] text-sm font-bold hover:bg-[#fff7f6]">
              Estou em {cityLabel(restaurant)} — trocar minha cidade
            </button>
          </div>
        )}

        {/* Loja fechada: informa o horário e oferece aviso quando abrir */}
        {!open && (
          <div className="rounded-2xl p-4 bg-gradient-to-br from-[#fff8e8] to-[#fff3d6] border border-[#f3e2b3] animate-fade-in-up">
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-full bg-white/80 text-[#b7791f] flex items-center justify-center shrink-0"><Moon size={18} /></span>
              <div className="flex-1 min-w-0">
                <p className="font-bold text-[#5c3d00]">{outsideHours ? status.detail : 'Fechado no momento'}</p>
                <p className="text-sm text-[#7a5a1a] mt-0.5">
                  Funciona das <b>{formatTime(restaurant.open_time)}</b> às <b>{formatTime(restaurant.close_time)}</b>. Dá uma olhada {words.in} e já escolhe o seu pedido.
                </p>
              </div>
            </div>
            {!isOwner && !outsideHours && (
              <button
                onClick={toggleOpenAlert}
                disabled={openAlert.busy}
                className={`mt-3 w-full h-11 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-colors ${
                  openAlert.active
                    ? 'bg-white text-[#d90b12] border border-[#f5dc9a]'
                    : 'bg-[#d90b12] text-white hover:bg-[#b8070d]'
                }`}
              >
                {openAlert.active
                  ? <><BellRing size={16} /> Vamos te avisar quando abrir · cancelar</>
                  : <><Bell size={16} /> Me avise quando abrir</>}
              </button>
            )}
          </div>
        )}

        {/* Frete grátis a partir de um valor: progresso do carrinho desta loja */}
        {open && !isOwner && !otherCity && (
          <FreeShippingBar rule={restaurant}
            total={cartItems.filter(c => c.item.restaurant_id === restaurant.id).reduce((t, c) => t + c.unitPrice * c.quantity, 0)} />
        )}

        {/* Promoções da loja (combos e avisos) */}
        {promoStrips.map(p => (
          <div key={p.id} className="flex items-center gap-3 bg-[#fff3cc] border border-dashed border-[#e0a100] rounded-2xl px-3 py-2.5 animate-fade-in-up">
            <span className="w-9 h-9 rounded-full bg-[#d90b12] text-white flex items-center justify-center shrink-0"><Tag size={16} /></span>
            <div className="min-w-0 flex-1 text-[13px] leading-snug">
              <p className="font-bold text-[#1a1a1a]">
                {p.title}
                {p.promo_price ? <> por <span className="text-[#d90b12]">{formatPrice(p.promo_price)}</span></> : null}
              </p>
              {(p.description || p.original_price) && (
                <p className="text-[11px] text-[#7a5300] truncate">
                  {p.original_price && p.promo_price ? `Economize ${formatPrice(Number(p.original_price) - Number(p.promo_price))}` : ''}
                  {p.original_price && p.promo_price && p.description ? ' · ' : ''}
                  {p.description}
                </p>
              )}
            </div>
            {p.badge && <span className="shrink-0 text-[10px] font-black uppercase bg-[#d90b12] text-white px-2 py-1 rounded-lg">{p.badge}</span>}
          </div>
        ))}

        {/* Destaque: prato em tamanhos (um botão por tamanho) ou o mais pedido */}
        {!loadingMenu && featured && (
          <section className="mt-1 animate-fade-in-up">
            <p className={sectionLabel}>{featured.sizes.length ? 'Destaque de hoje' : 'Mais pedido'}</p>
            <div className="mt-3 bg-white rounded-[20px] overflow-hidden shadow-[0_2px_10px_rgba(0,0,0,0.06)]">
              {featured.photo?.image_url && (
                <button onClick={() => { const last = featured.sizes[featured.sizes.length - 1]; if (featured.single) setSheetItem(featured.single); else if (last.optionId) setSheetItem(featured.photo!); else setSheetItem(last.item); }} aria-label={`Ver detalhes de ${featured.title}`} className="block w-full">
                  <img src={featured.photo.image_url} alt={featured.title} decoding="async" className="w-full h-[170px] sm:h-[220px] object-cover" />
                </button>
              )}
              <div className="px-4 pt-3.5 pb-4 flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-2.5">
                  <h2 className="text-[20px] font-black tracking-tight text-[#1a1a1a]">{featured.title}</h2>
                  {featured.single ? itemBadge(featured.single) : featured.sizes.some(s => bestIds.has(s.item.id)) && (
                    <span className="shrink-0 text-[10px] font-black uppercase bg-[#fde8e8] text-[#d90b12] px-2 py-0.5 rounded-full flex items-center gap-0.5"><Flame size={10} /> Mais pedido</span>
                  )}
                </div>
                {(featured.single ?? featured.sizes[0]?.item)?.description && (
                  <p className="text-[13px] leading-snug text-[#555]">{(featured.single ?? featured.sizes[0].item).description}</p>
                )}
                {(featured.single || featured.sizes[0]?.optionId) && fewLeft(featured.single ?? featured.sizes[0].item)}
                {!isOwner && (
                  <div className="flex gap-2 mt-1.5">
                    {(featured.single ? [{ size: '', item: featured.single } as Size] : featured.sizes).map((s, n, all) => {
                      const qty = s.optionId ? sizeQty(s.item.id, s.optionId) : getQty(s.item.id);
                      const main = n === all.length - 1;
                      return (
                        <button key={s.optionId ?? s.item.id} onClick={() => pickSize(s)} disabled={!open || otherCity}
                          aria-label={`${s.size ? `Tamanho ${s.size}` : 'Adicionar'}: ${s.item.name}, ${formatPrice(s.item.price)}`}
                          className={`relative flex-1 h-12 rounded-[14px] text-[14px] font-bold tabular-nums active:scale-[0.98] transition-transform disabled:opacity-50 ${
                            main ? 'bg-[#d90b12] text-white hover:bg-[#b8070d]' : 'bg-white text-[#1a1a1a] border-2 border-[#ece7dc] hover:border-[#d9d2c3]'
                          }`}>
                          {s.size ? `${s.size} · ` : 'Adicionar · '}{formatPrice(s.item.price)}
                          {s.item.original_price && <span className="ml-1 text-[11px] font-semibold line-through opacity-70">{formatPrice(s.item.original_price)}</span>}
                          {qty > 0 && <span className="absolute -top-2 -right-1.5 min-w-[20px] h-5 px-1 rounded-full bg-[#ffd000] text-[#1a1a1a] text-[11px] font-black flex items-center justify-center ring-2 ring-white">{qty}</span>}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {loadingMenu ? (
          <div className="space-y-3 mt-2">
            {[1, 2, 3].map(i => <div key={i} className="skeleton h-[116px] rounded-[20px]" />)}
          </div>
        ) : categories.length === 0 ? (
          <div className="text-center py-16 text-[#aaa]">
            <p className="text-lg">{words.Title === 'Cardápio' ? 'Nenhum item no cardápio ainda.' : 'Nenhum produto cadastrado ainda.'}</p>
          </div>
        ) : searching && shown.length === 0 ? (
          <div className="text-center py-12 text-[#8a8a8a]">
            <p className="text-[15px]">Nada encontrado para “{query.trim()}”.</p>
          </div>
        ) : (
          visibleCats.map(cat => (
            <section key={cat} className="mt-2.5 animate-fade-in-up">
              <h2 className={sectionLabel}>{cat}</h2>
              <div className="mt-3 bg-white rounded-[20px] px-3.5 py-1 shadow-[0_2px_10px_rgba(0,0,0,0.06)] divide-y divide-[#f0ebe1]">
                {listFor(cat).map(item => (
                  <div key={`${cat}-${item.id}`} role="button" tabIndex={isSoldOut(item) ? -1 : 0} aria-disabled={isSoldOut(item)} onClick={() => { if (!isSoldOut(item)) setSheetItem(item); }}
                    onKeyDown={e => { if (e.key === 'Enter' && !isSoldOut(item)) setSheetItem(item); }} aria-label={isSoldOut(item) ? `${item.name}, esgotado` : `Ver detalhes de ${item.name}`}
                    className={`flex gap-3 py-3 ${isSoldOut(item) ? 'cursor-default' : 'cursor-pointer'}`}>
                    <div className="flex-1 min-w-0 flex flex-col">
                      {itemBadge(item) && <span className="self-start mb-1">{itemBadge(item)}</span>}
                      <h3 className="font-bold text-[15px] leading-snug text-[#1a1a1a] line-clamp-2">{item.name}</h3>
                      {item.description && <p className="mt-0.5 text-[12.5px] leading-snug text-[#666] line-clamp-2">{item.description}</p>}
                      {hasOptions(item.id) && <p className="mt-0.5 text-[11px] font-semibold text-[#8a6d00]">Monte o seu</p>}
                      <p className="mt-auto pt-1.5 flex items-baseline gap-1.5 flex-wrap">
                        {sizeGroupOf(optionGroups[item.id]) && <span className="text-[11px] text-[#666]">a partir de</span>}
                        <b className="text-[15px] font-black text-[#1a1a1a]">{formatPrice(item.price)}</b>
                        {item.original_price && <span className="text-[11px] text-[#9a9a9a] line-through">{formatPrice(item.original_price)}</span>}
                      </p>
                      {fewLeft(item)}
                      {coupons[item.id] && !isSoldOut(item) && (
                        <p className="text-[11px] font-bold text-[#c2410c]">
                          {coupons[item.id].remaining === 1 ? 'Último cupom!' : `Restam ${coupons[item.id].remaining} cupons`}
                        </p>
                      )}
                    </div>
                    <div className="relative shrink-0 self-start">
                      <div className={`w-[92px] h-[92px] rounded-[14px] overflow-hidden bg-gradient-to-br from-[#fff8e3] to-[#ffefc2] ${isSoldOut(item) ? 'grayscale opacity-60' : ''}`}>
                        {item.image_url
                          ? <img src={item.image_url} alt={item.name} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                          : <div aria-hidden className="w-full h-full flex items-center justify-center text-4xl">{categoryEmoji(item.category, item.name)}</div>}
                      </div>
                      <span className="absolute -right-1.5 -bottom-1.5">{!isSoldOut(item) && addControl(item)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))
        )}

        {/* Espaço para a lista filtrada não "pular" quando a categoria tem poucos itens */}
        {!loadingMenu && (activeCat >= 0 || searching) && <div aria-hidden className="h-[35vh]" />}

        {/* Avaliações dos clientes */}
        {reviews.length > 0 && !searching && (
          <section id="avaliacoes" className="mt-6 scroll-mt-20 animate-fade-in-up">
            <div className="flex items-end justify-between mb-3">
              <h2 className={sectionLabel}>Avaliações</h2>
              <RatingBadge avg={restaurant.rating_avg} count={restaurant.rating_count} />
            </div>
            <div className="space-y-2.5">
              {reviews.map(r => (
                <div key={r.id} className="bg-white rounded-2xl shadow-sm p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[#1a1a1a]">{r.client_first_name}</span>
                    <span className="text-[11px] text-[#999]">{new Date(r.created_at).toLocaleDateString('pt-BR')}</span>
                  </div>
                  <div className="mt-1"><Stars value={r.rating} size={13} /></div>
                  {r.tags?.length > 0 && <p className="text-xs text-[#666] mt-1.5">{r.tags.join(' · ')}</p>}
                  {r.comment && <p className="text-sm text-[#444] mt-1.5">{r.comment}</p>}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Sobre a loja: descrição, horário, endereço e contato */}
        {!searching && (
          <section className="mt-4 bg-white rounded-2xl p-4 text-[13px] text-[#555] flex flex-col gap-2">
            {restaurant.description && <p className="leading-relaxed">{restaurant.description}</p>}
            {!!restaurant.tags?.length && (
              <div className="flex flex-wrap gap-1">
                {restaurant.tags.map(t => <span key={t} className="text-[11px] font-semibold bg-[#fff7dc] text-[#7a5300] rounded-full px-2.5 py-0.5">{t}</span>)}
              </div>
            )}
            <p className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-[#6b6b6b]">
              <span className="inline-flex items-center gap-1"><Clock size={12} /> {formatTime(restaurant.open_time)}–{formatTime(restaurant.close_time)}</span>
              {restaurant.address && <span className="inline-flex items-center gap-1"><MapPin size={12} /> {restaurant.address}{restaurant.neighborhood ? ` · ${restaurant.neighborhood}` : ''}</span>}
              {restaurant.phone && <span className="inline-flex items-center gap-1"><Phone size={12} /> {restaurant.phone}</span>}
            </p>
            {(wa || ig) && (
              <div className="flex gap-2 pt-1">
                {wa && (
                  <a href={wa} target="_blank" rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[#1fa855] hover:bg-[#178a45] text-white text-[13px] font-bold">
                    <MessageCircle size={15} /> Falar no WhatsApp
                  </a>
                )}
                {ig && (
                  <a href={ig} target="_blank" rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-gradient-to-r from-[#f58529] via-[#dd2a7b] to-[#8134af] hover:opacity-90 text-white text-[13px] font-bold">
                    <AtSign size={15} /> Instagram
                  </a>
                )}
              </div>
            )}
          </section>
        )}
      </main>

      {sheetItem && (
        <ItemSheet
          item={sheetItem}
          groups={optionGroups[sheetItem.id] ?? []}
          preset={sheet?.preset}
          hot={bestIds.has(sheetItem.id)}
          disabled={isOwner || !open || otherCity}
          disabledText={isOwner ? 'Conta de estabelecimento' : otherCity ? 'Loja de outra cidade' : 'Loja fechada'}
          onClose={() => setSheetItem(null)}
          onAdd={p => { handleAdd(sheetItem, p); setSheetItem(null); }}
        />
      )}

      {!isOwner && <FloatingCart variant="bar" />}
    </div>
  );
}
