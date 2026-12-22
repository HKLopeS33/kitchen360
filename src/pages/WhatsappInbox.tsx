import { StoreSidebar } from '../components/StoreSidebar';
import { useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Bot } from 'lucide-react';
import { useAuth } from '../helpers/useAuth';
import { AppLoading } from '../components/AppLoading';
import { useKeepAwake } from '../helpers/useKeepAwake';
import { useMyRestaurant } from '../helpers/useRestaurants';
import { useWaInbox } from '../helpers/waInbox';
import { WaList, WaThread, waNotice } from '../components/WaChat';

/** Conversas do WhatsApp da loja em tela cheia. A janela flutuante (WaDock) usa as mesmas peças. */
export function WhatsappInbox() {
  const { user, isLoading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { restaurant, isLoading } = useMyRestaurant(user?.id ?? null);
  const [params, setParams] = useSearchParams();
  const openId = params.get('c');
  const inbox = useWaInbox(restaurant?.id, 5000);

  useKeepAwake();
  useEffect(() => { if (!authLoading && !user) navigate('/login'); }, [user, authLoading, navigate]);

  if (authLoading || !user) return <AppLoading />;
  const { state, botOn } = inbox;
  const current = inbox.list?.find(c => c.id === openId) ?? null;
  const notice = waNotice(state);

  return (
    <div className="xl:pl-[88px] 2xl:pl-[348px] h-dvh flex flex-col bg-[#f7f5f0]">
      <StoreSidebar />
      <header className={`bg-white border-b border-gray-100 shrink-0 ${current ? 'hidden md:block' : ''}`}>
        <div className="max-w-7xl mx-auto safe-px h-16 flex items-center gap-2">
          <Link to="/meu-restaurante" aria-label="Voltar ao painel" className="w-11 h-11 -ml-2 rounded-full flex items-center justify-center text-[#4a4a4a] hover:bg-[#fff7dc]"><ArrowLeft size={20} /></Link>
          <h1 className="flex-1 min-w-0 truncate font-bold text-[#1a1a1a]">Conversas<span className="max-sm:sr-only"> do WhatsApp</span></h1>
          {state?.status === 'connected' && state.allowed && (
            <Link to="/configuracoes#chatbot" className={`shrink-0 h-9 px-3 rounded-full text-xs font-bold flex items-center gap-1.5 ${botOn ? 'bg-[#e6f6ea] text-[#1b5e2e]' : 'bg-gray-100 text-[#444]'}`}>
              <Bot size={14} /> {botOn ? 'Robô ligado' : 'Robô desligado'}
            </Link>
          )}
        </div>
      </header>
      {notice && !current && (
        <div className="shrink-0 bg-[#fff3cc] text-[#6b4400]">
          <p className="max-w-7xl mx-auto safe-px py-2.5 text-sm font-semibold flex items-center justify-between gap-3">
            <span>{notice}</span><Link to="/configuracoes#chatbot" className="shrink-0 underline">Abrir chatbot</Link>
          </p>
        </div>
      )}
      <main className="flex-1 min-h-0 w-full max-w-7xl mx-auto md:grid md:grid-cols-[320px_minmax(0,1fr)] md:gap-4 md:p-4">
        <div className={`h-full min-h-0 bg-white md:rounded-2xl overflow-hidden ${current ? 'hidden md:block' : ''}`}>
          {!isLoading && !restaurant ? <p className="p-6 text-sm text-center text-[#666]">Cadastre seu estabelecimento primeiro.</p>
            : <WaList inbox={inbox} openId={openId} onOpen={id => setParams({ c: id })} />}
        </div>
        {current && restaurant ? <WaThread key={current.id} c={current} storeId={restaurant.id} botOn={botOn} onBack={() => setParams({})} onChanged={inbox.reload} />
          : <div className="hidden md:flex h-full bg-white rounded-2xl items-center justify-center text-sm text-[#666]">Escolha uma conversa.</div>}
      </main>
    </div>
  );
}
