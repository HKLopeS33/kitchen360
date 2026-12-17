import type { ReactNode } from 'react';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3, ChefHat, CreditCard, ExternalLink, LogOut, MessageCircle, Package, Plus, Settings, Share2, Store, Tag, UtensilsCrossed,
} from 'lucide-react';
import { useAuth } from '../helpers/useAuth';
import { useMyRestaurant } from '../helpers/useRestaurants';
import { catalogWords } from '../lib/categories';
import type { Restaurant } from '../lib/supabase';
import logo from '../assets/logo.webp';

export type DashTab = 'pedidos' | 'cardapio' | 'promocoes';

/** Situação da assinatura em uma linha (bolinha + texto). */
function subscriptionInfo(r: Restaurant) {
  const status = r.subscription_status ?? 'trial';
  const ref = status === 'trial' ? r.trial_ends_at : (r as any).subscription_active_until;
  const days = ref ? Math.ceil((new Date(ref).getTime() - Date.now()) / 86400000) : null;
  if (status === 'suspended') return { dot: 'bg-red-500 animate-pulse', text: 'Suspensa' };
  if (days !== null && days < 0) return { dot: 'bg-red-500 animate-pulse', text: 'Vencida' };
  if (status === 'trial') return { dot: 'bg-blue-400', text: `Teste · ${days ?? 0}d` };
  if (days !== null && days <= 10) return { dot: 'bg-yellow-400', text: `Vence em ${days}d` };
  return { dot: 'bg-[#1b7a3a]', text: 'Ativa' };
}

/**
 * Menu lateral do estabelecimento no computador (telas de 1280px ou mais).
 * No painel recebe a loja e as abas por props; nas outras páginas busca sozinho.
 */
export function StoreSidebar({ store, tab, onTab, onToggleOpen, toggling, newOrders = 0, onShare }: {
  store?: Restaurant | null; tab?: DashTab; onTab?: (t: DashTab) => void;
  onToggleOpen?: () => void; toggling?: boolean; newOrders?: number; onShare?: () => void;
}) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const own = useMyRestaurant(store === undefined ? user?.id ?? null : null);
  const [busy, setBusy] = useState(false);
  const r = store === undefined ? own.restaurant : store;
  const words = catalogWords(r?.category);
  const onDash = pathname === '/meu-restaurante';

  async function toggle() {
    if (onToggleOpen) { onToggleOpen(); return; }
    if (!r) return;
    setBusy(true);
    await own.toggleOpenToday(!r.is_open_today);
    setBusy(false);
  }

  const goTab = (t: DashTab) => {
    if (onDash && onTab) { onTab(t); window.scrollTo({ top: 0 }); }
    else navigate(t === 'pedidos' ? '/meu-restaurante' : `/meu-restaurante?aba=${t}`);
  };

  const item = (on: boolean) =>
    `w-full flex items-center gap-3 h-10 px-3 rounded-xl text-[14px] font-semibold transition ${on ? 'bg-[#fdecec] text-[#c4080f]' : 'text-[#444] hover:bg-[#f7f5f0] hover:text-[#1a1a1a]'}`;
  const icon = (on: boolean) => (on ? 'text-[#d90b12]' : 'text-[#999]');

  type Entry = { label: string; Icon: typeof Package; tab?: DashTab; to?: string; badge?: ReactNode };
  const sections: { title: string; items: Entry[] }[] = [
    { title: 'Operação', items: [
      { label: 'Gestor de pedidos', Icon: Package, tab: 'pedidos',
        badge: newOrders > 0 ? <span className="ml-auto min-w-[20px] h-5 px-1.5 rounded-full bg-[#d90b12] text-white text-[11px] font-black flex items-center justify-center animate-pulse">{newOrders}</span> : null },
      { label: 'Pedido de balcão', Icon: ChefHat, to: '/balcao' },
      { label: 'Conversas do WhatsApp', Icon: MessageCircle, to: '/conversas' },
    ] },
    { title: 'Loja', items: [
      { label: `Editor de ${words.Title.toLowerCase()}`, Icon: UtensilsCrossed, tab: 'cardapio' },
      { label: 'Promoções', Icon: Tag, tab: 'promocoes' },
      { label: 'Dados da loja', Icon: Store, to: '/configuracoes/estabelecimento' },
    ] },
    { title: 'Negócio', items: [
      { label: 'Relatórios e vendas', Icon: BarChart3, to: '/configuracoes/relatorios' },
      { label: 'Configurações', Icon: Settings, to: '/configuracoes' },
      { label: 'Assinatura', Icon: CreditCard, to: '/assinatura',
        badge: r ? (() => { const s = subscriptionInfo(r); return <span className="ml-auto flex items-center gap-1.5 text-[11px] font-semibold text-[#888]"><span className={`w-2 h-2 rounded-full ${s.dot}`} />{s.text}</span>; })() : null },
    ] },
  ];

  return (
    <aside className="hidden xl:flex fixed inset-y-0 left-0 z-40 w-[260px] flex-col bg-white border-r border-[#ece7dc]">
      <div className="px-5 pt-5 pb-4">
        <Link to="/restaurantes"><img src={logo} alt="PaPum" className="h-9 w-auto object-contain" /></Link>
      </div>

      {r && (
        <div className="px-4 space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1 h-11 px-3 rounded-xl border border-[#ece7dc] flex items-center gap-2">
              {r.image_url ? <img src={r.image_url} alt="" className="w-6 h-6 rounded-md object-cover shrink-0" /> : <Store size={16} className="text-[#999] shrink-0" />}
              <span className="text-[13px] font-bold text-[#1a1a1a] truncate">{r.name}</span>
            </div>
            <Link to="/balcao" title="Novo pedido de balcão" aria-label="Novo pedido de balcão"
              className="w-11 h-11 rounded-xl bg-[#d90b12] hover:bg-[#b8070d] text-white flex items-center justify-center shrink-0 shadow-[0_2px_10px_rgba(217,11,18,0.25)]">
              <Plus size={20} />
            </Link>
          </div>
          <button type="button" onClick={() => void toggle()} disabled={toggling || busy}
            className={`w-full h-10 px-3 rounded-xl flex items-center gap-2 text-[13px] font-bold transition disabled:opacity-60 ${r.is_open_today ? 'bg-[#e6f6ea] text-[#1b7a3a] hover:bg-[#d8f0df]' : 'bg-[#fdecec] text-[#c4080f] hover:bg-[#fadede]'}`}>
            <span className={`w-2 h-2 rounded-full ${r.is_open_today ? 'bg-[#1b7a3a]' : 'bg-[#d90b12]'}`} />
            {r.is_open_today ? 'Loja aberta' : 'Loja fechada'}
            <span className="ml-auto text-[11px] font-semibold opacity-70">{r.is_open_today ? 'Fechar' : 'Abrir'}</span>
          </button>
          <div className="grid grid-cols-2 gap-2">
            <Link to={`/restaurantes/${r.id}`} target="_blank"
              className="h-14 rounded-xl border border-[#ece7dc] hover:border-[#ccc] flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-[#555]">
              <ExternalLink size={15} /> Ver {words.Title.toLowerCase()}
            </Link>
            {onShare ? (
              <button type="button" onClick={onShare}
                className="h-14 rounded-xl border border-[#ece7dc] hover:border-[#ccc] flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-[#555]">
                <Share2 size={15} /> Compartilhar
              </button>
            ) : (
              <Link to="/meu-restaurante?compartilhar=1"
                className="h-14 rounded-xl border border-[#ece7dc] hover:border-[#ccc] flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-[#555]">
                <Share2 size={15} /> Compartilhar
              </Link>
            )}
          </div>
        </div>
      )}

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-4">
        {sections.map(s => (
          <div key={s.title}>
            <p className="px-3 mb-1 text-[11px] font-black uppercase tracking-wider text-[#bbb]">{s.title}</p>
            <div className="space-y-0.5">
              {s.items.map(e => {
                const on = e.tab ? onDash && (tab ?? 'pedidos') === e.tab : pathname === e.to;
                const body = <><e.Icon size={17} className={icon(on)} /><span className="truncate">{e.label}</span>{e.badge}</>;
                return e.tab
                  ? <button key={e.label} type="button" onClick={() => goTab(e.tab!)} className={item(on)}>{body}</button>
                  : <Link key={e.label} to={e.to!} className={item(on)}>{body}</Link>;
              })}
            </div>
          </div>
        ))}
      </nav>

      {user && (
        <div className="border-t border-[#ece7dc] p-3 flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-full bg-[#d90b12] text-white text-sm font-bold flex items-center justify-center uppercase shrink-0">{user.name?.trim()?.[0] ?? 'P'}</span>
          <Link to="/meus-dados" className="min-w-0 flex-1">
            <span className="block text-[13px] font-bold text-[#1a1a1a] truncate">{user.name ?? 'Minha conta'}</span>
            <span className="block text-[11px] text-[#999] truncate">{user.email}</span>
          </Link>
          <button type="button" title="Sair" aria-label="Sair" onClick={async () => { await logout(); navigate('/login'); }}
            className="w-9 h-9 rounded-xl text-[#999] hover:text-red-500 hover:bg-red-50 flex items-center justify-center shrink-0">
            <LogOut size={16} />
          </button>
        </div>
      )}
    </aside>
  );
}

/** Páginas do estabelecimento: menu lateral no computador, conteúdo ao lado. */
export function StoreFrame({ children }: { children: ReactNode }) {
  return (
    <>
      <StoreSidebar />
      <div className="xl:pl-[260px]">{children}</div>
    </>
  );
}
