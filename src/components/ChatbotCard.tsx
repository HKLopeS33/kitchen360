import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Bot, Check, ChevronRight, CreditCard, Loader2, Lock, MessageCircle, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { supabase, invokeFunction } from '../lib/supabase';
import { translateError } from '../lib/errorMessages';
import { PixPayment, type PixData } from './PixPayment';
import { CardPaymentForm, type CardFormData } from './CardPaymentForm';
import { cardResultMessage } from '../helpers/cardPayment';
import { getMpDeviceId, loadMpDevice } from '../helpers/mpDevice';
import { MenuPhotos } from './MenuPhotos';
import { WhatsappProfile } from './WhatsappProfile';
import { loadMeta, openSignup, SignupCancelled } from '../helpers/metaSignup';

export interface ChatbotState {
  fee: number; open: boolean; platform_paid: boolean; paid: boolean; paid_until: string | null; allowed: boolean;
  enabled: boolean; status: 'disconnected' | 'connected' | 'error'; error: string | null;
  phone: string | null; name: string | null; uses_app: boolean; extra_info: string; replies: number; limit: number; unread: number;
}

const brl = (n: number) => `R$ ${Number(n).toFixed(2).replace('.', ',')}`;
const day = (d: string) => new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const daysLeft = (d: string) => Math.ceil((new Date(d).getTime() - Date.now()) / 86400000);

const BENEFITS = [
  'Responde seus clientes na hora, 24 horas por dia',
  'Conhece seu cardápio, preços, horário e promoções',
  'Fecha o pedido na conversa, com Pix ou pagamento na entrega',
  'Chama você quando o cliente precisa de uma pessoa',
];

/** Configurações: pagar, conectar e cuidar do chatbot de WhatsApp. */
export function ChatbotCard({ restaurantId, email }: { restaurantId: string; email?: string }) {
  const [st, setSt] = useState<ChatbotState | null>(null);
  const [off, setOff] = useState(false); // SQL ainda não rodou
  const [paying, setPaying] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [extra, setExtra] = useState<string | null>(null);
  const meta = useRef<{ fb: Awaited<ReturnType<typeof loadMeta>>; configId: string } | null>(null);
  const [metaReady, setMetaReady] = useState(false);
  const [metaError, setMetaError] = useState('');

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('chatbot_state', { p_restaurant: restaurantId });
    if (error) { setOff(o => o || !st); return null; }
    setOff(false); setSt(data as ChatbotState);
    return data as ChatbotState;
  }, [restaurantId, st]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [restaurantId]);

  useEffect(() => {
    if (st && window.location.hash === '#chatbot') document.getElementById('chatbot')?.scrollIntoView({ behavior: 'smooth' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!st]);

  // Deixa a janela da Meta pronta antes do toque: se carregar depois, o navegador bloqueia.
  const needsConnect = !!st?.allowed && st.status !== 'connected';
  const prepare = useCallback(async () => {
    setMetaError('');
    const { data, error } = await invokeFunction('whatsapp-connect', { body: { action: 'config' } });
    if (error || data?.error || !data?.appId) { setMetaError(data?.error ?? 'Não foi possível preparar a conexão. Tente de novo.'); return; }
    try { meta.current = { fb: await loadMeta(data.appId, data.version), configId: data.configId }; setMetaReady(true); }
    catch (e) { setMetaError((e as Error).message); }
  }, []);
  useEffect(() => { if (needsConnect) void prepare(); }, [needsConnect, prepare]);

  async function connect() {
    if (!meta.current) return;
    const opening = openSignup(meta.current.fb, meta.current.configId);
    setBusy('connect');
    try {
      const r = await opening;
      const { data, error } = await invokeFunction('whatsapp-connect', { body: { action: 'connect', ...r } });
      if (error || data?.error) throw new Error(data?.error ?? 'Não foi possível concluir a conexão. Tente de novo.');
      toast.success('WhatsApp conectado! O robô já está atendendo.');
      await load();
    } catch (e) {
      if (e instanceof SignupCancelled) toast('Conexão cancelada.'); else toast.error((e as Error).message);
    } finally { setBusy(null); }
  }

  async function disconnect() {
    if (!confirm('Desconectar o WhatsApp? O robô para de responder. O que você já pagou continua valendo até o vencimento.')) return;
    setBusy('off');
    const { data, error } = await invokeFunction('whatsapp-connect', { body: { action: 'disconnect' } });
    setBusy(null);
    if (error || data?.error) { toast.error(data?.error ?? 'Não foi possível desconectar.'); return; }
    toast.success('WhatsApp desconectado.'); await load();
  }

  async function save(enabled: boolean | null, text: string | null) {
    setBusy('save');
    const { error } = await supabase.rpc('chatbot_save', { p_restaurant: restaurantId, p_enabled: enabled, p_extra: text });
    setBusy(null);
    if (error) { toast.error(translateError(error, 'Não foi possível salvar.')); return; }
    toast.success(enabled === null ? 'Informações salvas.' : enabled ? 'Robô ligado.' : 'Robô desligado.');
    if (text !== null) setExtra(null);
    await load();
  }

  const expiring = !!st?.paid && !!st.paid_until && daysLeft(st.paid_until) <= 7;

  return (
    <section id="chatbot" className="scroll-mt-20 bg-white rounded-2xl shadow-sm p-5 animate-fade-in-up">
      <div className="flex items-start justify-between gap-3 mb-3">
        <h2 className="font-bold text-[#1a1a1a] flex items-center gap-2"><Bot size={18} className="text-[#e8590c]" /> Chatbot no WhatsApp</h2>
        {st && <span className="text-xs font-bold text-[#d90b12] bg-[#fff7dc] rounded-full px-2.5 py-1 whitespace-nowrap">{brl(st.fee)}/mês</span>}
      </div>

      {off || (st && !st.open) ? <p className="text-sm text-[#666]">Um atendente com inteligência artificial no WhatsApp da sua loja. Em breve!</p>
        : !st ? <Loader2 size={18} className="animate-spin text-[#d90b12]" />
        : paying ? (
          <ChatbotPay restaurantId={restaurantId} email={email} state={st}
            onClose={() => setPaying(false)} onPaid={async () => { setPaying(false); toast.success('Pagamento confirmado!'); await load(); }} />
        ) : st.status === 'connected' && st.allowed ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3 bg-[#f7f5f0] rounded-xl p-3">
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#1a1a1a] truncate">{st.phone ?? 'WhatsApp conectado'}</p>
                <p className={`text-xs font-semibold ${st.enabled ? 'text-[#1b7a3a]' : 'text-[#666]'}`}>{st.enabled ? 'Robô atendendo' : 'Robô desligado'}</p>
              </div>
              <button role="switch" aria-checked={st.enabled} aria-label="Robô atendendo" disabled={busy === 'save'} onClick={() => void save(!st.enabled, null)}
                className={`relative w-12 h-7 rounded-full shrink-0 transition-colors disabled:opacity-60 ${st.enabled ? 'bg-[#1b7a3a]' : 'bg-gray-300'}`}>
                <span className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${st.enabled ? 'translate-x-5' : ''}`} />
              </button>
            </div>

            <Link to="/conversas" className="flex items-center gap-3 rounded-xl border border-gray-200 p-3 hover:bg-[#f7f5f0]">
              <MessageCircle size={18} className="text-[#d90b12]" />
              <span className="flex-1 text-sm font-semibold text-[#1a1a1a]">Ver conversas</span>
              {st.unread > 0 && <span className="min-w-6 h-6 px-1.5 rounded-full bg-[#d90b12] text-white text-xs font-bold flex items-center justify-center">{st.unread}</span>}
              <ChevronRight size={16} className="text-[#888]" />
            </Link>

            <MenuPhotos restaurantId={restaurantId} />

            <details className="rounded-xl border border-gray-200 p-3 group">
              <summary className="text-sm font-semibold text-[#1a1a1a] cursor-pointer">Perfil do WhatsApp <span className="font-normal text-[#666]">· foto, descrição e site</span></summary>
              <div className="mt-3"><WhatsappProfile storeUrl={`https://papumdelivery.com.br/restaurantes/${restaurantId}`} /></div>
            </details>

            <div>
              <label htmlFor="bot-extra" className="text-sm font-semibold text-[#1a1a1a]">O que mais o robô precisa saber?</label>
              <p className="text-xs text-[#666] mb-1.5">Cardápio, preços e horário ele já conhece.</p>
              <textarea id="bot-extra" rows={3} maxLength={2000} value={extra ?? st.extra_info} onChange={e => setExtra(e.target.value)}
                placeholder="Ex.: não entregamos na zona rural. Retirada no balcão pela Rua 7."
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#d90b12]" />
              {extra !== null && extra !== st.extra_info && (
                <button onClick={() => void save(null, extra)} disabled={busy === 'save'} className="mt-1.5 h-10 px-4 rounded-xl bg-[#d90b12] text-white text-sm font-bold disabled:opacity-60">Salvar informações</button>
              )}
            </div>

            <p className="text-xs text-[#666]">
              {st.replies} de {st.limit} respostas usadas neste mês. Pago até {day(st.paid_until!)}.
              {' '}A Meta cobra as mensagens à parte, depois da cota grátis dela: deixe um cartão cadastrado em{' '}
              <a href="https://business.facebook.com/billing_hub" target="_blank" rel="noreferrer" className="font-semibold text-[#d90b12] underline">Cobrança da Meta</a>.
            </p>
            <div className="flex gap-2">
              <button onClick={() => setPaying(true)} className={`flex-1 h-11 rounded-xl text-sm font-bold ${expiring ? 'bg-[#d90b12] text-white' : 'border border-gray-200 text-[#333]'}`}>Renovar por 30 dias</button>
              <button onClick={() => void disconnect()} disabled={busy === 'off'} className="h-11 px-4 rounded-xl text-sm font-semibold text-[#666] border border-gray-200 disabled:opacity-60">Desconectar</button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <ul className="space-y-1.5">
              {BENEFITS.map(b => <li key={b} className="flex gap-2 text-sm text-[#333]"><Check size={16} className="text-[#1b7a3a] shrink-0 mt-0.5" /> {b}</li>)}
            </ul>

            <div className="rounded-xl border border-gray-200 divide-y divide-gray-100">
              <Step done={st.platform_paid} title="Mensalidade do PaPum" text={st.platform_paid ? 'Em dia' : 'Precisa estar paga. O período de teste não conta.'}
                action={!st.platform_paid && <Link to="/assinatura" className="h-10 px-4 rounded-xl bg-[#d90b12] text-white text-sm font-bold flex items-center">Pagar</Link>} />
              <Step done={st.paid} title="Mensalidade do chatbot" text={st.paid ? `Paga até ${day(st.paid_until!)}` : `${brl(st.fee)} por 30 dias`}
                action={!st.paid && (st.platform_paid
                  ? <button onClick={() => setPaying(true)} className="h-10 px-4 rounded-xl bg-[#d90b12] text-white text-sm font-bold">Pagar</button>
                  : <Lock size={16} className="text-[#888]" aria-label="Libera depois da mensalidade do PaPum" />)} />
            </div>

            {st.allowed ? (
              <div className="space-y-2">
                {st.status === 'error' && <p className="rounded-xl bg-red-50 text-red-700 text-sm px-3 py-2.5 flex gap-2"><AlertTriangle size={16} className="shrink-0 mt-0.5" /> {st.error ?? 'A conexão caiu. Conecte de novo.'}</p>}
                {metaError ? (
                  <div className="rounded-xl bg-[#fff7dc] text-[#5e3d00] text-sm px-3 py-2.5">
                    {metaError} <button onClick={() => void prepare()} className="font-bold underline">Tentar de novo</button>
                  </div>
                ) : (
                  <button onClick={() => void connect()} disabled={!metaReady || busy === 'connect'}
                    className="w-full h-12 flex items-center justify-center gap-2 rounded-xl bg-[#1b7a3a] hover:bg-[#15612e] text-white font-bold disabled:opacity-60">
                    {!metaReady || busy === 'connect' ? <Loader2 size={17} className="animate-spin" /> : <MessageCircle size={17} />}
                    {busy === 'connect' ? 'Conectando...' : 'Conectar WhatsApp'}
                  </button>
                )}
                <p className="text-xs text-[#666]">Você entra com o Facebook da loja e confirma o número na janela da Meta. Dá para continuar usando o WhatsApp Business no celular. Se a janela não abrir pelo aplicativo, use o navegador do computador.</p>
              </div>
            ) : <p className="text-xs text-[#666]">O botão para conectar seu WhatsApp aparece quando os dois pagamentos estiverem em dia.</p>}
          </div>
        )}
    </section>
  );
}

function Step({ done, title, text, action }: { done: boolean; title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 p-3 min-h-16">
      <span className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${done ? 'bg-[#1b7a3a] text-white' : 'border-2 border-gray-300'}`}>{done && <Check size={15} />}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-semibold text-[#1a1a1a]">{title}</span>
        <span className="block text-xs text-[#666]">{text}</span>
      </span>
      {action}
    </div>
  );
}

/** Paga a mensalidade do chatbot (Pix ou cartão) sem sair da tela. */
function ChatbotPay({ restaurantId, email, state, onClose, onPaid }: {
  restaurantId: string; email?: string; state: ChatbotState; onClose: () => void; onPaid: () => void;
}) {
  const [pix, setPix] = useState<PixData | null>(null);
  const [card, setCard] = useState(false);
  const [loading, setLoading] = useState(false);
  const [publicKey, setPublicKey] = useState<string | null | undefined>(undefined);
  const [message, setMessage] = useState<{ tone: 'error' | 'info'; text: string } | null>(null);
  const [brick, setBrick] = useState(0);
  const paidRef = useRef(onPaid);
  useEffect(() => { paidRef.current = onPaid; }, [onPaid]);
  useEffect(() => { loadMpDevice(); }, []);

  useEffect(() => {
    if (!card || publicKey !== undefined) return;
    supabase.from('app_settings').select('value').eq('key', 'admin_mp_public_key').maybeSingle()
      .then(({ data }) => setPublicKey(data?.value?.trim() || null));
  }, [card, publicKey]);

  // Espera o pagamento cair: o vencimento anda para a frente.
  const waiting = !!pix || message?.tone === 'info';
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(async () => {
      const { data } = await supabase.rpc('chatbot_state', { p_restaurant: restaurantId });
      if (data?.paid && data.paid_until !== state.paid_until) { clearInterval(t); paidRef.current(); }
    }, 4000);
    return () => clearInterval(t);
  }, [waiting, restaurantId, state.paid_until]);

  async function payPix() {
    setLoading(true);
    const { data, error } = await invokeFunction('create-subscription-payment', { body: { restaurantId, product: 'chatbot', paymentMethod: 'pix', deviceId: getMpDeviceId() } });
    setLoading(false);
    if (error || data?.error || !data?.pix) { toast.error(data?.error ?? 'Não foi possível gerar o Pix. Tente de novo.'); return; }
    setPix(data.pix);
  }

  const payCard = useCallback(async (form: CardFormData) => {
    setMessage(null);
    const { data, error } = await invokeFunction('create-subscription-payment', { body: { restaurantId, product: 'chatbot', paymentMethod: 'credit_card', card: form, deviceId: getMpDeviceId() } });
    if (error || data?.error || !data?.card) {
      setMessage({ tone: 'error', text: data?.error ?? 'Não foi possível processar o pagamento. Tente de novo.' }); setBrick(k => k + 1); return;
    }
    const r = data.card as { status: string; statusDetail: string };
    if (r.status === 'approved') { paidRef.current(); return; }
    const pending = r.status === 'in_process' || r.status === 'pending';
    setMessage({ tone: pending ? 'info' : 'error', text: cardResultMessage(r) });
    if (!pending) setBrick(k => k + 1);
  }, [restaurantId]);

  return (
    <div className="space-y-3">
      {pix ? <PixPayment pix={pix} title="Chatbot — 30 dias" onRenew={payPix} renewing={loading} />
        : card ? (
          <div className="space-y-3">
            <p className="text-sm text-[#333]">Chatbot por 30 dias: <strong>{brl(state.fee)}</strong></p>
            {message && <p className={`rounded-xl text-sm px-3 py-2.5 ${message.tone === 'error' ? 'bg-red-50 text-red-700' : 'bg-[#fff7dc] text-[#5e3d00]'}`}>{message.text}</p>}
            {message?.tone === 'info' ? null : publicKey === undefined ? <Loader2 size={18} className="animate-spin text-[#d90b12]" />
              : publicKey === null ? <p className="text-sm text-[#555]">O pagamento com cartão ainda não foi ativado. Use o Pix.</p>
              : <CardPaymentForm key={brick} publicKey={publicKey} amount={state.fee} email={email} method="credit_card" maxInstallments={1} onSubmit={payCard} />}
          </div>
        ) : (
          <>
            <p className="text-sm text-[#333]">Chatbot por 30 dias: <strong>{brl(state.fee)}</strong>. Como você quer pagar?</p>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => void payPix()} disabled={loading} className="h-12 rounded-xl bg-[#d90b12] text-white font-bold flex items-center justify-center gap-2 disabled:opacity-60">
                {loading ? <Loader2 size={17} className="animate-spin" /> : <Smartphone size={17} />} Pix
              </button>
              <button onClick={() => setCard(true)} className="h-12 rounded-xl border border-gray-300 text-[#1a1a1a] font-bold flex items-center justify-center gap-2"><CreditCard size={17} /> Cartão</button>
            </div>
          </>
        )}
      <button onClick={() => { if (pix || card) { setPix(null); setCard(false); setMessage(null); } else onClose(); }} className="w-full h-10 text-sm font-semibold text-[#d90b12]">
        {pix || card ? 'Escolher outra forma de pagamento' : 'Voltar'}
      </button>
    </div>
  );
}
