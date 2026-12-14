import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Bot, Hand, Loader2, MessageCircle, Send } from 'lucide-react';
import { toast } from 'sonner';
import { supabase, invokeFunction } from '../lib/supabase';
import { translateError } from '../lib/errorMessages';
import { useAuth } from '../helpers/useAuth';
import { useMyRestaurant } from '../helpers/useRestaurants';

interface Conversation {
  id: string; customer: string; name: string | null; last_message_at: string; last_customer_at: string | null;
  last_preview: string; unread: number; needs_human: boolean; bot_paused_until: string | null;
}
interface Message { id: string; author: 'customer' | 'bot' | 'store' | 'phone'; body: string; status: string | null; created_at: string }

const when = (d: string) => {
  const x = new Date(d), today = new Date().toDateString() === x.toDateString();
  return x.toLocaleString('pt-BR', today ? { hour: '2-digit', minute: '2-digit' } : { day: '2-digit', month: '2-digit' });
};
const phone = (n: string) => {
  const m = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(n);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : `+${n}`;
};
const title = (c: Conversation) => c.name || phone(c.customer);
const paused = (c: Conversation) => !!c.bot_paused_until && new Date(c.bot_paused_until).getTime() > Date.now();
const AUTHOR: Record<string, string> = { bot: 'Robô', store: 'Você', phone: 'Você, pelo celular' };
const POLL = 5000;

/** Conversas do WhatsApp da loja: o que o robô respondeu e quem espera uma pessoa. */
export function WhatsappInbox() {
  const { user, isLoading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { restaurant, isLoading } = useMyRestaurant(user?.id ?? null);
  const [params, setParams] = useSearchParams();
  const openId = params.get('c');
  const [list, setList] = useState<Conversation[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => { if (!authLoading && !user) navigate('/login'); }, [user, authLoading, navigate]);

  const rid = restaurant?.id;
  const load = useCallback(async () => {
    if (!rid) return;
    const { data, error } = await supabase.from('wa_conversations').select('*').eq('restaurant_id', rid)
      .order('needs_human', { ascending: false }).order('last_message_at', { ascending: false }).limit(100);
    setFailed(!!error);
    if (!error) setList((data ?? []) as Conversation[]);
  }, [rid]);
  useEffect(() => {
    void load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, POLL);
    return () => clearInterval(t);
  }, [load]);

  if (authLoading || !user) return null;
  const current = list?.find(c => c.id === openId) ?? null;

  return (
    <div className="h-dvh flex flex-col bg-[#f7f5f0]">
      <header className={`bg-white border-b border-gray-100 shrink-0 ${current ? 'hidden md:block' : ''}`}>
        <div className="max-w-5xl mx-auto safe-px h-16 flex items-center gap-2">
          <Link to="/configuracoes#chatbot" aria-label="Voltar às configurações" className="w-11 h-11 -ml-2 rounded-full flex items-center justify-center text-[#4a4a4a] hover:bg-[#fff7dc]"><ArrowLeft size={20} /></Link>
          <h1 className="font-bold text-[#1a1a1a]">Conversas do WhatsApp</h1>
        </div>
      </header>
      <main className="flex-1 min-h-0 w-full max-w-5xl mx-auto md:grid md:grid-cols-[320px_1fr] md:gap-4 md:p-4">
        <div className={`h-full overflow-y-auto bg-white md:rounded-2xl ${current ? 'hidden md:block' : ''}`}>
          {failed ? <p className="p-6 text-sm text-center text-[#666]">Não foi possível carregar as conversas. Confira a internet.</p>
            : !isLoading && !restaurant ? <p className="p-6 text-sm text-center text-[#666]">Cadastre seu estabelecimento primeiro.</p>
            : !list ? <Loader2 className="animate-spin text-[#d90b12] mx-auto mt-10" />
            : list.length === 0 ? (
              <div className="p-8 text-center">
                <MessageCircle size={28} className="mx-auto text-[#d90b12] mb-2" />
                <p className="font-semibold text-[#1a1a1a]">Nenhuma conversa ainda</p>
                <p className="text-sm text-[#666] mt-1">Quando um cliente escrever para o seu WhatsApp, a conversa aparece aqui. Guardamos os últimos 90 dias.</p>
              </div>
            ) : list.map(c => (
              <button key={c.id} onClick={() => setParams({ c: c.id })} aria-current={c.id === openId}
                className={`w-full text-left px-4 py-3 border-b border-gray-100 flex gap-3 items-start hover:bg-[#f7f5f0] ${c.id === openId ? 'bg-[#fff7dc]' : ''}`}>
                <span className="flex-1 min-w-0">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className={`truncate text-sm text-[#1a1a1a] ${c.unread ? 'font-bold' : 'font-semibold'}`}>{title(c)}</span>
                    <span className="text-[11px] text-[#666] shrink-0">{when(c.last_message_at)}</span>
                  </span>
                  <span className="block truncate text-xs text-[#666] mt-0.5">{c.last_preview}</span>
                  {c.needs_human && <span className="inline-flex items-center gap-1 mt-1.5 text-[11px] font-bold text-[#8a2b00] bg-[#ffe8d6] rounded-full px-2 py-0.5"><Hand size={11} /> Esperando você</span>}
                </span>
                {c.unread > 0 && <span className="mt-1 min-w-5 h-5 px-1 rounded-full bg-[#d90b12] text-white text-[11px] font-bold flex items-center justify-center">{c.unread}</span>}
              </button>
            ))}
        </div>
        {current ? <Thread key={current.id} c={current} onBack={() => setParams({})} onChanged={load} />
          : <div className="hidden md:flex h-full bg-white rounded-2xl items-center justify-center text-sm text-[#666]">Escolha uma conversa.</div>}
      </main>
    </div>
  );
}

function Thread({ c, onBack, onChanged }: { c: Conversation; onBack: () => void; onChanged: () => Promise<void> }) {
  const [msgs, setMsgs] = useState<Message[] | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('wa_messages').select('id, author, body, status, created_at')
      .eq('conversation_id', c.id).order('created_at', { ascending: false }).limit(200);
    if (!error) setMsgs(((data ?? []) as Message[]).reverse());
  }, [c.id]);
  useEffect(() => {
    void load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, POLL);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => { if (c.unread > 0) void supabase.rpc('wa_mark_read', { p_conversation: c.id }); }, [c.id, c.unread]);
  const lastId = msgs?.at(-1)?.id;
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [lastId]);

  const isPaused = paused(c);
  const expired = !c.last_customer_at || Date.now() - new Date(c.last_customer_at).getTime() > 24 * 3600 * 1000;

  async function toggleBot() {
    const { error } = await supabase.rpc('wa_set_bot', { p_conversation: c.id, p_on: isPaused });
    if (error) { toast.error(translateError(error, 'Não foi possível mudar.')); return; }
    toast.success(isPaused ? 'O robô voltou para esta conversa.' : 'Você assumiu. O robô fica quieto por 12 horas.');
    await onChanged();
  }
  async function send() {
    if (!text.trim() || sending) return;
    setSending(true);
    const { data, error } = await invokeFunction('whatsapp-connect', { body: { action: 'send', conversationId: c.id, text } });
    setSending(false);
    if (error || data?.error) { toast.error(data?.error ?? 'Não foi possível enviar. Tente de novo.'); return; }
    setText(''); await Promise.all([load(), onChanged()]);
  }

  return (
    <section className="h-full min-h-0 flex flex-col bg-white md:rounded-2xl overflow-hidden" aria-label={`Conversa com ${title(c)}`}>
      <div className="px-3 py-2.5 border-b border-gray-100 flex items-center gap-2">
        <button onClick={onBack} aria-label="Voltar às conversas" className="md:hidden w-11 h-11 rounded-full flex items-center justify-center text-[#4a4a4a]"><ArrowLeft size={20} /></button>
        <div className="flex-1 min-w-0">
          <p className="font-bold text-sm text-[#1a1a1a] truncate">{title(c)}</p>
          <p className="text-xs text-[#666]">{phone(c.customer)}</p>
        </div>
        <button onClick={() => void toggleBot()} className={`h-10 px-3 rounded-xl text-xs font-bold flex items-center gap-1.5 ${isPaused ? 'bg-[#1b7a3a] text-white' : 'border border-gray-200 text-[#333]'}`}>
          {isPaused ? <><Bot size={15} /> Devolver ao robô</> : <><Hand size={15} /> Assumir</>}
        </button>
      </div>
      <div ref={box} className="flex-1 min-h-0 overflow-y-auto px-3 py-4 space-y-2 bg-[#f7f5f0]">
        {!msgs ? <Loader2 className="animate-spin text-[#d90b12] mx-auto" /> : msgs.map(m => {
          const mine = m.author !== 'customer';
          return (
            <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[82%] rounded-2xl px-3.5 py-2 ${!mine ? 'bg-white text-[#1a1a1a] rounded-bl-md' : m.author === 'bot' ? 'bg-[#fff3cc] text-[#3d2900] rounded-br-md' : 'bg-[#d90b12] text-white rounded-br-md'}`}>
                <p className="text-sm whitespace-pre-wrap break-words">{m.body}</p>
                <p className={`text-[11px] mt-0.5 text-right ${!mine ? 'text-[#666]' : m.author === 'bot' ? 'text-[#6b4e00]' : 'text-white/90'}`}>
                  {mine && `${AUTHOR[m.author]} · `}{when(m.created_at)}{m.status === 'failed' && ' · não entregue'}
                </p>
              </div>
            </div>
          );
        })}
      </div>
      {expired ? <p className="px-4 py-4 text-xs text-center text-[#666] border-t border-gray-100">Faz mais de 24 horas que o cliente escreveu. A Meta só deixa responder por aqui quando ele mandar outra mensagem.</p> : (
        <div className="p-3 border-t border-gray-100 flex items-end gap-2 safe-pb">
          <textarea value={text} onChange={e => setText(e.target.value.slice(0, 4000))} rows={1} aria-label="Mensagem" placeholder="Responder como a loja"
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }}
            className="flex-1 max-h-28 border border-gray-200 rounded-2xl px-3.5 py-2.5 text-sm outline-none focus:border-[#d90b12] resize-none" />
          <button onClick={() => void send()} disabled={sending || !text.trim()} aria-label="Enviar" className="w-11 h-11 rounded-full bg-[#d90b12] text-white flex items-center justify-center shrink-0 disabled:opacity-40">
            {sending ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
          </button>
        </div>
      )}
    </section>
  );
}
