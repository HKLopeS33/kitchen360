import { useEffect, useRef, useState } from 'react';
import { X, Send, Check, CheckCheck, MessageCircle, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { useOrderChat } from '../helpers/useOrderChat';

const QUICK: Record<'client' | 'restaurant', string[]> = {
  restaurant: [
    'Seu pedido já está sendo preparado 👨‍🍳',
    'Saiu para entrega! 🛵',
    'Vai atrasar uns 10 minutinhos, desculpe!',
    'Esse item acabou. Posso trocar por outro?',
    'Pode confirmar o endereço, por favor?',
  ],
  client: [
    'Qual a previsão de entrega?',
    'Pode tirar a cebola?',
    'Estou esperando no portão.',
    'Obrigado! 😊',
  ],
};

const time = (d: string) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/**
 * Janela de conversa do pedido (abre por cima da tela, como no WhatsApp).
 * myRole diz de que lado estou para alinhar as mensagens.
 */
export function OrderChat({ orderId, orderNumber, myRole, title, subtitle, closed, onClose }: {
  orderId: string;
  orderNumber: number;
  myRole: 'client' | 'restaurant';
  title: string;
  subtitle?: string;
  closed?: boolean;
  onClose: () => void;
}) {
  const { messages, loading, available, send } = useOrderChat(orderId, true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [messages.length, loading]);

  // Fecha com Esc e trava a rolagem da página por trás.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);

  const submit = async (body = text) => {
    if (!body.trim() || sending) return;
    setSending(true);
    try {
      await send(body);
      setText('');
      inputRef.current?.focus();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSending(false);
    }
  };

  const mine = (role: string) => role === myRole;
  const lastMine = [...messages].reverse().find(m => mine(m.sender_role));

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={`Chat do pedido #${orderNumber}`}>
      <div className="absolute inset-0 bg-black/40 animate-fade-in" onClick={onClose} />
      <div className="relative w-full sm:max-w-md h-[85vh] sm:h-[600px] bg-[#f7f5f0] rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden animate-slide-up">
        {/* Cabeçalho */}
        <div className="bg-white px-4 py-3 flex items-center gap-3 border-b border-gray-100">
          <span className="w-10 h-10 rounded-full bg-[#fff3cc] text-[#d90b12] flex items-center justify-center shrink-0"><MessageCircle size={18} /></span>
          <div className="flex-1 min-w-0">
            <p className="font-bold text-[#1a1a1a] truncate">{title}</p>
            <p className="text-[11px] text-[#888] truncate">{subtitle ?? `Pedido #${orderNumber}`}</p>
          </div>
          <button onClick={onClose} aria-label="Fechar chat" className="w-10 h-10 rounded-full flex items-center justify-center text-[#666] hover:bg-gray-100">
            <X size={20} />
          </button>
        </div>

        {/* Mensagens */}
        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-2">
          {!available ? (
            <p className="text-center text-sm text-[#888] mt-10 px-6">O chat ainda não está disponível.</p>
          ) : loading ? (
            <div className="space-y-2">{[1, 2, 3].map(i => <div key={i} className={`h-10 w-2/3 rounded-2xl bg-white/80 animate-pulse ${i % 2 ? '' : 'ml-auto'}`} />)}</div>
          ) : messages.length === 0 ? (
            <div className="text-center mt-8 px-6">
              <p className="text-sm font-semibold text-[#444]">Nenhuma mensagem ainda</p>
              <p className="text-xs text-[#888] mt-1">
                {myRole === 'client' ? 'Fale com a loja sobre o seu pedido: troca de item, ponto de referência, previsão de entrega…' : 'Fale com o cliente sobre o pedido.'}
              </p>
            </div>
          ) : (
            messages.map(m => {
              const me = mine(m.sender_role);
              const admin = m.sender_role === 'admin';
              return (
                <div key={m.id} className={`flex ${admin ? 'justify-center' : me ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[80%] rounded-2xl px-3.5 py-2 shadow-sm ${
                    admin ? 'bg-[#fff3cc] text-[#5c3d00] text-center'
                      : me ? 'bg-[#d90b12] text-white rounded-br-md' : 'bg-white text-[#1a1a1a] rounded-bl-md'
                  }`}>
                    {admin && <p className="text-[10px] font-bold uppercase tracking-wide mb-0.5">Equipe Pá Pum</p>}
                    <p className="text-sm whitespace-pre-wrap break-words">{m.body}</p>
                    <p className={`text-[10px] mt-0.5 flex items-center justify-end gap-1 ${me ? 'text-white/75' : 'text-[#999]'}`}>
                      {time(m.created_at)}
                      {me && m.id === lastMine?.id && (m.read_at ? <CheckCheck size={12} aria-label="Lida" /> : <Check size={12} aria-label="Enviada" />)}
                    </p>
                  </div>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        {/* Envio */}
        {closed ? (
          <div className="bg-white border-t border-gray-100 px-4 py-4 text-center text-xs text-[#888] flex items-center justify-center gap-1.5">
            <Lock size={12} /> Este chat foi encerrado.
          </div>
        ) : available && (
          <div className="bg-white border-t border-gray-100 px-3 pt-2 pb-3 safe-pb">
            <div className="flex gap-1.5 overflow-x-auto pb-2 scrollbar-none">
              {QUICK[myRole].map(q => (
                <button key={q} onClick={() => submit(q)} disabled={sending}
                  className="shrink-0 px-3 py-1.5 rounded-full text-xs font-medium bg-[#fff7dc] text-[#5e3d00] border border-[#f5dc9a] hover:bg-[#fff3cc] disabled:opacity-50">
                  {q}
                </button>
              ))}
            </div>
            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                value={text}
                onChange={e => setText(e.target.value.slice(0, 1000))}
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submit(); } }}
                rows={1}
                placeholder="Escreva uma mensagem"
                className="flex-1 max-h-28 border border-gray-200 rounded-2xl px-3.5 py-2.5 text-sm outline-none focus:border-[#d90b12] resize-none"
              />
              <button onClick={() => submit()} disabled={sending || !text.trim()} aria-label="Enviar"
                className="w-11 h-11 rounded-full bg-[#d90b12] text-white flex items-center justify-center shrink-0 disabled:opacity-40 hover:bg-[#b8070d]">
                <Send size={18} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** O chat ainda aceita mensagens? (em andamento, ou até 24 h depois). */
export function chatOpen(status: string, createdAt: string) {
  if (status === 'awaiting_payment') return false;
  if (status === 'delivered' || status === 'cancelled') return Date.now() - new Date(createdAt).getTime() < 24 * 3600 * 1000;
  return true;
}
