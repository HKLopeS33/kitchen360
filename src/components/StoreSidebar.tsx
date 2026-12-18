import type { ReactNode } from 'react';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3, ChefHat, CreditCard, ExternalLink, Home, LogOut, MessageCircle, Package, Settings, Share2, Tag, UtensilsCrossed,
} from 'lucide-react';
import { useAuth } from '../helpers/useAuth';
import { useMyRestaurant } from '../helpers/useRestaurants';
import { catalogWords } from '../lib/categories';
import type { Restaurant } from '../lib/supabase';

export type DashTab = 'inicio' | 'pedidos' | 'cardapio' | 'promocoes';

/** Situação da assinatura em uma linha (bolinha + texto). */
export function subscriptionInfo(r: Restaurant) {
  const status = r.subscription_status ?? 'trial';
  const ref = status === 'trial' ? r.trial_ends_at : (r as any).subscription_active_until;
  const days = ref ? Math.ceil((new Date(ref).getTime() - Date.now()) / 86400000) : null;
  if (status === 'suspended') return { dot: 'bg-[#ffb3b3] animate-pulse', text: 'Suspensa' };
  if (days !== null && days < 0) return { dot: 'bg-[#ffb3b3] animate-pulse', text: 'Vencida' };
  if (status === 'trial') return { dot: 'bg-[#9cc8ff]', text: `Teste · ${days ?? 0}d` };
  if (days !== null && days <= 10) return { dot: 'bg-[#ffd000]', text: `Vence em ${days}d` };
  return { dot: 'bg-[#7ee2a0]', text: 'Ativa' };
}

/**
 * Menu lateral vermelho do estabelecimento no computador (telas de 1280px ou mais).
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
    else navigate(`/meu-restaurante?aba=${t}`);
  };

  type Entry = { label: string; Icon: typeof Package; tab?: DashTab; to?: string; badge?: ReactNode };
  const entries: Entry[] = [
    { label: 'Início', Icon: Home, tab: 'inicio' },
    { label: 'Pedidos', Icon: Package, tab: 'pedidos',
      badge: newOrders > 0 ? <span className="ml-auto px-2 h-5 rounded-full bg-white text-[#c4080f] text-[11px] font-black flex items-center animate-pulse">{newOrders} {newOrders === 1 ? 'novo' : 'novos'}</span> : null },
    { label: 'Balcão', Icon: ChefHat, to: '/balcao' },
    { label: 'Conversas', Icon: MessageCircle, to: '/conversas' },
    { label: words.Title, Icon: UtensilsCrossed, tab: 'cardapio' },
    { label: 'Promoções', Icon: Tag, tab: 'promocoes' },
    { label: 'Relatórios', Icon: BarChart3, to: '/configuracoes/relatorios' },
    { label: 'Configurações', Icon: Settings, to: '/configuracoes' },
    { label: 'Assinatura', Icon: CreditCard, to: '/assinatura',
      badge: r ? (() => { const s = subscriptionInfo(r); return <span className="ml-auto flex items-center gap-1.5 text-[11px] font-semibold text-white/80"><span className={`w-2 h-2 rounded-full ${s.dot}`} />{s.text}</span>; })() : null },
  ];

  return (
    <aside className="hidden xl:flex fixed inset-y-0 left-0 z-40 w-[260px] flex-col bg-[#c4080f] text-white">
      <Link to="/restaurantes" className="px-6 pt-6 pb-5 text-[28px] leading-none font-black tracking-tight text-[#ffd000]">PaPum</Link>

      <nav className="flex-1 overflow-y-auto px-3 space-y-1">
        {entries.map(e => {
          const on = e.tab ? onDash && (tab ?? 'inicio') === e.tab : pathname === e.to;
          const cls = `w-full flex items-center gap-3 h-11 px-3 rounded-xl text-[14px] transition ${on ? 'bg-[#ffd000] text-[#1a1a1a] font-extrabold' : 'font-semibold text-white hover:bg-white/10'}`;
          const body = <><e.Icon size={18} className={on ? 'text-[#c4080f]' : 'text-white/85'} /><span className="truncate">{e.label}</span>{e.badge}</>;
          return e.tab
            ? <button key={e.label} type="button" onClick={() => goTab(e.tab!)} className={cls}>{body}</button>
            : <Link key={e.label} to={e.to!} className={cls}>{body}</Link>;
        })}
      </nav>

      {r && (
        <div className="m-3 p-3.5 rounded-2xl bg-[#a8060c] space-y-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            {r.image_url
              ? <img src={r.image_url} alt="" className="w-9 h-9 rounded-xl object-cover shrink-0 bg-white" />
              : <span className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center font-black shrink-0">{r.name?.[0]}</span>}
            <span className="min-w-0">
              <span className="block text-[13px] font-extrabold truncate">{r.name}</span>
              <span className="block text-[11px] text-white/75 truncate">{r.open_time && r.close_time ? `${r.open_time.slice(0, 5)} às ${r.close_time.slice(0, 5)}` : 'Horário não definido'}</span>
            </span>
          </div>
          <button type="button" onClick={() => void toggle()} disabled={toggling || busy}
            className={`w-full h-10 px-3 rounded-xl flex items-center gap-2 text-[13px] font-bold transition disabled:opacity-60 ${r.is_open_today ? 'bg-white text-[#1b7a3a]' : 'bg-[#ffd000] text-[#1a1a1a]'}`}>
            <span className={`w-2 h-2 rounded-full ${r.is_open_today ? 'bg-[#1b7a3a]' : 'bg-[#c4080f]'}`} />
            {r.is_open_today ? 'Loja aberta' : 'Loja fechada'}
            <span className="ml-auto text-[11px] font-semibold opacity-70">{r.is_open_today ? 'Fechar' : 'Abrir'}</span>
          </button>
          <div className="grid grid-cols-2 gap-2">
            <Link to={`/restaurantes/${r.id}`} target="_blank" className="h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center gap-1.5 text-[12px] font-semibold">
              <ExternalLink size={13} /> Ver loja
            </Link>
            {onShare
              ? <button type="button" onClick={onShare} className="h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center gap-1.5 text-[12px] font-semibold"><Share2 size={13} /> Divulgar</button>
              : <Link to="/meu-restaurante?compartilhar=1" className="h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center gap-1.5 text-[12px] font-semibold"><Share2 size={13} /> Divulgar</Link>}
          </div>
        </div>
      )}

      {user && (
        <div className="px-4 pb-4 flex items-center gap-2.5">
          <Link to="/meus-dados" className="min-w-0 flex-1 flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-full bg-[#ffd000] text-[#c4080f] text-sm font-black flex items-center justify-center uppercase shrink-0">{user.name?.trim()?.[0] ?? 'P'}</span>
            <span className="min-w-0">
              <span className="block text-[13px] font-bold truncate">{user.name ?? 'Minha conta'}</span>
              <span className="block text-[11px] text-white/70 truncate">Meu perfil</span>
            </span>
          </Link>
          <button type="button" title="Sair" aria-label="Sair" onClick={async () => { await logout(); navigate('/login'); }}
            className="w-9 h-9 rounded-xl text-white/75 hover:text-white hover:bg-white/10 flex items-center justify-center shrink-0">
            <LogOut size={16} />
          </button>
        </div>
      )}
    </aside>
  );
}
