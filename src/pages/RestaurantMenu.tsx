import { inTimeWindow } from '../components/MenuTools';
import { catalogWords } from '../lib/categories';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useState, useEffect, useRef } from 'react';
import { ChevronLeft, Clock, MapPin, Phone, Plus, Minus, Tag, Bell, BellRing, Flame, Moon, Share2, Star, Zap, Bike, MessageCircle, AtSign } from 'lucide-react';
import { toast } from 'sonner';
import { supabase, type Restaurant, type MenuItem } from '../lib/supabase';
import { useCart } from '../helpers/useCart';
import { useAuth } from '../helpers/useAuth';
import { useMenuItems } from '../helpers/useMenuItems';
import { useRestaurantPromotions, applyPromo } from '../helpers/usePromotions';
import { FloatingCart } from '../components/FloatingCart';
import { useBestSellers, useStoreOpenAlert, categoryEmoji } from '../helpers/useStorePage';
import { getPushState, enablePush } from '../helpers/webPush';
import { RatingBadge, Stars } from '../components/Stars';
import { useRestaurantReviews, isFeatured } from '../helpers/useReviews';
import { useCity, sameCity, cityLabel } from '../helpers/useCity';
import { useMenuOptions } from '../helpers/useMenuOptions';
import { ItemSheet } from '../components/ItemSheet';
import { openLabel, useNow } from '../helpers/storeHours';
import { storeUrl } from '../helpers/siteUrl';
import { whatsappLink, instagramLink } from '../helpers/social';
import { useShowSocialButtons } from '../components/AdminSocialToggle';
import { shippingLabel } from '../helpers/freeShipping';
import { FreeShippingBar } from '../components/FreeShippingBar';
import { useActiveCoupons } from '../helpers/useCoupons';
import type { ChosenOption } from '../helpers/useCart';

function formatTime(t: string) { return t?.slice(0, 5) ?? '--:--'; }
function formatPrice(p: number) { return `R$ ${Number(p).toFixed(2).replace('.', ',')}` ; }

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
  const { user } = useAuth();
  const isOwner = user?.role === 'restaurant_owner';
  const bestCounts = useBestSellers(id ?? null);
  const reviews = useRestaurantReviews(id ?? null, 10);
  const { city: myCity, setCity } = useCity();
  const now = useNow();
  const { byItem: optionGroups } = useMenuOptions(id ?? null);
  const [sheetItem, setSheetItem] = useState<MenuItem | null>(null);
  const hasOptions = (itemId: string) => !!optionGroups[itemId]?.some(g => g.options.some(o => o.available));
  const openAlert = useStoreOpenAlert(id ?? null, user?.role === 'client' ? user.id : null);

  const toggleOpenAlert = async () => {
    if (!user) { navigate('/login'); return; }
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
  const plainQty = (itemId: string) => cartItems.find(c => c.key === itemId)?.quantity ?? 0;

  // Loja de outra cidade: o cliente não pode pedir (o banco também recusa).
  const otherCity = !!restaurant && !isOwner && user?.role !== 'admin' && !sameCity(restaurant, myCity);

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
          onClick: () => { addItem(item, extra); toast.success(`${item.name} adicionado!`); },
        },
      });
      return;
    }
    addItem(item, extra);
    toast.success(`${item.name} adicionado!`, { duration: 1500 });
  };

  const available = menuItems.filter(i => i.available && inTimeWindow(i));
  const grouped = groupByCategory(available);
  const onSale = available.filter(i => i.original_price);
  // Mais pedidos: até 3 itens com pelo menos 3 unidades vendidas.
  const bestIds = new Set(
    available
      .filter(i => (bestCounts.get(i.id) ?? 0) >= 3)
      .sort((a, b) => (bestCounts.get(b.id) ?? 0) - (bestCounts.get(a.id) ?? 0))
      .slice(0, 3)
      .map(i => i.id),
  );
  const bestItems = available.filter(i => bestIds.has(i.id))
    .sort((a, b) => (bestCounts.get(b.id) ?? 0) - (bestCounts.get(a.id) ?? 0));
  // Categorias na ordem definida pela loja (ordem dos itens).
  const categories = [
    ...(bestItems.length >= 2 ? ['__best'] : []),
    ...(onSale.length ? ['__promo'] : []),
    ...Object.keys(grouped),
  ];
  if (onSale.length) grouped.__promo = onSale;
  if (bestItems.length >= 2) grouped.__best = bestItems;
  const catLabel = (c: string) => c === '__best' ? 'Mais pedidos' : c === '__promo' ? 'Promoções' : c;

  // Abas de categoria: destaca a seção visível e rola até a escolhida.
  const [activeCat, setActiveCat] = useState(0);
  const tabsRef = useRef<HTMLDivElement>(null);
  const lockUntil = useRef(0); // enquanto a página rola até a aba tocada, a marcação não muda
  const catKey = categories.join('|');
  useEffect(() => {
    if (!categories.length) return;
    const els = categories.map((_, i) => document.getElementById(`sec-${i}`)).filter(Boolean) as HTMLElement[];
    const io = new IntersectionObserver(entries => {
      if (Date.now() < lockUntil.current) return;
      const vis = entries.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (vis) setActiveCat(Number((vis.target as HTMLElement).dataset.idx));
    }, { rootMargin: '-120px 0px -60% 0px' });
    els.forEach(el => io.observe(el));
    // No fim da página, a última categoria fica marcada (seções curtas nunca chegam ao topo).
    const onScroll = () => {
      if (Date.now() < lockUntil.current) return;
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 8) setActiveCat(categories.length - 1);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { io.disconnect(); window.removeEventListener('scroll', onScroll); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catKey]);
  useEffect(() => {
    // Rola só a barra de abas na horizontal (scrollIntoView interrompia a rolagem da página no celular).
    const bar = tabsRef.current;
    const tab = bar?.querySelector<HTMLElement>(`[data-tab="${activeCat}"]`);
    if (bar && tab) bar.scrollLeft = tab.offsetLeft - bar.clientWidth / 2 + tab.clientWidth / 2;
  }, [activeCat]);
  const goTo = (i: number) => {
    setActiveCat(i);
    lockUntil.current = Date.now() + 1200;
    const el = document.getElementById(`sec-${i}`);
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 64, behavior: 'smooth' });
  };

  const share = async () => {
    if (!id) return;
    const url = storeUrl(id);
    try {
      if (navigator.share) await navigator.share({ title: restaurant?.name ?? 'Pá Pum', text: `Confira ${restaurant?.name ?? 'esta loja'} no Pá Pum!`, url });
      else { await navigator.clipboard.writeText(url); toast.success('Link copiado!'); }
    } catch { /* cancelado */ }
  };

  if (loadingRestaurant) {
    return (
      <div className="min-h-screen bg-[#f7f5f0] flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-[#d90b12] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  // Oculta pelo admin: só o dono e o admin ainda abrem a página.
  const hiddenForMe = !!restaurant?.hidden_by_admin
    && user?.role !== 'admin' && !(isOwner && restaurant?.owner_id === user?.id);

  if (!restaurant || hiddenForMe) {
    return (
      <div className="min-h-screen bg-[#f7f5f0] flex flex-col items-center justify-center gap-4">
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

  return (
    <div className="min-h-screen bg-[#f7f5f0] pb-32">
      <div className="max-w-2xl lg:max-w-3xl mx-auto">
        {/* Capa */}
        <div className="relative h-[230px] sm:h-[260px] sm:rounded-b-[28px] overflow-hidden bg-[radial-gradient(circle_at_60%_45%,#a8461a_0%,#4a1d0c_55%,#1a0d07_100%)]">
          {restaurant.image_url ? (
            <img src={restaurant.image_url} alt="" fetchPriority="high" decoding="async" className={`w-full h-full object-cover ${open ? '' : 'grayscale-[60%]'}`} />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-7xl" aria-hidden>{categoryEmoji(restaurant.category, restaurant.name)}</div>
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-black/35 via-transparent to-black/10" />
          <div className="absolute inset-x-0 top-0 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] px-4 flex justify-between">
            <button onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/restaurantes'))} aria-label="Voltar"
              className="w-10 h-10 rounded-full bg-white text-[#1a1a1a] flex items-center justify-center shadow-md active:scale-95">
              <ChevronLeft size={22} />
            </button>
            <button onClick={share} aria-label="Compartilhar loja"
              className="w-10 h-10 rounded-full bg-white text-[#1a1a1a] flex items-center justify-center shadow-md active:scale-95">
              <Share2 size={18} />
            </button>
          </div>
        </div>

        {/* Cartão de informações sobreposto */}
        <main className="relative -mt-8 bg-[#f7f5f0] rounded-t-[28px] safe-px pt-5 pb-24">
          <section className="text-center flex flex-col items-center gap-1.5 animate-fade-in-up">
            {restaurant.logo_url && (
              <img src={restaurant.logo_url} alt={`Logo ${restaurant.name}`} className="-mt-16 mb-1 w-20 h-20 rounded-2xl object-cover bg-white border-4 border-white shadow-lg" />
            )}
            <h1 className="text-[26px] leading-tight font-black tracking-tight text-[#1a1a1a]">{restaurant.name}</h1>
            {restaurant.description && <p className="text-[13px] text-[#6b6b6b] max-w-md">{restaurant.description}</p>}
            {!!restaurant.tags?.length && (
              <div className="flex flex-wrap justify-center gap-1">
                {restaurant.tags.map(t => <span key={t} className="text-[11px] font-semibold bg-[#fff7dc] text-[#7a5300] rounded-full px-2.5 py-0.5">{t}</span>)}
              </div>
            )}
            <div className="mt-1 flex flex-wrap justify-center gap-1.5">
              <span className={`inline-flex items-center gap-1 h-7 px-3 rounded-full text-[12px] font-bold ${open ? 'bg-[#e6f6ea] text-[#1b7a3a]' : 'bg-red-50 text-red-600'}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${open ? 'bg-[#2e9e4f]' : 'bg-red-500'}`} /> {status.label}
              </span>
              {!!restaurant.rating_count && (
                <a href="#avaliacoes" className="inline-flex items-center gap-1 h-7 px-3 rounded-full bg-white border border-[#f2cf73] text-[12px] font-bold text-[#1a1a1a]">
                  <Star size={12} className="fill-[#ffb800] text-[#ffb800]" /> {Number(restaurant.rating_avg).toFixed(1).replace('.', ',')}
                  <span className="font-normal text-[#6b6b6b]">({restaurant.rating_count})</span>
                </a>
              )}
              <span className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full bg-white border border-[#eeebe4] text-[12px] font-semibold text-[#3d3d3d]">
                <Clock size={12} /> {restaurant.delivery_time_min}–{restaurant.delivery_time_max} min
                {restaurant.free_shipping && <><span className="text-[#c9c9c9]">·</span><span className="text-[#1b7a3a] font-bold inline-flex items-center gap-1"><Bike size={12} /> {shippingLabel(restaurant)}</span></>}
              </span>
              {isFeatured(restaurant.featured_until) && (
                <span className="inline-flex items-center gap-1 h-7 px-3 rounded-full bg-[#d90b12] text-white text-[12px] font-bold">
                  <Zap size={12} className="fill-[#ffd000] text-[#ffd000]" /> {restaurant.featured_label || 'Destaque'}
                </span>
              )}
            </div>
            <p className="mt-1 flex flex-wrap justify-center gap-x-3 gap-y-1 text-[11px] text-[#7a7a7a]">
              <span className="inline-flex items-center gap-1"><Clock size={11} /> {formatTime(restaurant.open_time)}–{formatTime(restaurant.close_time)}</span>
              {restaurant.address && <span className="inline-flex items-center gap-1"><MapPin size={11} /> {restaurant.address}{restaurant.neighborhood ? ` · ${restaurant.neighborhood}` : ''}</span>}
              {restaurant.phone && <span className="inline-flex items-center gap-1"><Phone size={11} /> {restaurant.phone}</span>}
            </p>
            {(wa || ig) && (
              <div className="mt-3 flex justify-center gap-2">
                {wa && (
                  <a href={wa} target="_blank" rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[#1fa855] hover:bg-[#178a45] text-white text-[13px] font-bold shadow-sm">
                    <MessageCircle size={15} /> WhatsApp
                  </a>
                )}
                {ig && (
                  <a href={ig} target="_blank" rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-gradient-to-r from-[#f58529] via-[#dd2a7b] to-[#8134af] hover:opacity-90 text-white text-[13px] font-bold shadow-sm">
                    <AtSign size={15} /> Instagram
                  </a>
                )}
              </div>
            )}
          </section>

          {/* Loja de outra cidade */}
          {otherCity && (
            <div className="rounded-2xl p-4 mt-5 bg-[#fdecea] border border-[#f5c2bc] animate-fade-in-up">
              <p className="font-bold text-[#9b2c1a] flex items-center gap-2"><MapPin size={16} /> Esta loja fica em {cityLabel(restaurant)}</p>
              <p className="text-sm text-[#7a2a1d] mt-1">
                Sua cidade é <b>{cityLabel(myCity)}</b>. No Pá Pum você só pode pedir de lojas da sua cidade.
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
            <div className="rounded-2xl p-4 mt-5 bg-gradient-to-br from-[#fff8e8] to-[#fff3d6] border border-[#f3e2b3] animate-fade-in-up">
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
            <FreeShippingBar rule={restaurant} className="mt-4"
              total={cartItems.filter(c => c.item.restaurant_id === restaurant.id).reduce((t, c) => t + c.unitPrice * c.quantity, 0)} />
          )}

          {/* Promoções da loja */}
          {(promoStrips.length > 0 || restaurant.promo_text) && (
            <div className="mt-4 flex flex-col gap-2 animate-fade-in-up">
              {promoStrips.map(p => (
                <div key={p.id} className="flex items-center gap-3 bg-[#fff3cc] border border-dashed border-[#e0a100] rounded-2xl px-3 py-2.5">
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
              {promoStrips.length === 0 && restaurant.promo_text && (
                <div className="flex items-center gap-3 bg-[#fff3cc] border border-dashed border-[#e0a100] rounded-2xl px-3 py-2.5">
                  <span className="w-9 h-9 rounded-full bg-[#d90b12] text-white flex items-center justify-center shrink-0"><Flame size={16} /></span>
                  <p className="text-[13px] font-bold text-[#1a1a1a]">{restaurant.promo_text}</p>
                </div>
              )}
            </div>
          )}

          {/* Abas de categoria (fixas ao rolar) */}
          {!loadingMenu && categories.length > 1 && (
            <div className="sticky top-0 z-20 -mx-4 px-4 sm:mx-0 sm:px-0 mt-5 bg-[#f7f5f0]/95 backdrop-blur-md">
              <div ref={tabsRef} role="tablist" aria-label={`Categorias: ${words.Title.toLowerCase()}`} className="relative flex gap-5 overflow-x-auto scrollbar-none border-b border-[#ebe6dc]">
                {categories.map((c, i) => (
                  <button key={c} role="tab" aria-selected={activeCat === i} data-tab={i} onClick={() => goTo(i)}
                    className={`shrink-0 pt-3 pb-2.5 text-[14px] whitespace-nowrap border-b-[3px] -mb-px transition-colors ${
                      activeCat === i ? 'font-bold text-[#d90b12] border-[#d90b12]' : 'font-semibold text-[#6b6b6b] border-transparent hover:text-[#1a1a1a]'
                    }`}>
                    {catLabel(c)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {loadingMenu ? (
            <div className="grid grid-cols-2 gap-3 mt-5">
              {[1, 2, 3, 4].map(i => <div key={i} className="skeleton h-56 rounded-[18px]" />)}
            </div>
          ) : categories.length === 0 ? (
            <div className="text-center py-16 text-[#aaa]">
              <p className="text-lg">{words.Title === 'Cardápio' ? 'Nenhum item no cardápio ainda.' : 'Nenhum produto cadastrado ainda.'}</p>
            </div>
          ) : (
            <div className="mt-5 space-y-7">
              {categories.map((cat, ci) => (
                <section key={cat} id={`sec-${ci}`} data-idx={ci} className="scroll-mt-20">
                  <h2 className={`text-[17px] font-black tracking-tight mb-3 flex items-center gap-1.5 ${cat === '__best' ? 'text-[#c2410c]' : cat === '__promo' ? 'text-[#d90b12]' : 'text-[#1a1a1a]'}`}>
                    {cat === '__best' && <Flame size={17} />}{cat === '__promo' && <Tag size={16} />}{catLabel(cat)}
                  </h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {grouped[cat].map(item => {
                      const qty = getQty(item.id);
                      const hot = bestIds.has(item.id) && cat !== '__best';
                      return (
                        <div key={`${cat}-${item.id}`} className="bg-white rounded-[18px] p-2 flex flex-col gap-1.5 shadow-[0_3px_10px_rgba(40,20,10,0.05)]">
                          <button type="button" onClick={() => setSheetItem(item)} aria-label={`Ver detalhes de ${item.name}`} className="relative aspect-[4/3] rounded-[14px] overflow-hidden bg-gradient-to-br from-[#fff8e3] to-[#ffefc2] block w-full">
                            {item.image_url
                              ? <img src={item.image_url} alt={item.name} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                              : <div aria-hidden className="w-full h-full flex items-center justify-center text-5xl">{categoryEmoji(item.category, item.name)}</div>}
                            {item.original_price ? (
                              <span className="absolute top-1.5 left-1.5 text-[10px] font-black uppercase bg-[#d90b12] text-white px-2 py-0.5 rounded-full">
                                {item.promo_badge || `${Math.round((1 - item.price / item.original_price) * 100)}% OFF`}
                              </span>
                            ) : hot ? (
                              <span className="absolute top-1.5 left-1.5 text-[10px] font-black uppercase bg-[#fff0e6] text-[#c2410c] px-2 py-0.5 rounded-full flex items-center gap-0.5">
                                <Flame size={10} /> Mais pedido
                              </span>
                            ) : null}
                            {hasOptions(item.id) && (
                              <span className="absolute bottom-1.5 left-1.5 text-[10px] font-bold bg-white/95 text-[#1a1a1a] px-2 py-0.5 rounded-full">Monte o seu</span>
                            )}
                          </button>
                          <h3 className="px-1 font-bold text-[14px] leading-snug text-[#1a1a1a] line-clamp-2">{item.name}</h3>
                          {item.description && <p className="px-1 text-[11px] leading-snug text-[#7a7a7a] line-clamp-2">{item.description}</p>}
                          <div className="px-1 mt-auto flex items-baseline gap-1.5 flex-wrap">
                            <b className="text-[15px] text-[#d90b12]">{formatPrice(item.price)}</b>
                            {item.original_price && <span className="text-[11px] text-[#9a9a9a] line-through">{formatPrice(item.original_price)}</span>}
                          </div>
                          {coupons[item.id] && (
                            <p className="px-1 -mt-1 text-[11px] font-bold text-[#c2410c]">
                              {coupons[item.id].remaining === 1 ? 'Último cupom!' : `Restam ${coupons[item.id].remaining} cupons`}
                            </p>
                          )}
                          {isOwner ? null : (hasOptions(item.id) || plainQty(item.id) === 0) ? (
                            <button onClick={() => (hasOptions(item.id) ? setSheetItem(item) : handleAdd(item))} disabled={!open || otherCity}
                              className="h-9 rounded-xl border-[1.5px] border-[#d90b12] bg-white text-[#d90b12] text-[13px] font-bold flex items-center justify-center gap-1 hover:bg-[#fff3cc] active:scale-[0.97] disabled:border-gray-200 disabled:text-gray-400 disabled:bg-white transition-all">
                              <Plus size={14} /> {hasOptions(item.id) ? 'Escolher' : 'Adicionar'}
                              {qty > 0 && <span className="ml-1 min-w-[20px] h-5 px-1.5 rounded-full bg-[#d90b12] text-white text-[11px] font-black flex items-center justify-center">{qty}</span>}
                            </button>
                          ) : (
                            <div className="h-9 rounded-xl border-[1.5px] border-[#d90b12] flex items-center justify-between px-1">
                              <button onClick={() => updateQty(item.id, plainQty(item.id) - 1)} aria-label={`Diminuir ${item.name}`}
                                className="w-8 h-8 rounded-lg text-[#d90b12] flex items-center justify-center hover:bg-[#fff3cc]"><Minus size={15} /></button>
                              <b className="text-[#d90b12] tabular-nums">{plainQty(item.id)}</b>
                              <button onClick={() => handleAdd(item)} aria-label={`Aumentar ${item.name}`}
                                className="w-8 h-8 rounded-lg text-[#d90b12] flex items-center justify-center hover:bg-[#fff3cc]"><Plus size={15} /></button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}

          {/* Espaço para a última categoria conseguir chegar ao topo ao tocar na aba */}
          {!loadingMenu && categories.length > 1 && reviews.length === 0 && <div aria-hidden className="h-[45vh]" />}

          {/* Avaliações dos clientes */}
          {reviews.length > 0 && (
            <section id="avaliacoes" className="mt-9 scroll-mt-20 animate-fade-in-up">
              <div className="flex items-end justify-between mb-3">
                <h2 className="text-[17px] font-black tracking-tight text-[#1a1a1a]">Avaliações</h2>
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
        </main>
      </div>

      {sheetItem && (
        <ItemSheet
          item={sheetItem}
          groups={optionGroups[sheetItem.id] ?? []}
          hot={bestIds.has(sheetItem.id)}
          disabled={isOwner || !open || otherCity}
          disabledText={isOwner ? 'Conta de estabelecimento' : otherCity ? 'Loja de outra cidade' : 'Loja fechada'}
          onClose={() => setSheetItem(null)}
          onAdd={p => { handleAdd(sheetItem, p); setSheetItem(null); }}
        />
      )}

      {!isOwner && <FloatingCart />}
    </div>
  );
}
