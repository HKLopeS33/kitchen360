import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bike, Bot, Check, Clock, LifeBuoy, Loader2, MessageCircle, Send, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
import { translateError } from '../lib/errorMessages';

export interface StoreRequest {
  id: string; restaurant_id: string; kind: 'chatbot' | 'menu_help' | 'courier'; message: string;
  status: 'open' | 'done' | 'declined'; created_at: string; decided_at: string | null;
}

function useChatbotFee() {
  const [fee, setFee] = useState(50);
  useEffect(() => {
    supabase.from('app_settings').select('value').eq('key', 'chatbot_fee').maybeSingle()
      .then(({ data }) => { const n = Number(data?.value); if (n > 0) setFee(n); });
  }, []);
  return fee;
}
const brl = (n: number) => `R$ ${n.toFixed(2).replace('.', ',')}`;

const BENEFITS = [
  'Responde seus clientes na hora, 24h por dia, até com a loja cheia',
  'Manda o link do cardápio e leva o cliente direto para o pedido',
  'Informa horário, endereço, taxa de entrega e formas de pagamento',
  'Você para de repetir as mesmas respostas e foca na cozinha',
  'Cliente atendido rápido compra mais e volta mais vezes',
];

/** Configurações: pedir o chatbot no WhatsApp (+ mensalidade). */
export function ChatbotCard({ restaurant, onChanged }: {
  restaurant: { id: string; whatsapp?: string | null; chatbot_status?: string | null }; onChanged: () => void;
}) {
  const fee = useChatbotFee();
  const [busy, setBusy] = useState(false);
  const status = restaurant.chatbot_status ?? 'none';
  const hasWhats = !!restaurant.whatsapp?.trim();
  useEffect(() => {
    if (window.location.hash === '#chatbot') setTimeout(() => document.getElementById('chatbot')?.scrollIntoView({ behavior: 'smooth' }), 300);
  }, []);

  async function request() {
    setBusy(true);
    const { error } = await supabase.rpc('create_store_request', { p_restaurant: restaurant.id, p_kind: 'chatbot', p_message: '' });
    setBusy(false);
    if (error) { toast.error(translateError(error, 'Não foi possível enviar o pedido.')); return; }
    toast.success('Pedido enviado! A equipe PaPum vai falar com você no WhatsApp.');
    onChanged();
  }
  async function cancel() {
    if (!confirm(status === 'active' ? 'Cancelar o chatbot? A cobrança dele sai da próxima mensalidade.' : 'Cancelar o pedido do chatbot?')) return;
    setBusy(true);
    const { error } = await supabase.rpc('cancel_chatbot', { p_restaurant: restaurant.id });
    setBusy(false);
    if (error) { toast.error(translateError(error, 'Não foi possível cancelar.')); return; }
    toast.success('Chatbot cancelado.');
    onChanged();
  }

  return (
    <section id="chatbot" className="scroll-mt-20 bg-white rounded-2xl shadow-sm p-5 animate-fade-in-up">
      <div className="flex items-start justify-between gap-3 mb-3">
        <h2 className="font-bold text-[#1a1a1a] flex items-center gap-2"><Bot size={18} className="text-[#e8590c]" /> Chatbot no WhatsApp</h2>
        <span className="text-xs font-bold text-[#d90b12] bg-[#fff7dc] rounded-full px-2.5 py-1 whitespace-nowrap">+{brl(fee)}/mês</span>
      </div>
      <p className="text-sm text-[#555] mb-3">Um atendente automático no WhatsApp da sua loja, para vender mais e atender mais rápido:</p>
      <ul className="space-y-1.5 mb-4">
        {BENEFITS.map(b => (
          <li key={b} className="flex gap-2 text-sm text-[#333]"><Check size={16} className="text-green-600 shrink-0 mt-0.5" /> {b}</li>
        ))}
      </ul>

      {status === 'active' ? (
        <div className="flex items-center justify-between gap-3 bg-green-50 rounded-xl p-3">
          <span className="text-sm font-semibold text-green-700 flex items-center gap-1.5"><Check size={16} /> Chatbot ativo</span>
          <button onClick={cancel} disabled={busy} className="text-xs text-[#888] hover:text-red-600 underline">Cancelar</button>
        </div>
      ) : status === 'requested' ? (
        <div className="flex items-center justify-between gap-3 bg-[#fff7dc] rounded-xl p-3">
          <span className="text-sm font-semibold text-[#8a6d00] flex items-center gap-1.5"><Clock size={16} /> Pedido enviado. Aguarde nosso contato.</span>
          <button onClick={cancel} disabled={busy} className="text-xs text-[#888] hover:text-red-600 underline">Cancelar</button>
        </div>
      ) : !hasWhats ? (
        <div className="bg-[#f7f5f0] rounded-xl p-3 text-sm text-[#555]">
          <MessageCircle size={15} className="inline -mt-0.5 mr-1 text-[#e8590c]" />
          Para pedir o chatbot, cadastre o WhatsApp da loja em{' '}
          <Link to="/configuracoes/estabelecimento" className="font-semibold text-[#d90b12] underline">Dados da loja</Link>.
        </div>
      ) : (
        <button onClick={request} disabled={busy}
          className="w-full flex items-center justify-center gap-2 bg-[#d90b12] hover:bg-[#b8090f] text-white font-bold rounded-xl py-3 disabled:opacity-60">
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Bot size={16} />} Quero o chatbot (+{brl(fee)}/mês)
        </button>
      )}
      <p className="text-[11px] text-[#999] mt-2">O valor entra na mensalidade. A equipe PaPum configura tudo com você pelo WhatsApp.</p>
    </section>
  );
}

/** Aba Cardápio: pedir ajuda do suporte para montar o cardápio digital. */
export function MenuHelpCard({ restaurantId }: { restaurantId: string }) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    supabase.from('store_requests').select('id').eq('restaurant_id', restaurantId).eq('kind', 'menu_help').eq('status', 'open').limit(1)
      .then(({ data }) => setPending(!!data?.length));
  }, [restaurantId]);

  async function send() {
    setBusy(true);
    const { error } = await supabase.rpc('create_store_request', { p_restaurant: restaurantId, p_kind: 'menu_help', p_message: msg.trim() });
    setBusy(false);
    if (error) { toast.error(translateError(error, 'Não foi possível enviar o pedido.')); return; }
    toast.success('Pedido enviado! O suporte PaPum vai te chamar no WhatsApp.');
    setPending(true); setOpen(false); setMsg('');
  }

  if (pending) return (
    <div className="flex items-center gap-2 bg-[#fff7dc] text-[#8a6d00] rounded-xl p-3 text-sm font-semibold mb-4">
      <Clock size={16} /> Pedido de ajuda enviado. O suporte vai te chamar no WhatsApp.
    </div>
  );

  return (
    <div className="bg-[#f7f5f0] rounded-xl p-3 mb-4">
      {!open ? (
        <button onClick={() => setOpen(true)} className="w-full flex items-center gap-3 text-left">
          <span className="w-9 h-9 rounded-full bg-white text-[#d90b12] flex items-center justify-center shrink-0"><LifeBuoy size={17} /></span>
          <span className="flex-1">
            <span className="block text-sm font-semibold text-[#1a1a1a]">Quer ajuda para montar seu cardápio?</span>
            <span className="block text-xs text-[#777]">Mande seu cardápio de papel ou a arte e o suporte PaPum monta para você.</span>
          </span>
        </button>
      ) : (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-[#1a1a1a] flex items-center gap-2"><LifeBuoy size={16} className="text-[#d90b12]" /> Ajuda para montar o cardápio</p>
          <textarea value={msg} onChange={e => setMsg(e.target.value)} rows={3} maxLength={2000}
            placeholder="Conte o que precisa. Ex.: tenho o cardápio em foto, posso mandar no WhatsApp."
            className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#d90b12] bg-white" />
          <div className="flex gap-2">
            <button onClick={send} disabled={busy}
              className="flex-1 flex items-center justify-center gap-1.5 bg-[#d90b12] text-white font-bold rounded-xl py-2.5 text-sm disabled:opacity-60">
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Pedir ajuda
            </button>
            <button onClick={() => setOpen(false)} className="px-3 rounded-xl border border-gray-200 text-[#777]"><X size={16} /></button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Admin › Solicitações. */
export function AdminRequests() {
  const [rows, setRows] = useState<(StoreRequest & { restaurants: { name: string; whatsapp: string | null; phone: string | null } | null })[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  async function load() {
    const { data, error } = await supabase.from('store_requests')
      .select('*, restaurants(name, whatsapp, phone)').order('created_at', { ascending: false }).limit(100);
    if (error) toast.error(translateError(error, 'Rode o supabase-chatbot-suporte.sql.'));
    setRows((data ?? []) as any); setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function decide(r: StoreRequest, accept: boolean) {
    setBusy(r.id);
    const { error } = r.kind === 'courier'
      ? await supabase.rpc('admin_set_courier_access', { p_restaurant: r.restaurant_id, p_access: accept ? 'paid' : 'off' })
      : await supabase.rpc('decide_store_request', { p_request: r.id, p_accept: accept });
    setBusy(null);
    if (error) { toast.error(translateError(error, 'Não foi possível responder.')); return; }
    toast.success(accept ? 'Aprovado.' : 'Recusado.'); load();
  }

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="animate-spin text-[#d90b12]" /></div>;
  if (!rows.length) return <div className="bg-white rounded-2xl p-6 text-center text-sm text-[#888]">Nenhuma solicitação ainda.</div>;

  return (
    <div className="space-y-2">
      {rows.map(r => {
        const wa = (r.restaurants?.whatsapp || r.restaurants?.phone || '').replace(/\D/g, '');
        return (
          <div key={r.id} className="bg-white rounded-2xl shadow-sm p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-bold text-[#1a1a1a] flex items-center gap-1.5">
                  {r.kind === 'courier' ? <Bike size={16} className="text-[#e8590c]" /> : r.kind === 'chatbot' ? <Bot size={16} className="text-[#e8590c]" /> : <LifeBuoy size={16} className="text-[#e8590c]" />}
                  {r.kind === 'courier' ? 'Entregadores' : r.kind === 'chatbot' ? 'Chatbot' : 'Ajuda com o cardápio'} · {r.restaurants?.name ?? 'Loja'}
                </p>
                <p className="text-xs text-[#888]">{new Date(r.created_at).toLocaleString('pt-BR')}</p>
                {r.message && <p className="text-sm text-[#444] mt-1.5 whitespace-pre-wrap">{r.message}</p>}
                {wa && <a href={`https://wa.me/${wa.length <= 11 ? '55' + wa : wa}`} target="_blank" rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-green-700 mt-1.5"><MessageCircle size={13} /> Chamar no WhatsApp</a>}
              </div>
              <span className={`text-[11px] font-bold rounded-full px-2 py-0.5 whitespace-nowrap ${
                r.status === 'open' ? 'bg-[#fff7dc] text-[#8a6d00]' : r.status === 'done' ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-[#777]'}`}>
                {r.status === 'open' ? 'Aguardando' : r.status === 'done' ? (r.kind === 'menu_help' ? 'Concluído' : 'Aprovado') : 'Recusado'}
              </span>
            </div>
            {r.status === 'open' && (
              <div className="flex gap-2 mt-3">
                <button onClick={() => decide(r, true)} disabled={busy === r.id}
                  className="flex-1 bg-green-600 text-white text-sm font-bold rounded-xl py-2 disabled:opacity-60">
                  {r.kind === 'menu_help' ? 'Marcar concluído' : 'Aprovar (cobra na mensalidade)'}
                </button>
                <button onClick={() => decide(r, false)} disabled={busy === r.id}
                  className="px-4 border border-gray-200 text-[#777] text-sm font-semibold rounded-xl">Recusar</button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── Interesses marcados no cadastro (antes de a loja existir) ──
const WISH_KEY = 'papum-store-wishes';
export interface StoreWishes { menuHelp: boolean; chatbot: boolean }
export function saveStoreWishes(w: StoreWishes) { localStorage.setItem(WISH_KEY, JSON.stringify(w)); }
export function readStoreWishes(): StoreWishes | null { try { return JSON.parse(localStorage.getItem(WISH_KEY) || 'null'); } catch { return null; } }

/** Depois de criar a loja: envia os pedidos marcados no cadastro. */
export async function sendStoreWishes(restaurantId: string, hasWhatsapp: boolean) {
  const w = readStoreWishes();
  if (!w) return;
  const left: StoreWishes = { menuHelp: false, chatbot: false };
  if (w.menuHelp) {
    const { error } = await supabase.rpc('create_store_request', { p_restaurant: restaurantId, p_kind: 'menu_help', p_message: 'Pedido feito no cadastro da loja.' });
    if (error) left.menuHelp = true; else toast.success('Pedido de ajuda com o cardápio enviado! O suporte vai te chamar no WhatsApp.');
  }
  if (w.chatbot) {
    if (!hasWhatsapp) { left.chatbot = true; toast('Para ativar o chatbot, cadastre o WhatsApp da loja e peça em Configurações.'); }
    else {
      const { error } = await supabase.rpc('create_store_request', { p_restaurant: restaurantId, p_kind: 'chatbot', p_message: '' });
      if (error) left.chatbot = true; else toast.success('Pedido do chatbot enviado!');
    }
  }
  if (left.menuHelp || left.chatbot) saveStoreWishes(left); else localStorage.removeItem(WISH_KEY);
}
