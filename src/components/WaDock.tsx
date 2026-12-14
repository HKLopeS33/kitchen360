import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Maximize2, MessageCircle, X } from 'lucide-react';
import { useAuth } from '../helpers/useAuth';
import { useMyRestaurant } from '../helpers/useRestaurants';
import { useWaInbox } from '../helpers/waInbox';
import { WaList, WaThread, waNotice } from './WaChat';

/** Só nas telas da loja; em /conversas a tela cheia já mostra tudo. */
const PAGES = ['/meu-restaurante', '/configuracoes', '/assinatura'];

export function WaDock() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  if (user?.role !== 'restaurant_owner' || !PAGES.some(p => pathname.startsWith(p))) return null;
  return <Dock ownerId={user.id} />;
}

/** Botão flutuante no canto: abre as conversas do WhatsApp em uma janela (no celular, a tela cheia). */
function Dock({ ownerId }: { ownerId: string }) {
  const { restaurant } = useMyRestaurant(ownerId);
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState<string | null>(null);
  const inbox = useWaInbox(restaurant?.id, open ? 5000 : 15000);
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [open]);

  const { list, state, waiting, unread, botOn } = inbox;
  // Aparece para quem conectou o WhatsApp ou já tem conversas guardadas.
  if (!restaurant || !list || !state || (state.status !== 'connected' && !list.length)) return null;
  const c = list.find(x => x.id === current) ?? null;
  const badge = waiting || unread;
  const notice = waNotice(state);

  function toggle() {
    if (window.matchMedia('(min-width: 768px)').matches) setOpen(o => !o);
    else navigate('/conversas');
  }

  return (
    <>
      {open && (
        <div role="dialog" aria-label="Conversas do WhatsApp"
          className="hidden md:flex fixed z-40 right-5 bottom-24 w-[min(760px,calc(100vw-2.5rem))] h-[min(580px,calc(100dvh-7.5rem))] flex-col bg-white rounded-2xl overflow-hidden border border-gray-200 shadow-[0_16px_48px_rgba(0,0,0,0.25)] animate-scale-in">
          <div className="shrink-0 h-12 pl-4 pr-1.5 bg-[#1a1a1a] text-white flex items-center gap-1">
            <p className="flex-1 min-w-0 truncate text-sm font-bold">Conversas do WhatsApp <span className="font-normal text-white/75">· {botOn ? 'robô ligado' : 'robô desligado'}</span></p>
            <Link to={c ? `/conversas?c=${c.id}` : '/conversas'} aria-label="Abrir em tela cheia" title="Tela cheia" className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-white/15"><Maximize2 size={16} /></Link>
            <button onClick={() => setOpen(false)} aria-label="Fechar conversas" className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-white/15"><X size={18} /></button>
          </div>
          {notice && <p className="shrink-0 px-4 py-2 bg-[#fff3cc] text-[#6b4400] text-xs font-semibold">{notice} <Link to="/configuracoes#chatbot" className="underline">Abrir chatbot</Link></p>}
          <div className="flex-1 min-h-0 grid grid-cols-[270px_minmax(0,1fr)]">
            <div className="min-h-0 border-r border-gray-100"><WaList inbox={inbox} openId={current} onOpen={setCurrent} /></div>
            {c ? <WaThread key={c.id} c={c} storeId={restaurant.id} botOn={botOn} floating onChanged={inbox.reload} />
              : <div className="flex items-center justify-center p-6 bg-[#f7f5f0] text-sm text-[#666]">Escolha uma conversa.</div>}
          </div>
        </div>
      )}
      <button onClick={toggle} aria-expanded={open}
        aria-label={open ? 'Fechar conversas do WhatsApp' : `Abrir conversas do WhatsApp${badge ? `, ${badge} ${waiting ? 'esperando você' : 'não lidas'}` : ''}`}
        className="fixed z-40 right-5 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] w-14 h-14 rounded-full bg-[#1b7a3a] text-white shadow-[0_6px_20px_rgba(0,0,0,0.3)] flex items-center justify-center hover:bg-[#15632f] transition-colors">
        {open ? <X size={24} /> : <MessageCircle size={26} />}
        {!open && badge > 0 && <span className="absolute -top-1 -right-1 min-w-6 h-6 px-1.5 rounded-full bg-[#d90b12] text-white text-xs font-bold flex items-center justify-center border-2 border-white">{badge}</span>}
      </button>
    </>
  );
}
