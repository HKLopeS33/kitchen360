import { Clock, Search, UtensilsCrossed, ShoppingCart, ChevronDown, Package, User, LogOut, Store, ShieldCheck, Bike, Flame, Timer, X, Zap, Star } from 'lucide-react';
import { useState, useRef, useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useRestaurants } from '../helpers/useRestaurants';
import { useAuth } from '../helpers/useAuth';
import { useCart } from '../helpers/useCart';
import { CATEGORIES, getCategory, type Category } from '../lib/categories';
import type { Restaurant } from '../lib/supabase';
import logo from '../assets/logo.webp';
import { Footer } from '../components/Footer';
import { PromotionsCarousel } from '../components/PromotionsCarousel';
import { FirstOrderBanner } from '../helpers/firstOrder';
import { NotificationBell } from '../components/NotificationBell';
import { OwnerMenu } from '../components/OwnerMenu';
import { InstallBanner } from '../components/InstallBanner';
import { RatingBadge } from '../components/Stars';
import { BottomNav } from '../components/BottomNav';
import { CityPicker } from '../components/CityPicker';
import { useCity } from '../helpers/useCity';
import { shippingLabel } from '../helpers/freeShipping';
import { isOpenNow, openLabel, useNow } from '../helpers/storeHours';
import { isFeatured } from '../helpers/useReviews';

type QuickFilter = 'todos' | 'aberto' | 'frete' | 'promo';

function formatTime(time: string) {
  return time?.slice(0, 5) ?? '--:--';
}

/** Gutter lateral único da página: 16px + área segura do aparelho. */
const GUTTER = 'px-[calc(env(safe-area-inset-left,0px)+1rem)] sm:px-6';
const CONTAINER = `max-w-2xl lg:max-w-3xl mx-auto ${GUTTER}`;

function Chip({ active, onClick, icon, children }: { active: boolean; onClick: () => void; icon: ReactNode; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`shrink-0 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full text-[13px] font-semibold whitespace-nowrap border ${
        active
          ? 'bg-[#d90b12] border-[#d90b12] text-white'
          : 'bg-white border-[#ebe6dc] text-[#3d3d3d] hover:border-[#f2cf73]'
      }`}
    >
      {icon}
      {children}
    </button>
  );
}

/** Quadradinho de categoria com ícone (rolagem horizontal). */
function CategoryTile({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: ReactNode; label: string }) {
  return (
    <button onClick={onClick} aria-pressed={active} className="shrink-0 w-[68px] flex flex-col items-center gap-1.5 group">
      <span className={`w-14 h-14 rounded-[18px] flex items-center justify-center transition-colors ${
        active ? 'bg-[#d90b12] text-white shadow-[0_6px_16px_rgba(217,11,18,0.3)]' : 'bg-white text-[#d90b12] shadow-[0_2px_8px_rgba(40,20,10,0.06)] group-hover:bg-[#fff7dc]'
      }`}>
        {icon}
      </span>
      <span className={`text-[12px] leading-tight text-center ${active ? 'font-bold text-[#d90b12]' : 'font-semibold text-[#3d3d3d]'}`}>{label}</span>
    </button>
  );
}

/** Card grande de loja em destaque (carrossel). */
function FeaturedCard({ r }: { r: Restaurant }) {
  const cat = getCategory(r.category);
  const CatIcon = cat.icon;
  return (
    <Link to={`/restaurantes/${r.id}`}
      className="shrink-0 w-[180px] bg-white rounded-[20px] overflow-hidden shadow-[0_4px_14px_rgba(40,20,10,0.07)] card-hover">
      <div className={`relative h-[100px] bg-gradient-to-br from-[#3a1f0f] to-[#8a4a1a] ${isOpenNow(r) ? '' : 'grayscale'}`}>
        {r.image_url
          ? <img src={r.image_url} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
          : <div className="w-full h-full flex items-center justify-center"><CatIcon size={40} className="text-white/85" /></div>}
        {isFeatured(r.featured_until) ? (
          <span className="absolute top-2 left-2 inline-flex items-center gap-1 bg-[#d90b12] text-white text-[10px] font-black px-2 py-1 rounded-lg">
            <Zap size={10} className="fill-[#ffd000] text-[#ffd000]" /> {(r.featured_label || 'Destaque').toUpperCase()}
          </span>
        ) : r.free_shipping ? (
          <span className="absolute top-2 left-2 bg-[#d90b12] text-white text-[10px] font-black px-2 py-1 rounded-lg">{Number(r.free_shipping_min) > 0 ? `FRETE GRÁTIS +R$ ${Number(r.free_shipping_min).toFixed(2).replace('.', ',').replace(',00', '')}` : 'FRETE GRÁTIS'}</span>
        ) : null}
      </div>
      <div className="px-3 pt-2.5 pb-3">
        <p className="font-bold text-[14px] text-[#1a1a1a] truncate">{r.name}</p>
        <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-[#5e5e5e]">
          {r.rating_count ? (
            <><Star size={12} className="fill-[#ffb800] text-[#ffb800]" /><b className="text-[#1a1a1a]">{Number(r.rating_avg).toFixed(1).replace('.', ',')}</b><span className="text-[#c9c9c9]">·</span></>
          ) : null}
          {isOpenNow(r) ? `${r.delivery_time_min}–${r.delivery_time_max} min` : <span className="text-[#b4453a] font-semibold">{openLabel(r).label}</span>}
        </p>
      </div>
    </Link>
  );
}

export function Restaurants() {
  const { city } = useCity();
  const { restaurants, isLoading } = useRestaurants(city);
  // Aberto = chave "Aberto" ligada E dentro do horário (atualiza a cada minuto).
  const now = useNow();
  const openNow = (r: Restaurant) => isOpenNow(r, now);
  const { user, logout } = useAuth();
  const { totalItems } = useCart();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<Category | 'todos'>('todos');
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('todos');
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const isOwner = user?.role === 'restaurant_owner';

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const toggleQuick = (f: QuickFilter) => setQuickFilter(cur => (cur === f ? 'todos' : f));

  const q = search.trim().toLowerCase();
  const filtered = restaurants
    .filter(r =>
      (category === 'todos' || r.category === category) &&
      (quickFilter !== 'aberto' || openNow(r)) &&
      (quickFilter !== 'frete' || r.free_shipping) &&
      (quickFilter !== 'promo' || !!r.promo_text) &&
      (!q || r.name.toLowerCase().includes(q) || (r.description ?? '').toLowerCase().includes(q))
    )
    // Abertas primeiro; entre elas, as lojas em destaque (impulsionadas pelo admin).
    .sort((a, b) => Number(openNow(b)) - Number(openNow(a))
      || Number(isFeatured(b.featured_until)) - Number(isFeatured(a.featured_until)));

  const openCount = restaurants.filter(openNow).length;
  const hasFilters = category !== 'todos' || quickFilter !== 'todos' || !!q;

  // "Em destaque": lojas impulsionadas; sem nenhuma, as abertas com foto (mais bem avaliadas primeiro).
  const boosted = restaurants.filter(r => isFeatured(r.featured_until));
  const featured = (boosted.length ? boosted : restaurants.filter(r => openNow(r) && r.image_url))
    .sort((a, b) => Number(openNow(b)) - Number(openNow(a)) || Number(b.rating_avg ?? 0) - Number(a.rating_avg ?? 0))
    .slice(0, 8);

  const headerBtn = 'relative flex items-center justify-center w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white';

  return (
    <div className="min-h-screen bg-[#f7f5f0]">
      {/* Cabeçalho vermelho com busca */}
      <header className="bg-[#d90b12] rounded-b-[28px] shadow-[0_8px_24px_rgba(217,11,18,0.18)]">
        <div className={`${CONTAINER} pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] pb-5 flex flex-col gap-3.5`}>
          <div className="flex items-center justify-between gap-3">
            <Link to="/" className="flex items-center min-w-0">
              <img src={logo} alt="Pá Pum" width={60} height={45} className="h-11 w-auto object-contain shrink-0 drop-shadow-[0_2px_4px_rgba(0,0,0,0.25)]" />
            </Link>

            <div className="flex items-center gap-2 shrink-0">
              <span className="inline-flex min-w-0"><CityPicker /></span>
              {user ? (
                isOwner ? (
                  <>
                    <Link to="/meu-restaurante" className="flex items-center gap-1.5 h-10 px-3 rounded-full bg-white text-sm font-semibold text-[#d90b12]">
                      <UtensilsCrossed size={15} /> <span className="hidden sm:inline">Meu estabelecimento</span><span className="sm:hidden">Painel</span>
                    </Link>
                    <NotificationBell userId={user.id} />
                    <OwnerMenu />
                  </>
                ) : (
                  <>
                    <NotificationBell userId={user.id} />
                    <Link to="/cart" className={`${headerBtn} hidden sm:flex`} aria-label="Carrinho">
                      <ShoppingCart size={18} />
                      {totalItems > 0 && (
                        <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#ffd000] ring-2 ring-[#d90b12] text-[#1a1a1a] text-[10px] font-black flex items-center justify-center leading-none">
                          {totalItems}
                        </span>
                      )}
                    </Link>
                    <div className="relative" ref={menuRef}>
                      <button
                        onClick={() => setMenuOpen(o => !o)}
                        aria-label="Minha conta"
                        className="flex items-center gap-1 h-10 pl-1 pr-2 rounded-full bg-white/15 hover:bg-white/25 text-white"
                      >
                        <span className="w-8 h-8 rounded-full bg-white text-[#d90b12] text-sm font-black flex items-center justify-center uppercase">
                          {user.name?.trim()?.[0] ?? <User size={15} />}
                        </span>
                        <ChevronDown size={14} className={`transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
                      </button>
                      {menuOpen && (
                        <div className="absolute right-0 top-full mt-2 w-56 bg-white rounded-2xl shadow-[var(--shadow-lg)] border border-gray-100 py-1.5 z-40 animate-scale-in">
                          <div className="px-4 py-2.5 border-b border-gray-100 mb-1">
                            <p className="text-sm font-bold text-[#1a1a1a] truncate">{user.name ?? 'Minha conta'}</p>
                          </div>
                          <Link to="/meus-pedidos" onClick={() => setMenuOpen(false)}
                            className="flex items-center gap-2.5 px-4 py-2.5 text-sm text-[#444] hover:bg-[#f7f5f0]">
                            <Package size={15} className="text-[#e8590c]" /> Pedidos
                          </Link>
                          <Link to="/meus-dados" onClick={() => setMenuOpen(false)}
                            className="flex items-center gap-2.5 px-4 py-2.5 text-sm text-[#444] hover:bg-[#f7f5f0]">
                            <User size={15} className="text-[#e8590c]" /> Meu perfil
                          </Link>
                          {user.role === 'admin' && (
                            <Link to="/admin" onClick={() => setMenuOpen(false)}
                              className="flex items-center gap-2.5 px-4 py-2.5 text-sm font-semibold text-[#d90b12] hover:bg-[#fff3cc]">
                              <ShieldCheck size={15} className="text-[#e8590c]" /> Painel administrativo
                            </Link>
                          )}
                          <div className="border-t border-gray-100 my-1" />
                          <button
                            onClick={() => { setMenuOpen(false); logout(); }}
                            className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-red-500 hover:bg-red-50"
                          >
                            <LogOut size={15} /> Sair
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                )
              ) : (
                <Link to="/login" className="h-10 px-4 rounded-full bg-white text-[#d90b12] text-sm font-bold flex items-center">
                  Entrar
                </Link>
              )}
            </div>
          </div>

          <label className="flex items-center gap-2.5 h-12 px-4 bg-white rounded-2xl shadow-[0_6px_18px_rgba(0,0,0,0.12)] focus-within:ring-4 focus-within:ring-[#ffd000]/60">
            <Search size={18} className="text-[#8a8a8a] shrink-0" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Buscar lanche, pizza, mercado…"
              aria-label="Buscar estabelecimento"
              className="flex-1 min-w-0 bg-transparent outline-none text-[15px] text-[#1a1a1a] placeholder:text-[#7a7a7a]"
            />
            {search && (
              <button onClick={() => setSearch('')} aria-label="Limpar busca" className="shrink-0 w-7 h-7 -mr-1 rounded-full bg-[#fff7dc] text-[#6b6b6b] flex items-center justify-center">
                <X size={14} />
              </button>
            )}
          </label>
        </div>
      </header>

      <main className={`${CONTAINER} pt-5 ${isOwner ? 'pb-10' : 'pb-28'} flex flex-col gap-6`}>
        <InstallBanner />

        {user?.role !== 'restaurant_owner' && user?.role !== 'admin' && <FirstOrderBanner userKey={user?.id ?? 'anon'} />}
        <PromotionsCarousel />

        {/* Categorias com ícone */}
        <section aria-label="Categorias" className="flex gap-3 overflow-x-auto scrollbar-none -mx-4 px-4 sm:mx-0 sm:px-0 animate-fade-in-up">
          <CategoryTile active={category === 'todos'} onClick={() => setCategory('todos')} icon={<Store size={24} />} label="Todos" />
          {CATEGORIES.map(c => {
            const Icon = c.icon;
            return <CategoryTile key={c.id} active={category === c.id} onClick={() => setCategory(cur => cur === c.id ? 'todos' : c.id)} icon={<Icon size={24} />} label={c.label} />;
          })}
        </section>

        {/* Em destaque */}
        {!hasFilters && !isLoading && featured.length > 0 && (
          <section className="flex flex-col gap-3 animate-fade-in-up">
            <div className="flex items-baseline justify-between">
              <h2 className="text-xl font-black tracking-tight text-[#1a1a1a]">Em destaque</h2>
              <span className="text-xs text-[#5e5e5e]">{openCount} {openCount === 1 ? 'aberto' : 'abertos'} agora</span>
            </div>
            <div className="flex gap-3 overflow-x-auto scrollbar-none -mx-4 px-4 sm:mx-0 sm:px-0 pb-1">
              {featured.map(r => <FeaturedCard key={r.id} r={r} />)}
            </div>
          </section>
        )}

        {/* Lista */}
        <section className="flex flex-col gap-3">
          <div className="flex items-end justify-between gap-3">
            <h2 className="text-xl font-black tracking-tight text-[#1a1a1a]">
              {hasFilters ? 'Resultados' : category === 'todos' ? 'Todos os estabelecimentos' : getCategory(category).labelPlural}
            </h2>
            {!isLoading && <span className="text-xs text-[#5e5e5e] shrink-0 pb-0.5">{filtered.length} {filtered.length === 1 ? 'local' : 'locais'}</span>}
          </div>

          <div className="flex gap-2 overflow-x-auto scrollbar-none -mx-4 px-4 sm:mx-0 sm:px-0">
            <Chip active={quickFilter === 'aberto'} onClick={() => toggleQuick('aberto')} icon={<span className={`w-2 h-2 rounded-full ${quickFilter === 'aberto' ? 'bg-white' : 'bg-[#2e9e4f]'}`} />}>
              Aberto agora
            </Chip>
            <Chip active={quickFilter === 'frete'} onClick={() => toggleQuick('frete')} icon={<Bike size={15} />}>
              Frete grátis
            </Chip>
            <Chip active={quickFilter === 'promo'} onClick={() => toggleQuick('promo')} icon={<Flame size={15} />}>
              Promoções
            </Chip>
          </div>

          {isLoading ? (
            [1, 2, 3].map(i => (
              <div key={i} className="bg-white rounded-[18px] p-3 flex gap-3">
                <div className="skeleton w-[72px] h-[72px] shrink-0" />
                <div className="flex-1 space-y-2 py-1">
                  <div className="skeleton h-4 rounded w-2/3" />
                  <div className="skeleton h-3 rounded w-1/2" />
                  <div className="skeleton h-3 rounded w-3/4" />
                </div>
              </div>
            ))
          ) : filtered.length === 0 ? (
            <div className="text-center py-14 px-6 bg-white rounded-[18px] animate-fade-in">
              <div className="w-14 h-14 rounded-full bg-[#fff3cc] flex items-center justify-center mx-auto mb-3">
                <Search size={24} className="text-[#e8590c]" />
              </div>
              <p className="text-[#1a1a1a] font-semibold">Nenhum estabelecimento encontrado</p>
              <p className="text-sm text-[#5e5e5e] mt-1">
                {q ? 'Tente buscar por outro nome.' : 'Ainda não há estabelecimentos nessa categoria.'}
              </p>
              {hasFilters && (
                <button
                  onClick={() => { setSearch(''); setCategory('todos'); setQuickFilter('todos'); }}
                  className="mt-4 h-9 px-4 rounded-full bg-[#d90b12] text-white text-sm font-semibold"
                >
                  Limpar filtros
                </button>
              )}
            </div>
          ) : (
            filtered.map((restaurant, idx) => {
              const cat = getCategory(restaurant.category);
              const CatIcon = cat.icon;
              const status = openLabel(restaurant, now);
              const open = status.open;
              return (
                <Link
                  key={restaurant.id}
                  to={`/restaurantes/${restaurant.id}`}
                  style={{ animationDelay: `${Math.min(idx, 8) * 40}ms` }}
                  className={`flex gap-3 p-2.5 bg-white rounded-[18px] border card-hover animate-fade-in-up ${isFeatured(restaurant.featured_until) ? 'border-[#ffd000] ring-1 ring-[#ffd000]/60' : 'border-transparent shadow-[0_2px_10px_rgba(40,20,10,0.05)]'}`}
                >
                  {/* Foto */}
                  <div className={`relative w-[76px] h-[76px] shrink-0 rounded-[14px] overflow-hidden bg-[#fff7dc] ${open ? '' : 'grayscale opacity-60'}`}>
                    {restaurant.image_url ? (
                      <img src={restaurant.image_url} alt="" width={76} height={76} decoding="async"
                        loading={idx < 4 ? 'eager' : 'lazy'} fetchPriority={idx < 2 ? 'high' : 'auto'}
                        className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <CatIcon size={28} className="text-[#e8590c]" />
                      </div>
                    )}
                  </div>

                  {/* Informações */}
                  <div className="flex-1 min-w-0 flex flex-col">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-[15px] leading-snug font-bold text-[#1a1a1a] truncate">{restaurant.name}</h3>
                      <span className={`shrink-0 mt-0.5 inline-flex items-center gap-1 text-[11px] font-bold ${open ? 'text-[#1b7a3a]' : 'text-[#b4453a]'}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${open ? 'bg-[#2e9e4f]' : 'bg-[#d0675c]'}`} />
                        {status.label}
                      </span>
                    </div>

                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[#6b6b6b] min-w-0">
                      {!!restaurant.rating_count && (
                        <>
                          <RatingBadge avg={restaurant.rating_avg} count={restaurant.rating_count} className="shrink-0" />
                          <span className="text-[#c9c9c9]">•</span>
                        </>
                      )}
                      <span className="shrink-0">{cat.label}</span>
                      {open && (
                        <>
                          <span className="text-[#c9c9c9]">•</span>
                          <span className="shrink-0 inline-flex items-center gap-1">
                            <Timer size={12} /> {restaurant.delivery_time_min}–{restaurant.delivery_time_max} min
                          </span>
                        </>
                      )}
                    </p>

                    {restaurant.description && (
                      <p className="mt-1 text-xs text-[#5e5e5e] line-clamp-1">{restaurant.description}</p>
                    )}

                    {(restaurant.free_shipping || restaurant.promo_text || isFeatured(restaurant.featured_until)) && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {isFeatured(restaurant.featured_until) && (
                          <span className="inline-flex items-center gap-1 h-6 px-2 rounded-md bg-[#d90b12] text-white text-[11px] font-bold">
                            <Zap size={12} className="fill-[#ffd000] text-[#ffd000]" /> {restaurant.featured_label || 'Destaque'}
                          </span>
                        )}
                        {restaurant.free_shipping && (
                          <span className="inline-flex items-center gap-1 h-6 px-2 rounded-md bg-[#fff4e0] text-[#9a6408] text-[11px] font-bold">
                            <Bike size={12} /> {shippingLabel(restaurant)}
                          </span>
                        )}
                        {restaurant.promo_text && (
                          <span className="inline-flex items-center gap-1 h-6 px-2 rounded-md bg-[#fdecee] text-[#b5354b] text-[11px] font-bold max-w-full">
                            <Flame size={12} className="shrink-0" /> <span className="truncate">{restaurant.promo_text}</span>
                          </span>
                        )}
                      </div>
                    )}

                    {!open && (
                      <p className="mt-auto pt-1.5 flex items-center gap-1.5 text-[11px] text-[#6b6b6b] min-w-0">
                        <Clock size={11} /> Abre {formatTime(restaurant.open_time)}–{formatTime(restaurant.close_time)}
                      </p>
                    )}
                  </div>
                </Link>
              );
            })
          )}
        </section>
      </main>
      <Footer />
      {!isOwner && <BottomNav active="inicio" />}
    </div>
  );
}
