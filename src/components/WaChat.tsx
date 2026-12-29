import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Bot, Hand, ImageIcon, Loader2, MapPin, MessageCircle, Phone, Search, Send, ShoppingBag, User, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase, invokeFunction } from '../lib/supabase';
import { todayMenuPhoto } from './MenuPhotos';
import { ChatPhoto, PhotoViewer } from './ChatPhoto';
import { translateError } from '../lib/errorMessages';
import { isPaused, isWaiting, type Conversation, type WaInbox } from '../helpers/waInbox';

/* Peças das conversas do WhatsApp, usadas na tela cheia (/conversas) e na janela flutuante. */

interface Message { id: string; author: 'customer' | 'bot' | 'store' | 'phone'; body: string; media?: string | null; status: string | null; created_at: string }
interface Customer {
  orders: number; spent: number; name: string | null; address: string | null;
  recent: { id: string; order_number: number; status: string; total: number; created_at: string }[];
}
type Filter = 'todas' | 'esperando' | 'novas';

const POLL = 5000;
let hasMedia = true; // sem o SQL das fotos, a conversa continua só com texto
const AUTHOR: Record<string, string> = { bot: 'Robô', store: 'Você', phone: 'Você, pelo celular' };
const ORDER_STATUS: Record<string, string> = { pending: 'Novo', preparing: 'Em preparo', ready: 'Saiu para entrega', delivered: 'Entregue', cancelled: 'Cancelado' };
const brl = (n: number) => `R$ ${Number(n).toFixed(2).replace('.', ',')}`;
const time = (d: string) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const sameDay = (a: string | Date, b: string | Date) => new Date(a).toDateString() === new Date(b).toDateString();
const dayLabel = (d: string) => sameDay(d, new Date()) ? 'Hoje' : sameDay(d, new Date(Date.now() - 86400000)) ? 'Ontem' : new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
const when = (d: string) => (sameDay(d, new Date()) ? time(d) : dayLabel(d));
const phone = (n: string) => {
  const m = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(n);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : `+${n}`;
};
const title = (c: Conversation) => c.name || phone(c.customer);
const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Por que as mensagens não estão chegando (ou null se está tudo certo). */
export function waNotice(state: WaInbox['state']) {
  if (!state) return null;
  if (state.status !== 'connected') return 'Seu WhatsApp não está conectado. Conecte para as mensagens chegarem aqui.';
  return state.allowed ? null : 'A mensalidade venceu. Mensagens novas não chegam aqui até renovar.';
}

/** Lista de clientes, com busca e filtros. Quem espera uma pessoa vem primeiro. */
export function WaList({ inbox, openId, onOpen }: { inbox: WaInbox; openId: string | null; onOpen: (id: string) => void }) {
  const { list, failed, botOn, waiting, unread } = inbox;
  const [filter, setFilter] = useState<Filter>('todas');
  const [search, setSearch] = useState('');
  const shown = useMemo(() => {
    const q = plain(search.trim()), digits = search.replace(/\D/g, '');
    return (list ?? [])
      .filter(c => filter === 'todas' || (filter === 'novas' ? c.unread > 0 : isWaiting(c, botOn)))
      .filter(c => !q || plain(c.name ?? '').includes(q) || (digits.length >= 3 && c.customer.includes(digits)))
      .sort((a, b) => Number(isWaiting(b, botOn)) - Number(isWaiting(a, botOn)));
  }, [list, filter, search, botOn]);

  return (
    <div className="h-full min-h-0 flex flex-col">
      {!!list?.length && (
        <div className="shrink-0 p-3 border-b border-gray-100 space-y-2.5">
          <label className="flex items-center gap-2 h-11 px-3 rounded-xl border border-gray-200 focus-within:border-[#d90b12]">
            <Search size={16} className="text-[#777] shrink-0" />
            <input value={search} onChange={e => setSearch(e.target.value)} aria-label="Buscar cliente" placeholder="Nome ou telefone" className="flex-1 min-w-0 text-sm outline-none bg-transparent" />
            {search && <button onClick={() => setSearch('')} aria-label="Limpar busca" className="w-8 h-8 -mr-2 flex items-center justify-center text-[#777]"><X size={15} /></button>}
          </label>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar conversas">
            {([['todas', 'Todas', 0], ['esperando', 'Esperando', waiting], ['novas', 'Não lidas', unread]] as [Filter, string, number][]).map(([k, label, n]) => (
              <button key={k} onClick={() => setFilter(k)} aria-pressed={filter === k}
                className={`h-9 px-2.5 rounded-full text-xs font-bold whitespace-nowrap ${filter === k ? 'bg-[#1a1a1a] text-white' : 'bg-[#f3f1ec] text-[#444]'}`}>{label}{n > 0 && ` ${n}`}</button>
            ))}
          </div>
        </div>
      )}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {!list ? (failed
          ? <p className="p-6 text-sm text-center text-[#666]">Não foi possível carregar as conversas. Confira a internet.</p>
          : <Loader2 className="animate-spin text-[#d90b12] mx-auto mt-10" />)
          : list.length === 0 ? (
            <div className="p-6 text-center">
              <MessageCircle size={28} className="mx-auto text-[#d90b12] mb-2" />
              <p className="font-semibold text-[#1a1a1a]">Nenhuma conversa ainda</p>
              <p className="text-sm text-[#666] mt-1">Quando um cliente escrever para o seu WhatsApp, a conversa aparece aqui. Guardamos os últimos 90 dias.</p>
            </div>
          ) : shown.length === 0 ? <p className="p-6 text-sm text-center text-[#666]">{search ? 'Nenhum cliente encontrado.' : filter === 'esperando' ? 'Ninguém esperando você.' : 'Nenhuma mensagem nova.'}</p>
          : shown.map(c => (
            <button key={c.id} onClick={() => onOpen(c.id)} aria-current={c.id === openId}
              className={`w-full text-left px-3 py-3 border-b border-gray-100 flex gap-3 items-center hover:bg-[#f7f5f0] ${c.id === openId ? 'bg-[#fff7dc]' : ''}`}>
              <Avatar c={c} />
              <span className="flex-1 min-w-0">
                <span className="flex items-baseline justify-between gap-2">
                  <span className={`truncate text-sm text-[#1a1a1a] ${c.unread ? 'font-bold' : 'font-semibold'}`}>{title(c)}</span>
                  <span className="text-[11px] text-[#666] shrink-0">{when(c.last_message_at)}</span>
                </span>
                <span className="flex items-center justify-between gap-2 mt-0.5">
                  <span className="truncate text-xs text-[#666]">{c.last_preview}</span>
                  {c.unread > 0 && <span className="shrink-0 min-w-5 h-5 px-1 rounded-full bg-[#d90b12] text-white text-[11px] font-bold flex items-center justify-center">{c.unread}</span>}
                </span>
                {isWaiting(c, botOn) ? <span className="inline-flex items-center gap-1 mt-1 text-[11px] font-bold text-[#8a2b00] bg-[#ffe8d6] rounded-full px-2 py-0.5"><Hand size={11} /> Esperando você</span>
                  : botOn && isPaused(c) && <span className="inline-flex items-center gap-1 mt-1 text-[11px] font-semibold text-[#444] bg-[#f3f1ec] rounded-full px-2 py-0.5"><User size={11} /> Você atende</span>}
              </span>
            </button>
          ))}
      </div>
    </div>
  );
}

function Avatar({ c }: { c: Conversation }) {
  const letter = c.name?.trim().match(/\p{L}/u)?.[0];
  return <span aria-hidden className="w-10 h-10 shrink-0 rounded-full bg-[#fff3cc] text-[#6b4400] font-bold uppercase flex items-center justify-center">{letter ?? <User size={17} />}</span>;
}

/** Uma conversa. `floating`: dentro da janela flutuante (sem botão voltar nem coluna lateral). */
export function WaThread({ c, storeId, botOn, floating, onBack, onChanged }: {
  c: Conversation; storeId: string; botOn: boolean; floating?: boolean; onBack?: () => void; onChanged: () => Promise<void>;
}) {
  const [msgs, setMsgs] = useState<Message[] | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [menuPhoto, setMenuPhoto] = useState<string | null>(null); // prévia da foto do cardápio, antes de enviar
  const [viewMenu, setViewMenu] = useState(false);
  const [loadingPhoto, setLoadingPhoto] = useState(false);
  const [info, setInfo] = useState<Customer | null>(null);
  const [showInfo, setShowInfo] = useState(false); // em tela larga fica sempre ao lado
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(async () => {
    const read = () => supabase.from('wa_messages').select(`id, author, body, status, created_at${hasMedia ? ', media' : ''}`)
      .eq('conversation_id', c.id).order('created_at', { ascending: false }).limit(200);
    let { data, error } = await read();
    if (error?.code === '42703' && hasMedia) { hasMedia = false; ({ data, error } = await read()); }
    if (!error) setMsgs(((data ?? []) as unknown as Message[]).reverse());
  }, [c.id]);
  useEffect(() => {
    void load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, POLL);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => {
    // Sem o SQL do painel, a conversa funciona igual, só sem os pedidos.
    void supabase.rpc('wa_customer', { p_conversation: c.id }).then(({ data, error }) => { if (!error) setInfo(data as Customer); });
  }, [c.id]);
  useEffect(() => {
    if (c.unread > 0 && document.visibilityState === 'visible') void supabase.rpc('wa_mark_read', { p_conversation: c.id }).then(() => onChanged());
    // msgs: se a aba estava escondida, marca como lida quando ela volta e atualiza.
  }, [c.id, c.unread, msgs, onChanged]);
  const last = msgs?.at(-1);
  const lastKey = last && `${last.id}${last.media ? ' foto' : ''}`; // a foto chega um pouco depois da mensagem
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [lastKey]);

  const paused = isPaused(c);
  const expired = !c.last_customer_at || Date.now() - new Date(c.last_customer_at).getTime() > 24 * 3600 * 1000;
  const quick = [
    { label: 'Link do cardápio', text: `Faça seu pedido por aqui: https://papumdelivery.com.br/restaurantes/${storeId}` },
    { label: 'Já vou ver', text: 'Oi! Já vou verificar e te respondo em instantes.' },
    { label: 'Em preparo', text: 'Seu pedido está em preparo.' },
    { label: 'Saiu para entrega', text: 'Seu pedido saiu para entrega!' },
    { label: 'Agradecer', text: 'Obrigado pela preferência! Qualquer coisa, é só chamar.' },
  ];

  async function toggleBot() {
    const { error } = await supabase.rpc('wa_set_bot', { p_conversation: c.id, p_on: paused });
    if (error) { toast.error(translateError(error, 'Não foi possível mudar.')); return; }
    toast.success(paused ? 'O robô voltou para esta conversa.' : 'Você assumiu. O robô fica quieto por 12 horas.');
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

  // Mostra a foto antes de enviar: evita mandar sem querer ou com o cardápio de outro dia.
  async function openMenuPhoto() {
    if (loadingPhoto) return;
    setLoadingPhoto(true);
    try {
      const url = await todayMenuPhoto(storeId);
      if (url) setMenuPhoto(url);
      else toast.error('Não há foto do cardápio de hoje. Coloque em Configurações, no cartão do chatbot.');
    } catch (e) { toast.error(translateError(e, 'Não foi possível abrir a foto do cardápio.')); }
    setLoadingPhoto(false);
  }
  async function sendMenuPhoto() {
    if (sending) return;
    setSending(true);
    const { data, error } = await invokeFunction('whatsapp-connect', { body: { action: 'send_menu', conversationId: c.id } });
    setSending(false);
    if (error || data?.error) {
      toast.error(data?.error === 'Ação inválida.' ? 'O envio da foto ainda não foi ativado no servidor.' : data?.error ?? 'Não foi possível enviar. Tente de novo.');
      return;
    }
    setMenuPhoto(null); toast.success('Foto do cardápio enviada.');
    await Promise.all([load(), onChanged()]);
  }

  const wideHide = floating ? '' : 'xl:hidden';
  return (
    <div className={`h-full min-h-0 ${floating ? '' : 'xl:grid xl:grid-cols-[1fr_280px] xl:gap-4'}`}>
      <section className={`h-full min-h-0 flex flex-col bg-white overflow-hidden ${floating ? '' : 'md:rounded-2xl'}`} aria-label={`Conversa com ${title(c)}`}>
        <div className="shrink-0 px-3 py-2.5 border-b border-gray-100 flex items-center gap-2">
          {onBack && <button onClick={onBack} aria-label="Voltar às conversas" className="md:hidden w-11 h-11 -ml-1 shrink-0 rounded-full flex items-center justify-center text-[#4a4a4a]"><ArrowLeft size={20} /></button>}
          <button onClick={() => setShowInfo(v => !v)} aria-expanded={showInfo} className={`flex-1 min-w-0 text-left ${floating ? '' : 'xl:pointer-events-none'}`}>
            <span className="block font-bold text-sm text-[#1a1a1a] truncate">{title(c)}</span>
            <span className="block text-xs text-[#666] truncate">{phone(c.customer)}<span className={`font-semibold text-[#d90b12] ${wideHide}`}> · {showInfo ? 'Fechar' : 'Ver cliente'}</span></span>
          </button>
          {botOn && (
            <button onClick={() => void toggleBot()} className={`shrink-0 h-10 px-3 rounded-xl text-xs font-bold flex items-center gap-1.5 ${paused ? 'bg-[#1b7a3a] text-white' : 'border border-gray-200 text-[#333]'}`}>
              {paused ? <><Bot size={15} /> <span>Devolver<span className="max-sm:hidden"> ao robô</span></span></> : <><Hand size={15} /> Assumir</>}
            </button>
          )}
        </div>
        {showInfo && <div className={`shrink-0 max-h-[50%] overflow-y-auto border-b border-gray-100 ${wideHide}`}><CustomerInfo c={c} info={info} /></div>}
        <div ref={box} className="flex-1 min-h-0 overflow-y-auto px-3 py-4 space-y-2 bg-[#f7f5f0]">
          {!msgs ? <Loader2 className="animate-spin text-[#d90b12] mx-auto" /> : msgs.map((m, i) => {
            const mine = m.author !== 'customer';
            const body = m.media ? m.body.replace(/^\[(imagem|documento)\]\s*/, '') : m.body;
            return (
              <div key={m.id}>
                {(i === 0 || !sameDay(msgs[i - 1].created_at, m.created_at)) && <p className="text-center text-[11px] font-semibold text-[#666] py-2">{dayLabel(m.created_at)}</p>}
                <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[82%] rounded-2xl px-3.5 py-2 ${!mine ? 'bg-white text-[#1a1a1a] rounded-bl-md' : m.author === 'bot' ? 'bg-[#fff3cc] text-[#3d2900] rounded-br-md' : 'bg-[#d90b12] text-white rounded-br-md'}`}>
                    {m.media && <ChatPhoto media={m.media} label={mine ? 'Foto enviada pela loja' : `Foto de ${title(c)}`} />}
                    {body && <p className="text-sm whitespace-pre-wrap break-words">{body}</p>}
                    <p className={`text-[11px] mt-0.5 text-right ${!mine ? 'text-[#666]' : m.author === 'bot' ? 'text-[#6b4e00]' : 'text-white/90'}`}>
                      {mine && `${AUTHOR[m.author]} · `}{time(m.created_at)}{m.status === 'failed' ? ' · não entregue' : mine && m.status === 'read' ? ' · lida' : ''}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        {expired ? <p className="shrink-0 px-4 py-4 text-xs text-center text-[#666] border-t border-gray-100">Faz mais de 24 horas que o cliente escreveu. A Meta só deixa responder por aqui quando ele mandar outra mensagem.</p> : (
          <div className="shrink-0 border-t border-gray-100 safe-pb">
            {menuPhoto && (
              <div className="mx-3 mt-2.5 p-2.5 rounded-2xl bg-[#f7f5f0] flex gap-3" role="group" aria-label="Enviar foto do cardápio">
                <button type="button" onClick={() => setViewMenu(true)} aria-label="Ver a foto inteira" className="shrink-0 cursor-zoom-in"><img src={menuPhoto} alt="Cardápio de hoje" className="w-20 h-28 object-cover rounded-xl" /></button>
                {viewMenu && <PhotoViewer url={menuPhoto} label="Cardápio de hoje" onClose={() => setViewMenu(false)} />}
                <div className="flex-1 min-w-0 flex flex-col">
                  <p className="text-sm font-bold text-[#1a1a1a]">Enviar o cardápio de hoje?</p>
                  <p className="text-xs text-[#666] mt-0.5">Vai a foto com o link para o cliente fazer o pedido.</p>
                  <div className="mt-auto pt-2 flex gap-2">
                    <button onClick={() => void sendMenuPhoto()} disabled={sending} className="h-10 px-4 rounded-xl bg-[#d90b12] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50">
                      {sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Enviar foto
                    </button>
                    <button onClick={() => setMenuPhoto(null)} disabled={sending} className="h-10 px-3 rounded-xl text-xs font-bold text-[#444]">Cancelar</button>
                  </div>
                </div>
              </div>
            )}
            <div className="flex gap-1.5 overflow-x-auto px-3 pt-2.5 [scrollbar-width:none]" role="group" aria-label="Respostas prontas">
              <button onClick={() => void openMenuPhoto()} disabled={loadingPhoto} className="shrink-0 h-9 px-3 rounded-full bg-[#fff3cc] text-xs font-semibold text-[#3d2900] hover:bg-[#ffe99c] flex items-center gap-1.5 disabled:opacity-60">
                {loadingPhoto ? <Loader2 size={14} className="animate-spin" /> : <ImageIcon size={14} />} Foto do cardápio
              </button>
              {quick.map(q => (
                <button key={q.label} onClick={() => { setText(q.text); input.current?.focus(); }} className="shrink-0 h-9 px-3 rounded-full bg-[#f3f1ec] text-xs font-semibold text-[#333] hover:bg-[#e9e5db]">{q.label}</button>
              ))}
            </div>
            <div className="p-3 flex items-end gap-2">
              <textarea ref={input} value={text} onChange={e => setText(e.target.value.slice(0, 4000))} rows={text.length > 45 ? 3 : 1} aria-label="Mensagem" placeholder="Responder como a loja"
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}
                className="flex-1 min-w-0 max-h-28 border border-gray-200 rounded-2xl px-3.5 py-2.5 text-sm outline-none focus:border-[#d90b12] resize-none" />
              <button onClick={() => void send()} disabled={sending || !text.trim()} aria-label="Enviar" className="w-11 h-11 rounded-full bg-[#d90b12] text-white flex items-center justify-center shrink-0 disabled:opacity-40">
                {sending ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
              </button>
            </div>
          </div>
        )}
      </section>
      {!floating && <aside className="hidden xl:block h-full overflow-y-auto bg-white rounded-2xl" aria-label="Dados do cliente"><CustomerInfo c={c} info={info} /></aside>}
    </div>
  );
}

function CustomerInfo({ c, info }: { c: Conversation; info: Customer | null }) {
  return (
    <div className="p-4 space-y-4">
      <div className="space-y-1.5">
        <p className="font-bold text-[#1a1a1a] break-words">{title(c)}</p>
        {info?.name && info.name !== c.name && <p className="text-sm text-[#444]">No pedido: {info.name}</p>}
        <a href={`tel:+${c.customer}`} className="flex items-center gap-2 text-sm font-semibold text-[#d90b12]"><Phone size={14} className="shrink-0" /> {phone(c.customer)}</a>
        {info?.address && <p className="flex items-start gap-2 text-sm text-[#444]"><MapPin size={14} className="shrink-0 mt-0.5" /> <span className="min-w-0 break-words">{info.address}</span></p>}
      </div>
      {info && (info.recent.length === 0 ? <p className="text-sm text-[#666]">Ainda não pediu na sua loja com este telefone.</p> : (
        <div>
          <p className="text-sm font-bold text-[#1a1a1a] flex items-center gap-2"><ShoppingBag size={15} /> {info.orders} {info.orders === 1 ? 'pedido' : 'pedidos'} · {brl(info.spent)}</p>
          <ul className="mt-2 divide-y divide-gray-100">
            {info.recent.map(o => (
              <li key={o.id} className="py-2 flex items-baseline justify-between gap-2 text-sm">
                <span className="min-w-0"><span className="font-semibold text-[#1a1a1a]">#{o.order_number}</span> <span className="text-xs text-[#666]">{when(o.created_at)} · {ORDER_STATUS[o.status] ?? o.status}</span></span>
                <span className="shrink-0 text-[#1a1a1a]">{brl(o.total)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
