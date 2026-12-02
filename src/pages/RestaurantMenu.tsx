import { useParams, Link, useNavigate } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { ArrowLeft, Clock, MapPin, Phone, ShoppingCart, Plus, Minus, Tag, Bell, BellRing, Flame, Moon } from 'lucide-react';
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
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [loadingRestaurant, setLoadingRestaurant] = useState(true);

  const { items: rawMenuItems, isLoading: loadingMenu } = useMenuItems(id ?? null);
  const promotions = useRestaurantPromotions(id ?? null);
  // Itens já com o preço promocional aplicado (o banco cobra o mesmo valor).
  const menuItems = rawMenuItems.map(i => applyPromo(i, promotions));
  // Promoções sem item ligado (combos, avisos) aparecem como destaque no topo.
  const generalPromos = promotions.filter(p => !p.menu_item_id);
  const { items: cartItems, restaurantId, addItem, updateQty, totalItems, totalPrice } = useCart();
  const { user } = useAuth();
  const isOwner = user?.role === 'restaurant_owner';
  const bestCounts = useBestSellers(id ?? null);
  const reviews = useRestaurantReviews(id ?? null, 10);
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

  const getQty = (itemId: string) => cartItems.find(c => c.item.id === itemId)?.quantity ?? 0;

  const handleAdd = (item: MenuItem) => {
    if (isOwner) {
      toast.error('Contas de estabelecimento não podem fazer pedidos. Use uma conta de cliente.');
      return;
    }
    if (restaurantId && restaurantId !== item.restaurant_id) {
      toast('Seu carrinho tem itens de outro restaurante. Deseja limpar e adicionar este?', {
        action: {
          label: 'Sim, trocar',
          onClick: () => { addItem(item); toast.success(`${item.name} adicionado!`); },
        },
      });
      return;
    }
    addItem(item);
    toast.success(`${item.name} adicionado!`, { duration: 1500 });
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

  const available = menuItems.filter(i => i.available);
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

  return (
    <div className="min-h-screen bg-[#f7f5f0] pb-32">
      {/* Header */}
      <header className="bg-white border-b border-gray-100 sticky top-0 z-10">
        <div className="max-w-2xl lg:max-w-3xl mx-auto safe-px py-4 flex items-center gap-3">
          <button onClick={() => navigate('/restaurantes')} className="text-[#555] hover:text-[#1a1a1a] transition-colors">
            <ArrowLeft size={22} />
          </button>
          <span className="font-bold text-[#1a1a1a] truncate flex-1">{restaurant.name}</span>
          {!isOwner && totalItems > 0 && (
            <Link to="/cart" className="relative flex items-center gap-2 bg-[#d90b12] text-white px-4 py-2 rounded-xl text-sm font-semibold hover:bg-[#b8070d] transition-colors">
              <ShoppingCart size={16} />
              <span>{totalItems}</span>
              <span className="hidden sm:inline">· {formatPrice(totalPrice)}</span>
            </Link>
          )}
        </div>
      </header>

      <main className="max-w-2xl lg:max-w-3xl mx-auto safe-px pt-6 pb-24">
        {/* Restaurant info */}
        <div className="bg-white rounded-2xl shadow-sm overflow-hidden mb-6 animate-fade-in-up">
          {restaurant.image_url && (
            <img src={restaurant.image_url} alt={restaurant.name} fetchPriority="high" decoding="async" width={800} height={176} className="w-full h-44 object-cover" />
          )}
          <div className="p-5">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <h1 className="text-2xl font-black text-[#1a1a1a]">{restaurant.name}</h1>
                {restaurant.description && <p className="text-sm text-[#666] mt-1">{restaurant.description}</p>}
                {(!!restaurant.rating_count || isFeatured(restaurant.featured_until)) && (
                  <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                    {!!restaurant.rating_count && (
                      <a href="#avaliacoes" className="hover:underline"><RatingBadge avg={restaurant.rating_avg} count={restaurant.rating_count} /></a>
                    )}
                    {isFeatured(restaurant.featured_until) && (
                      <span className="inline-flex items-center gap-1 h-6 px-2 rounded-md bg-[#d90b12] text-white text-[11px] font-bold">⚡ {restaurant.featured_label || 'Destaque'}</span>
                    )}
                  </div>
                )}
              </div>
              <span className={`shrink-0 px-3 py-1 rounded-full text-xs font-bold ${
                restaurant.is_open_today ? 'bg-[#e6f6ea] text-[#1b7a3a]' : 'bg-red-50 text-red-600'
              }`}>
                {restaurant.is_open_today ? 'Aberto' : 'Fechado'}
              </span>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-[#777]">
              <span className="flex items-center gap-1.5"><Clock size={14} className="text-[#e8590c]" />{formatTime(restaurant.open_time)} – {formatTime(restaurant.close_time)}</span>
              {restaurant.address && <span className="flex items-center gap-1.5"><MapPin size={14} className="text-[#e8590c]" />{restaurant.address}</span>}
              {restaurant.phone && <span className="flex items-center gap-1.5"><Phone size={14} className="text-[#e8590c]" />{restaurant.phone}</span>}
            </div>
          </div>
        </div>

        {/* Loja fechada: informa o horário e oferece aviso quando abrir */}
        {!restaurant.is_open_today && (
          <div className="rounded-2xl p-4 mb-5 bg-gradient-to-br from-[#fff8e8] to-[#fff3d6] border border-[#f3e2b3] animate-fade-in-up">
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-full bg-white/80 text-[#b7791f] flex items-center justify-center shrink-0"><Moon size={18} /></span>
              <div className="flex-1 min-w-0">
                <p className="font-bold text-[#5c3d00]">Fechado no momento</p>
                <p className="text-sm text-[#7a5a1a] mt-0.5">
                  Funciona das <b>{formatTime(restaurant.open_time)}</b> às <b>{formatTime(restaurant.close_time)}</b>. Dá uma olhada no cardápio e já escolhe o seu pedido.
                </p>
              </div>
            </div>
            {!isOwner && (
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

        {generalPromos.length > 0 && (
          <div className="flex gap-3 overflow-x-auto pb-2 mb-5 -mx-4 px-4 sm:mx-0 sm:px-0 scrollbar-none">
            {generalPromos.map(p => (
              <div key={p.id} className="shrink-0 w-64 rounded-2xl bg-gradient-to-br from-orange-400 to-orange-500 text-white p-4">
                <div className="flex items-center gap-2">
                  <Tag size={14} />
                  {p.badge && <span className="text-xs font-black uppercase">{p.badge}</span>}
                </div>
                <p className="mt-1 font-bold leading-tight">{p.title}</p>
                {p.description && <p className="mt-1 text-xs text-white/85 line-clamp-2">{p.description}</p>}
                {p.promo_price && (
                  <p className="mt-2 text-sm">
                    {p.original_price && <span className="line-through text-white/70 mr-1.5">{formatPrice(p.original_price)}</span>}
                    <span className="font-black">{formatPrice(p.promo_price)}</span>
                  </p>
                )}
              </div>
            ))}
          </div>
        )}

        {loadingMenu ? (
          <div className="space-y-4">
            {[1, 2, 3].map(i => (
              <div key={i} className="bg-white rounded-2xl p-4">
                <div className="skeleton h-4 rounded w-1/3 mb-4" />
                <div className="skeleton h-16 rounded mb-2" />
                <div className="skeleton h-16 rounded" />
              </div>
            ))}
          </div>
        ) : categories.length === 0 ? (
          <div className="text-center py-16 text-[#aaa]">
            <p className="text-lg">Nenhum item no cardápio ainda.</p>
          </div>
        ) : (
          <div className="space-y-6">
            {categories.map((cat, ci) => (
              <div key={cat} className="animate-fade-in-up" style={{ animationDelay: `${ci * 60}ms` }}>
                {cat === '__best' ? (
                  <h2 className="text-xs font-black uppercase tracking-widest text-[#d9480f] mb-3 px-1 flex items-center gap-1.5">
                    <Flame size={13} /> Mais pedidos
                  </h2>
                ) : cat === '__promo' ? (
                  <h2 className="text-xs font-black uppercase tracking-widest text-orange-500 mb-3 px-1 flex items-center gap-1.5">
                    <Tag size={13} /> Em promoção
                  </h2>
                ) : (
                  <h2 className="text-xs font-black uppercase tracking-widest text-[#e8590c] mb-3 px-1">{cat}</h2>
                )}
                <div className="space-y-3">
                  {grouped[cat].map(item => {
                    const qty = getQty(item.id);
                    return (
                      <div key={`${cat}-${item.id}`} className="bg-white rounded-2xl shadow-sm p-4 flex gap-4 card-hover">
                        {item.image_url ? (
                          <img src={item.image_url} alt={item.name} loading="lazy" decoding="async" width={96} height={96} className="w-24 h-24 object-cover rounded-xl shrink-0" />
                        ) : (
                          <div aria-hidden className="w-24 h-24 rounded-xl shrink-0 bg-gradient-to-br from-[#fff8e3] to-[#ffefc2] flex items-center justify-center text-4xl">
                            {categoryEmoji(item.category, item.name)}
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start gap-2">
                            <h3 className="font-bold text-[#1a1a1a] flex-1 min-w-0">{item.name}</h3>
                            {bestIds.has(item.id) && cat !== '__best' && !item.original_price && (
                              <span className="shrink-0 text-[10px] font-black uppercase bg-[#fff0e6] text-[#d9480f] px-2 py-0.5 rounded-full flex items-center gap-0.5">
                                <Flame size={10} /> Mais pedido
                              </span>
                            )}
                            {item.original_price && (
                              <span className="shrink-0 text-[10px] font-black uppercase bg-orange-50 text-orange-500 px-2 py-0.5 rounded-full">
                                {item.promo_badge || `${Math.round((1 - item.price / item.original_price) * 100)}% OFF`}
                              </span>
                            )}
                          </div>
                          {item.description && <p className="text-xs text-[#888] mt-0.5 line-clamp-2">{item.description}</p>}
                          <div className="flex items-center justify-between mt-3">
                            <span className="flex items-baseline gap-1.5">
                              {item.original_price && (
                                <span className="text-xs text-[#aaa] line-through">{formatPrice(item.original_price)}</span>
                              )}
                              <span className={`font-black ${item.original_price ? 'text-orange-500' : 'text-[#d90b12]'}`}>{formatPrice(item.price)}</span>
                            </span>
                            {isOwner ? (
                              <span className="text-xs text-[#bbb] italic">Conta de estabelecimento</span>
                            ) : qty === 0 ? (
                              <button
                                onClick={() => handleAdd(item)}
                                disabled={!restaurant.is_open_today}
                                className="flex items-center gap-1.5 bg-gradient-to-b from-[#c4080f] to-[#d90b12] disabled:from-gray-200 disabled:to-gray-200 disabled:text-gray-400 text-white text-sm font-semibold px-4 py-2 rounded-xl shadow-[0_2px_10px_rgba(217,11,18,0.25)] hover:brightness-110 active:scale-95 transition-all"
                              >
                                <Plus size={15} /> Adicionar
                              </button>
                            ) : (
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={() => updateQty(item.id, qty - 1)}
                                  className="w-8 h-8 rounded-xl bg-[#fff3cc] text-[#d90b12] flex items-center justify-center hover:bg-[#ffe7a0] transition-colors"
                                >
                                  <Minus size={15} />
                                </button>
                                <span className="font-black text-[#d90b12] w-5 text-center">{qty}</span>
                                <button
                                  onClick={() => handleAdd(item)}
                                  className="w-8 h-8 rounded-xl bg-[#d90b12] text-white flex items-center justify-center hover:bg-[#b8070d] transition-colors"
                                >
                                  <Plus size={15} />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
        {/* Avaliações dos clientes */}
        {reviews.length > 0 && (
          <section id="avaliacoes" className="mt-8 scroll-mt-20 animate-fade-in-up">
            <div className="flex items-end justify-between px-1 mb-3">
              <h2 className="text-xs font-black uppercase tracking-widest text-[#e8590c]">Avaliações</h2>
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

      {!isOwner && <FloatingCart />}
    </div>
  );
}
