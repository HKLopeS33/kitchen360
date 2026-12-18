import { useEffect, useState } from 'react';
import { Bot, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase, invokeFunction } from '../../lib/supabase';
import { translateError } from '../../lib/errorMessages';
import { MenuPhotos } from '../MenuPhotos';
import { WhatsappProfile } from '../WhatsappProfile';

type Row = { restaurant_id: string; name: string; platform_paid: boolean; paid_until: string | null; status: string; phone: string | null; error: string | null; replies: number };
const day = (d: string) => new Date(d).toLocaleDateString('pt-BR');
const INPUT = 'mt-1 w-full h-10 px-3 rounded-xl border border-gray-200 text-sm text-[#1a1a1a]';

/** Admin → Solicitações: preço, limite e situação do chatbot de cada loja. */
export function ChatbotAdmin() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [missing, setMissing] = useState(false);
  const [fee, setFee] = useState('');
  const [limit, setLimit] = useState('');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  // Robô ligado por loja. null = falta rodar o supabase-admin-ligar-robo.sql.
  const [on, setOn] = useState<Record<string, boolean> | null>(null);
  const [photosOf, setPhotosOf] = useState('');
  const [profileOf, setProfileOf] = useState('');
  const [store, setStore] = useState('');
  const [days, setDays] = useState('30');
  const [phoneId, setPhoneId] = useState('');
  const [wabaId, setWabaId] = useState('');
  // Número novo da loja: 1) manda o código  2) confere e conecta.
  const [newPhone, setNewPhone] = useState('');
  const [newName, setNewName] = useState('');
  const [code, setCode] = useState('');
  const [pending, setPending] = useState<{ phoneNumberId: string; wabaId: string; store: string } | null>(null);

  async function load() {
    const [list, cfg, sw] = await Promise.all([
      supabase.rpc('admin_chatbots'),
      supabase.from('app_settings').select('key, value').in('key', ['chatbot_fee', 'chatbot_monthly_limit', 'chatbot_open']),
      supabase.rpc('admin_chatbot_switches'),
    ]);
    if (list.error) { setMissing(true); return; }
    setMissing(false); setRows((list.data ?? []) as Row[]);
    setOn(sw.error ? null : Object.fromEntries(((sw.data ?? []) as { restaurant_id: string; enabled: boolean }[]).map(x => [x.restaurant_id, x.enabled])));
    const get = (k: string) => cfg.data?.find(x => x.key === k)?.value ?? '';
    setFee(get('chatbot_fee').replace('.', ',')); setLimit(get('chatbot_monthly_limit')); setOpen(get('chatbot_open') === 'true');
  }
  useEffect(() => { void load(); }, []);

  async function saveConfig() {
    const f = Math.round(Number(fee.trim().replace(',', '.')) * 100) / 100, l = Math.round(Number(limit));
    if (!(f >= 1) || f > 10000) { toast.error('Digite um valor mensal válido. Ex.: 50,00'); return; }
    if (!(l >= 1) || l > 1000000) { toast.error('Digite um limite de respostas válido.'); return; }
    const at = new Date().toISOString();
    setBusy(true);
    const { error } = await supabase.from('app_settings').upsert([{ key: 'chatbot_fee', value: String(f), updated_at: at }, { key: 'chatbot_monthly_limit', value: String(l), updated_at: at }]);
    setBusy(false);
    if (error) toast.error(translateError(error)); else toast.success('Salvo. O preço vale para os próximos pagamentos.');
  }
  async function toggleSales() {
    if (!confirm(open ? 'Fechar as vendas? Quem já usa continua podendo renovar.' : 'Abrir as vendas para todas as lojas? Faça isso só depois que a Meta aprovar o aplicativo. Antes disso, a loja paga e não consegue conectar.')) return;
    setBusy(true);
    const { error } = await supabase.from('app_settings').upsert({ key: 'chatbot_open', value: String(!open), updated_at: new Date().toISOString() });
    setBusy(false);
    if (error) { toast.error(translateError(error)); return; }
    setOpen(!open); toast.success(open ? 'Vendas fechadas.' : 'Vendas abertas.');
  }
  async function toggleBot(r: Row) {
    if (!on) { toast.error('Rode o supabase-admin-ligar-robo.sql no SQL Editor para usar este botão.'); return; }
    const next = on[r.restaurant_id] === false;
    if (!next && !confirm(`Desligar o robô de ${r.name}? Ele para de responder os clientes até você ligar de novo. O número continua conectado.`)) return;
    setBusy(true);
    const { error } = await supabase.rpc('admin_set_chatbot', { p_restaurant: r.restaurant_id, p_enabled: next });
    setBusy(false);
    if (error) { toast.error(translateError(error)); return; }
    toast.success(next ? 'Robô ligado.' : 'Robô desligado.'); void load();
  }
  async function grant() {
    const n = Number(days), s = rows?.find(r => r.restaurant_id === store);
    if (!s) { toast.error('Escolha uma loja.'); return; }
    if (!Number.isInteger(n) || n < 0 || n > 365) { toast.error('Informe de 0 a 365 dias.'); return; }
    if (!confirm(n ? `Liberar o chatbot de ${s.name} por ${n} dias, sem cobrar? Isso troca o vencimento atual${s.paid_until ? ` (${day(s.paid_until)})` : ''}.` : `Encerrar agora o chatbot de ${s.name}?`)) return;
    setBusy(true);
    const { error } = await supabase.rpc('admin_grant_chatbot', { p_restaurant: store, p_days: n });
    setBusy(false);
    if (error) { toast.error(translateError(error)); return; }
    toast.success('Alterado.'); void load();
  }
  async function connectTest() {
    if (!store) { toast.error('Escolha uma loja.'); return; }
    setBusy(true);
    const { data, error } = await invokeFunction('whatsapp-connect', { body: { action: 'admin_test', restaurantId: store, phoneNumberId: phoneId.trim(), wabaId: wabaId.trim() } });
    setBusy(false);
    if (error || data?.error) { toast.error(data?.error ?? 'Não foi possível conectar.'); return; }
    toast.success('Número de teste conectado.'); void load();
  }

  async function sendCode(method: 'SMS' | 'VOICE') {
    if (!store) { toast.error('Escolha a loja.'); return; }
    setBusy(true);
    const { data, error } = await invokeFunction('whatsapp-connect', { body: { action: 'admin_add_number', restaurantId: store, phone: newPhone, name: newName, method } });
    setBusy(false);
    if (data?.phoneNumberId) setPending({ phoneNumberId: data.phoneNumberId, wabaId: data.wabaId, store });
    if (error || data?.error) { toast.error(data?.error ?? 'Não foi possível cadastrar o número.'); return; }
    if (data.verified) { toast.success('Este número já estava confirmado. Conectando…'); await verify(data.phoneNumberId, data.wabaId, false); return; }
    toast.success(method === 'VOICE' ? 'A Meta vai ligar para o número e falar o código.' : 'A Meta mandou o código por SMS para o número da loja.');
  }
  async function verify(phoneNumberId = pending?.phoneNumberId, waba = pending?.wabaId, withCode = true) {
    if (!phoneNumberId || !waba) return;
    setBusy(true);
    const { data, error } = await invokeFunction('whatsapp-connect', { body: { action: withCode ? 'admin_verify_number' : 'admin_test', restaurantId: withCode ? pending?.store ?? store : store, phoneNumberId, wabaId: waba, code } });
    setBusy(false);
    if (error || data?.error) { toast.error(data?.error ?? 'Não foi possível confirmar.'); return; }
    toast.success('Número conectado. O robô já pode atender por ele.');
    setPending(null); setCode(''); setNewPhone(''); setNewName(''); void load();
  }

  const using = (rows ?? []).filter(r => r.paid_until || r.status !== 'disconnected');
  return (
    <div className="bg-white rounded-2xl shadow-sm p-5 mb-4">
      <h3 className="font-bold text-[#1a1a1a] flex items-center gap-2 mb-3"><Bot size={16} className="text-[#e8590c]" /> Chatbot no WhatsApp</h3>
      {missing ? <p className="text-sm text-[#b4432d]">Rode o supabase-chatbot-whatsapp.sql no SQL Editor para usar o chatbot.</p>
        : !rows ? <Loader2 size={18} className="animate-spin text-[#d90b12]" /> : (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3 rounded-xl bg-[#f7f5f0] p-3">
              <span className="min-w-0"><span className="block text-sm font-semibold text-[#1a1a1a]">{open ? 'Vendas abertas' : 'Vendas fechadas'}</span>
                <span className="block text-xs text-[#666]">{open ? 'Qualquer loja pode pagar e conectar.' : 'As lojas veem "Em breve". Só quem você liberar consegue usar.'}</span></span>
              <button onClick={() => void toggleSales()} disabled={busy} className="h-10 px-4 rounded-xl border border-gray-300 bg-white text-sm font-bold shrink-0 disabled:opacity-50">{open ? 'Fechar' : 'Abrir vendas'}</button>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs font-semibold text-[#666] w-32">Valor mensal (R$)<input value={fee} onChange={e => setFee(e.target.value)} inputMode="decimal" className={INPUT} /></label>
              <label className="text-xs font-semibold text-[#666] w-40">Respostas por mês<input value={limit} onChange={e => setLimit(e.target.value)} inputMode="numeric" className={INPUT} /></label>
              <button onClick={() => void saveConfig()} disabled={busy} className="h-10 px-4 rounded-xl bg-[#d90b12] text-white text-sm font-bold disabled:opacity-50">Salvar</button>
            </div>
            <div className="divide-y divide-gray-100">
              {using.length === 0 && <p className="text-sm text-[#666]">Nenhuma loja ativou o chatbot ainda.</p>}
              {using.map(r => {
                const paid = !!r.paid_until && new Date(r.paid_until) > new Date();
                const isOff = on?.[r.restaurant_id] === false;
                const [label, cls] = !paid ? ['Vencido', 'bg-gray-100 text-[#555]'] : !r.platform_paid ? ['PaPum em atraso', 'bg-[#fff7dc] text-[#6b4e00]']
                  : r.status === 'connected' ? isOff ? ['Desligado', 'bg-gray-100 text-[#555]'] : ['Atendendo', 'bg-[#e6f6ea] text-[#1b7a3a]'] : r.status === 'error' ? ['Conexão caiu', 'bg-red-50 text-red-700'] : ['Falta conectar', 'bg-[#fff7dc] text-[#6b4e00]'];
                return (
                  <div key={r.restaurant_id} className="py-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="min-w-0"><span className="block text-sm font-semibold text-[#1a1a1a] truncate">{r.name}</span>
                      <span className="block text-xs text-[#666]">{[r.phone, r.paid_until && `até ${day(r.paid_until)}`, `${r.replies} respostas no mês`].filter(Boolean).join(' · ')}</span></span>
                    <span className="flex items-center gap-2 shrink-0">
                      <span className={`text-[11px] font-bold rounded-full px-2 py-0.5 whitespace-nowrap ${cls}`}>{label}</span>
                      {r.status === 'connected' && (
                        <button onClick={() => void toggleBot(r)} disabled={busy} aria-label={`${isOff ? 'Ligar' : 'Desligar'} o robô de ${r.name}`}
                          className="h-10 px-3 rounded-xl border border-gray-300 bg-white text-sm font-bold text-[#1a1a1a] disabled:opacity-50">{isOff ? 'Ligar' : 'Desligar'}</button>
                      )}
                    </span>
                  </div>
                  {r.status === 'connected' && (
                    <details className="mt-1" onToggle={e => { if (e.currentTarget.open) setPhotosOf(r.restaurant_id); }}>
                      <summary className="py-2 text-sm font-semibold text-[#d90b12] cursor-pointer">Foto do cardápio</summary>
                      {photosOf === r.restaurant_id && <div className="pb-2"><MenuPhotos restaurantId={r.restaurant_id} /></div>}
                    </details>
                  )}
                  {r.status === 'connected' && (
                    <details className="mt-1" onToggle={e => { if (e.currentTarget.open) setProfileOf(r.restaurant_id); }}>
                      <summary className="py-2 text-sm font-semibold text-[#d90b12] cursor-pointer">Perfil do WhatsApp</summary>
                      {profileOf === r.restaurant_id && <div className="pb-2"><WhatsappProfile restaurantId={r.restaurant_id} storeUrl={`https://papumdelivery.com.br/restaurantes/${r.restaurant_id}`} /></div>}
                    </details>
                  )}
                  </div>
                );
              })}
            </div>
            <details className="rounded-xl bg-[#f7f5f0] p-3">
              <summary className="text-sm font-semibold text-[#333] cursor-pointer">Cortesia e número da loja</summary>
              <div className="mt-3 space-y-3">
                <label className="block text-xs font-semibold text-[#666]">Loja
                  <select value={store} onChange={e => setStore(e.target.value)} className={`${INPUT} bg-white`}>
                    <option value="">Escolha</option>{rows.map(r => <option key={r.restaurant_id} value={r.restaurant_id}>{r.name}</option>)}
                  </select>
                </label>
                <div className="flex items-end gap-2">
                  <label className="text-xs font-semibold text-[#666] w-28">Dias grátis<input value={days} onChange={e => setDays(e.target.value)} inputMode="numeric" className={INPUT} /></label>
                  <button onClick={() => void grant()} disabled={busy} className="h-10 px-4 rounded-xl border border-gray-300 bg-white text-sm font-bold disabled:opacity-50">Liberar sem cobrar</button>
                </div>
                <div className="rounded-xl bg-white p-3 space-y-2.5">
                  <p className="text-sm font-bold text-[#1a1a1a]">Cadastrar o número da loja</p>
                  <p className="text-xs text-[#666]">O número não pode estar em uso no WhatsApp do celular: apague a conta do WhatsApp nele antes. A Meta manda um código de 6 números para ele.</p>
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="text-xs font-semibold text-[#666] flex-1 min-w-[150px]">Número com DDD<input value={newPhone} onChange={e => { setNewPhone(e.target.value); setPending(null); }} inputMode="tel" placeholder="(87) 99999-9999" className={INPUT} /></label>
                    <label className="text-xs font-semibold text-[#666] flex-1 min-w-[150px]">Nome no WhatsApp<input value={newName} onChange={e => setNewName(e.target.value)} placeholder="Nome da loja" className={INPUT} /></label>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => void sendCode('SMS')} disabled={busy} className="h-10 px-4 rounded-xl bg-[#d90b12] text-white text-sm font-bold disabled:opacity-50">{pending ? 'Mandar SMS de novo' : 'Mandar código por SMS'}</button>
                    <button onClick={() => void sendCode('VOICE')} disabled={busy} className="h-10 px-4 rounded-xl border border-gray-300 bg-white text-sm font-bold disabled:opacity-50">Receber por ligação</button>
                  </div>
                  {pending && (
                    <div className="flex flex-wrap items-end gap-2 pt-1">
                      <label className="text-xs font-semibold text-[#666] w-40">Código recebido<input value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="000000" className={INPUT} /></label>
                      <button onClick={() => void verify()} disabled={busy || code.length !== 6} className="h-10 px-4 rounded-xl bg-[#1b7a3a] text-white text-sm font-bold disabled:opacity-50">Confirmar e conectar</button>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <label className="text-xs font-semibold text-[#666] flex-1 min-w-[150px]">ID do número de teste<input value={phoneId} onChange={e => setPhoneId(e.target.value)} inputMode="numeric" className={INPUT} /></label>
                  <label className="text-xs font-semibold text-[#666] flex-1 min-w-[150px]">ID da conta do WhatsApp<input value={wabaId} onChange={e => setWabaId(e.target.value)} inputMode="numeric" className={INPUT} /></label>
                  <button onClick={() => void connectTest()} disabled={busy} className="h-10 px-4 rounded-xl border border-gray-300 bg-white text-sm font-bold disabled:opacity-50">Conectar teste</button>
                </div>
              </div>
            </details>
          </div>
        )}
    </div>
  );
}
