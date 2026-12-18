import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3, ChefHat, Home, LogOut, MessageCircle, Package, Settings, Tag, UtensilsCrossed,
} from 'lucide-react';
import { useAuth } from '../helpers/useAuth';
import { useMyRestaurant } from '../helpers/useRestaurants';
import { catalogWords } from '../lib/categories';
import { supabase, type Restaurant } from '../lib/supabase';
import logo from '../assets/logo.webp';

export type DashTab = 'inicio' | 'pedidos' | 'cardapio' | 'promocoes';

/** Situação da assinatura em uma linha (bolinha + texto). */
export function subscriptionInfo(r: Restaurant) {
  const status = r.subscription_status ?? 'trial';
  const ref = status === 'trial' ? r.trial_ends_at : (r as any).subscription_active_until;
  const days = ref ? Math.ceil((new Date(ref).getTime() - Date.now()) / 86400000) : null;
  if (status === 'suspended') return { dot: 'bg-[#d90b12] animate-pulse', text: 'Assinatura suspensa' };
  if (days !== null && days < 0) return { dot: 'bg-[#d90b12] animate-pulse', text: 'Assinatura vencida' };
  if (status === 'trial') return { dot: 'bg-[#1d5fd1]', text: `Teste grátis · ${days ?? 0} dias` };
  if (days !== null && days <= 10) return { dot: 'bg-[#e8930c]', text: `Assinatura vence em ${days} dias` };
  return { dot: 'bg-[#1b7a3a]', text: 'Assinatura ativa' };
}

interface Conv { id: string; name: string | null; customer: string; last_preview: string; unread: number; needs_human: boolean }

/** Últimas conversas do WhatsApp da loja (lista curta, atualiza sozinha). */
function useRecentChats(restaurantId?: string) {
  const [list, setList] = useState<Conv[] | null>(null);
  useEffect(() => {
    if (!restaurantId) return;
    let off = false;
    const load = () => supabase.from('wa_conversations').select('id, name, customer, last_preview, unread, needs_human')
      .eq('restaurant_id', restaurantId).order('last_message_at', { ascending: false }).limit(4)
      .then(({ data, error }) => { if (!off) setList(error ? [] : (data as Conv[]) ?? []); });
    load();
    const t = setInterval(load, 20000);
    return () => { off = true; clearInterval(t); };
  }, [restaurantId]);
  return list;
}

/**
 * Menu do estabelecimento no computador: faixa vermelha de ícones (1280px+)
 * e, em telas largas (1536px+), o painel branco com atalhos e conversas.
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
  const chats = useRecentChats(r?.id);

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

  type Entry = { label: string; Icon: typeof Package; tab?: DashTab; to?: string; badge?: ReactNode; bottom?: boolean };
  const waiting = (chats ?? []).filter(c => c.needs_human || c.unread > 0).length;
  const dot = (n: number) => n > 0 ? <span className="absolute top-1 right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-white text-[#c4080f] text-[10px] font-black flex items-center justify-center">{n}</span> : null;
  const entries: Entry[] = [
    { label: 'Início', Icon: Home, tab: 'inicio' },
    { label: 'Pedidos', Icon: Package, tab: 'pedidos', badge: dot(newOrders) },
    { label: 'Balcão', Icon: ChefHat, to: '/balcao' },
    { label: 'Conversas', Icon: MessageCircle, to: '/conversas', badge: dot(waiting) },
    { label: words.Title, Icon: UtensilsCrossed, tab: 'cardapio' },
    { label: 'Promoções', Icon: Tag, tab: 'promocoes' },
    { label: 'Relatórios', Icon: BarChart3, to: '/configuracoes/relatorios' },
    { label: 'Ajustes', Icon: Settings, to: '/configuracoes', bottom: true },
  ];

  const shortcut = 'p-3 rounded-2xl text-left text-[13px] font-bold leading-snug text-[#1a1a1a] hover:brightness-95 transition';
  const sub = r ? subscriptionInfo(r) : null;

  return (
    <div className="hidden xl:flex fixed inset-y-0 left-0 z-40">
      {/* Faixa de ícones */}
      <nav className="w-[88px] bg-[#c4080f] py-4 px-2 flex flex-col items-center gap-1.5 overflow-y-auto">
        <Link to="/restaurantes" aria-label="PaPum" className="w-[64px] h-12 mb-3 rounded-2xl bg-white p-1.5 flex items-center justify-center shrink-0">
          <img src={logo} alt="PaPum" className="max-w-full max-h-full object-contain" />
        </Link>
        {entries.map(e => {
          const on = e.tab ? onDash && (tab ?? 'inicio') === e.tab : pathname === e.to;
          const cls = `relative ${e.bottom ? 'mt-auto' : ''} w-[72px] py-2.5 rounded-2xl flex flex-col items-center gap-1 text-[11px] transition shrink-0 ${on ? 'bg-[#ffd000] text-[#1a1a1a] font-extrabold' : 'text-white font-semibold hover:bg-white/10'}`;
          const body = <><e.Icon size={20} className={on ? 'text-[#c4080f]' : ''} /><span className="truncate max-w-full px-1">{e.label}</span>{e.badge}</>;
          return e.tab
            ? <button key={e.label} type="button" onClick={() => goTab(e.tab!)} className={cls}>{body}</button>
            : <Link key={e.label} to={e.to!} className={cls}>{body}</Link>;
        })}
        {user && (
          <Link to="/meus-dados" title="Meu perfil" aria-label="Meu perfil" className="mt-2 w-10 h-10 rounded-full bg-white text-[#c4080f] text-[15px] font-black flex items-center justify-center uppercase shrink-0">
            {user.name?.trim()?.[0] ?? 'P'}
          </Link>
        )}
      </nav>

      {/* Painel de atalhos (telas largas) */}
      <aside className="hidden 2xl:flex w-[260px] bg-white border-r border-[#efe8dc] p-4 pt-5 flex-col gap-4 overflow-y-auto">
        {r && <>
          <div>
            <p className="text-[12px] text-[#666]">Sua loja</p>
            <p className="text-[18px] font-black leading-tight text-[#1a1a1a]">{r.name}</p>
            <p className="text-[12px] text-[#666]">{r.open_time && r.close_time ? `Aberta das ${r.open_time.slice(0, 5)} às ${r.close_time.slice(0, 5)}` : 'Horário não definido'}</p>
          </div>
          <button type="button" role="switch" aria-checked={r.is_open_today} onClick={() => void toggle()} disabled={toggling || busy}
            className={`h-12 px-3 rounded-2xl flex items-center justify-between text-[13px] font-bold transition disabled:opacity-60 ${r.is_open_today ? 'bg-[#e6f6ea] text-[#1b7a3a]' : 'bg-[#fdecec] text-[#c4080f]'}`}>
            {r.is_open_today ? 'Recebendo pedidos' : 'Loja fechada'}
            <span className={`relative w-10 h-6 rounded-full transition ${r.is_open_today ? 'bg-[#1b7a3a]' : 'bg-[#e3b0b0]'}`}>
              <span className={`absolute top-[3px] w-[18px] h-[18px] rounded-full bg-white transition-all ${r.is_open_today ? 'right-[3px]' : 'left-[3px]'}`} />
            </span>
          </button>

          <div>
            <p className="mb-2 text-[11px] font-black tracking-wider text-[#666]">ATALHOS</p>
            <div className="grid grid-cols-2 gap-2">
              <Link to="/balcao" className={`${shortcut} bg-[#fff4dc]`}>Novo pedido de balcão</Link>
              <button type="button" onClick={() => goTab('cardapio')} className={`${shortcut} bg-[#fdecec]`}>Esgotar item</button>
              <button type="button" onClick={() => goTab('promocoes')} className={`${shortcut} bg-[#ffd000]`}>Criar promoção</button>
              {onShare
                ? <button type="button" onClick={onShare} className={`${shortcut} bg-[#e9f0ff]`}>Arte para stories</button>
                : <Link to="/meu-restaurante?compartilhar=1" className={`${shortcut} bg-[#e9f0ff]`}>Arte para stories</Link>}
              <Link to="/configuracoes/relatorios" className={`${shortcut} bg-[#f1efe9]`}>Imprimir extrato</Link>
              <Link to={`/restaurantes/${r.id}`} target="_blank" className={`${shortcut} bg-[#e6f6ea]`}>Ver minha loja</Link>
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-baseline justify-between">
              <p className="text-[11px] font-black tracking-wider text-[#666]">CONVERSAS</p>
              <Link to="/conversas" className="text-[12px] font-bold text-[#c4080f] hover:underline">Ver todas</Link>
            </div>
            {chats === null ? <div className="h-12 rounded-xl bg-[#f3f0ea] animate-pulse" />
              : chats.length === 0 ? <p className="text-[12px] text-[#666]">Nenhuma conversa do WhatsApp. <Link to="/configuracoes#chatbot" className="font-bold text-[#c4080f]">Conectar</Link></p>
              : chats.map(c => (
                <Link key={c.id} to={`/conversas?c=${c.id}`} className={`flex items-center gap-2.5 p-2 rounded-xl hover:bg-[#f7f5f0] ${c.needs_human ? 'bg-[#fff6f6]' : ''}`}>
                  <span className="w-8 h-8 rounded-full bg-[#e6f6ea] text-[#14532d] text-[13px] font-black flex items-center justify-center shrink-0 uppercase">{(c.name || c.customer)[0]}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-bold text-[#1a1a1a] truncate">{c.name || c.customer}</span>
                    <span className={`block text-[12px] truncate ${c.needs_human ? 'text-[#c4080f] font-semibold' : 'text-[#666]'}`}>{c.needs_human ? 'Esperando você' : c.last_preview}</span>
                  </span>
                  {c.unread > 0 && <span className="text-[10px] font-black bg-[#ffd000] px-1.5 rounded-full">{c.unread}</span>}
                </Link>
              ))}
          </div>
        </>}

        <div className="mt-auto pt-3 border-t border-[#efe8dc] space-y-2">
          {sub && <Link to="/assinatura" className="flex items-center gap-2 text-[12px] font-semibold text-[#555] hover:text-[#1a1a1a]"><span className={`w-2 h-2 rounded-full ${sub.dot}`} />{sub.text}</Link>}
          {user && (
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 text-[12px] text-[#666] truncate">{user.name ?? user.email}</span>
              <button type="button" onClick={async () => { await logout(); navigate('/login'); }} className="h-8 px-2.5 rounded-lg text-[12px] font-semibold text-[#666] hover:text-[#c4080f] hover:bg-[#fdecec] flex items-center gap-1.5">
                <LogOut size={14} /> Sair
              </button>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
