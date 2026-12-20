import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Loader2, Printer, RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../helpers/useAuth';
import { useMyRestaurant } from '../helpers/useRestaurants';
import type { Order } from '../helpers/useOrders';
import { desktop, orderExtras, DESKTOP_EVENT, type DesktopSettings } from '../helpers/desktop';
import { PRINT_WIDTHS, printWidth, receiptHtml, savePrintWidth } from '../helpers/receipt';

function useDesktopSettings() {
  const [conf, setConf] = useState<DesktopSettings | null>(null);
  useEffect(() => {
    const load = () => { void desktop()?.settings().then(setConf).catch(() => {}); };
    load();
    window.addEventListener(DESKTOP_EVENT, load);
    return () => window.removeEventListener(DESKTOP_EVENT, load);
  }, []);
  return [conf, setConf] as const;
}

/** Roda em qualquer tela do programa: imprime sozinho cada pedido pago que chega. */
export function DesktopAutoPrint() {
  const { user } = useAuth();
  const ownerId = user?.role === 'restaurant_owner' ? user.id : null;
  const { restaurant, refetch } = useMyRestaurant(ownerId);
  // O programa pode abrir antes da internet: tenta de novo até achar a loja.
  const missing = !!ownerId && !restaurant;
  useEffect(() => {
    if (!missing) return;
    const t = setInterval(() => void refetch(), 10000);
    return () => clearInterval(t);
  }, [missing, refetch]);
  const [conf] = useDesktopSettings();
  const rid = restaurant?.id, storeName = restaurant?.name;
  const on = !!conf?.auto && !!conf.printer, since = conf?.autoSince ?? null, sideMargin = conf?.sideMargin;
  const busy = useRef(false), again = useRef(false);

  useEffect(() => {
    const app = desktop();
    if (!app || !rid || !on || !since) return;
    let alive = true;
    const run = async () => {
      if (busy.current) { again.current = true; return; }
      busy.current = true;
      try {
        // Também pega o que chegou com o computador desligado, até 12 horas atrás.
        const from = Math.max(new Date(since).getTime(), Date.now() - 12 * 3600000);
        const { data } = await supabase.from('orders').select('*').eq('restaurant_id', rid).in('status', ['pending', 'preparing', 'ready'])
          .gte('created_at', new Date(from - 24 * 3600000).toISOString()).order('created_at', { ascending: true });
        const fresh = ((data ?? []) as Order[]).filter(o => new Date(o.pending_since ?? o.created_at).getTime() >= from);
        if (!fresh.length) return;
        const done = new Set(await app.printed(fresh.map(o => o.id)));
        for (const o of fresh) {
          if (!alive) return;
          if (done.has(o.id)) continue;
          const order = { ...o, items: (Array.isArray(o.items) ? o.items : []).filter(i => i && i.name) };
          const x = await orderExtras(o.id);
          const r = await app.print({ html: receiptHtml(order, { storeName, ...x, sideMargin }), autoId: o.id });
          if (!r.ok) { toast.error(`Pedido #${o.order_number} não foi impresso. ${r.error ?? ''}`, { id: 'impressao', duration: Infinity, closeButton: true }); return; }
          toast.dismiss('impressao');
          if (!r.skipped) toast.success(`Pedido #${o.order_number} enviado para a impressora.`);
        }
      } catch (e) { console.error('impressão automática:', e); }
      finally { busy.current = false; if (again.current && alive) { again.current = false; void run(); } }
    };
    void run();
    const ch = supabase.channel(`auto-print-${rid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `restaurant_id=eq.${rid}` }, () => void run()).subscribe();
    const t = setInterval(() => void run(), 15000); // reserva, se o tempo real cair
    return () => { alive = false; clearInterval(t); void supabase.removeChannel(ch); };
  }, [rid, storeName, on, since, sideMargin]);

  return null;
}

/** Painel de pedidos: lembra de escolher a impressora (só no programa de Windows). */
export function DesktopPrintStatus() {
  const [conf] = useDesktopSettings();
  if (!conf) return null;
  const on = conf.auto && conf.printer;
  return (
    <Link to="/configuracoes#impressora" className={`flex items-center gap-3 rounded-2xl px-4 py-3 mb-5 text-sm font-semibold ${on ? 'bg-[#e6f6ea] text-[#1b5e2e]' : 'bg-[#fff3cc] text-[#6b4400]'}`}>
      <Printer size={18} className="shrink-0" />
      <span className="flex-1 min-w-0 truncate">{on ? `Imprimindo os pedidos em: ${conf.printer}` : 'Impressão automática desligada. Escolha a impressora.'}</span>
      <span className="shrink-0 underline">{on ? 'Mudar' : 'Configurar'}</span>
    </Link>
  );
}

const SAMPLE = {
  id: 'teste', order_number: 0, client_name: 'Cliente de teste', delivery_address: 'Rua Exemplo, 123, Centro. Perto da praça.',
  items: [{ id: '1', name: 'Marmita M', category: '', price: 18, quantity: 2, options: [{ id: 'a', name: 'Frango assado', price: 0 }, { id: 'b', name: 'Arroz branco', price: 0 }], note: 'sem cebola' }, { id: '2', name: 'Refrigerante lata', category: '', price: 6, quantity: 1 }],
  total: 42, notes: 'Tocar a campainha', payment_method: 'pix', payment_status: 'approved', status: 'pending',
} as unknown as Order;

/** Configurações: impressora padrão e impressão automática (só no programa de Windows). */
export function DesktopPrinterCard({ storeName }: { storeName?: string }) {
  const [conf, setConf] = useDesktopSettings();
  const [printers, setPrinters] = useState<{ name: string; label: string }[] | null>(null);
  const [testing, setTesting] = useState(false);
  const [width, setWidth] = useState(printWidth);
  const app = desktop();

  const load = useCallback(() => {
    setPrinters(null);
    void app?.printers().then(setPrinters).catch(() => setPrinters([]));
  }, [app]);
  useEffect(load, [load]);
  const shown = !!conf;
  useEffect(() => {
    if (shown && window.location.hash === '#impressora') document.getElementById('impressora')?.scrollIntoView({ behavior: 'smooth' });
  }, [shown]);
  if (!app || !conf) return null;

  async function save(p: Partial<DesktopSettings>) {
    try { setConf(await app!.save(p)); window.dispatchEvent(new Event(DESKTOP_EVENT)); }
    catch { toast.error('Não foi possível salvar a impressora.'); }
  }
  async function test() {
    setTesting(true);
    const r = await app!.print({ html: receiptHtml({ ...SAMPLE, created_at: new Date().toISOString() }, { storeName, phone: '87999990000', sideMargin: conf!.sideMargin, ruler: true }) })
      .catch(() => ({ ok: false, error: 'Erro ao imprimir.' }));
    setTesting(false);
    if (r.ok) toast.success('Teste enviado para a impressora.'); else toast.error(r.error ?? 'Não imprimiu.');
  }

  const missing = !!conf.printer && !!printers && !printers.some(p => p.name === conf.printer);
  const field = 'mt-1 w-full h-11 px-3 rounded-xl border border-gray-200 bg-white text-sm text-[#1a1a1a]';
  return (
    <section id="impressora" className="scroll-mt-20 bg-white rounded-2xl shadow-sm p-5 space-y-4">
      <h2 className="font-bold text-[#1a1a1a] flex items-center gap-2"><Printer size={18} className="text-[#e8590c]" /> Impressora de pedidos</h2>
      <div>
        <label htmlFor="impressora-nome" className="text-sm font-semibold text-[#333]">Impressora padrão</label>
        <div className="flex gap-2">
          <select id="impressora-nome" value={conf.printer} disabled={!printers} onChange={e => void save({ printer: e.target.value, ...(conf.printer ? {} : { auto: !!e.target.value }), ...(e.target.value ? {} : { auto: false }) })} className={field}>
            <option value="">{printers ? (printers.length ? 'Escolha a impressora' : 'Nenhuma impressora encontrada') : 'Procurando...'}</option>
            {missing && <option value={conf.printer}>{conf.printer} (não encontrada)</option>}
            {printers?.map(p => <option key={p.name} value={p.name}>{p.label}</option>)}
          </select>
          <button onClick={load} aria-label="Procurar impressoras de novo" className="mt-1 w-11 h-11 shrink-0 rounded-xl border border-gray-200 flex items-center justify-center text-[#555]"><RefreshCw size={16} /></button>
        </div>
        {missing && <p className="mt-1.5 text-sm font-semibold text-red-700">Esta impressora não está instalada neste computador. Escolha outra.</p>}
      </div>
      <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-0.5 w-5 h-5 accent-[#d90b12]" checked={conf.auto} disabled={!conf.printer} onChange={e => void save({ auto: e.target.checked })} />
        <span><span className="block text-sm font-semibold text-[#1a1a1a]">Imprimir cada pedido assim que chegar</span>
          <span className="block text-xs text-[#666]">Só pedidos pagos. Funciona com a janela minimizada ou fechada ao lado do relógio.</span></span>
      </label>
      <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-0.5 w-5 h-5 accent-[#d90b12]" checked={conf.autostart} onChange={e => void save({ autostart: e.target.checked })} />
        <span className="text-sm font-semibold text-[#1a1a1a]">Abrir o PaPum junto com o Windows</span>
      </label>
      <label className="block text-sm font-semibold text-[#333]">Largura da impressão
        <select value={width} onChange={e => { const n = Number(e.target.value); savePrintWidth(n); setWidth(n); }} className={field}>{PRINT_WIDTHS.map(n => <option key={n} value={n}>{n} mm{n === 72 ? ' (padrão)' : ''}</option>)}</select>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm font-semibold text-[#333]">Cópias
          <select value={conf.copies} onChange={e => void save({ copies: Number(e.target.value) })} className={field}>{[1, 2, 3].map(n => <option key={n}>{n}</option>)}</select>
        </label>
        <label className="text-sm font-semibold text-[#333]">Margem lateral
          <select value={conf.sideMargin} onChange={e => void save({ sideMargin: Number(e.target.value) })} className={field}>{[2, 3, 4, 5, 6].map(n => <option key={n} value={n}>{n} mm{n === 2 ? ' (padrão)' : ''}</option>)}</select>
        </label>
      </div>
      {conf.paper && (
        <label className="block text-sm font-semibold text-[#333]">Modo de impressão
          <select value={conf.paper} onChange={e => void save({ paper: e.target.value as 'fit' | 'driver' | 'raw' })} className={field}>
            <option value="fit">Normal (padrão)</option>
            <option value="driver">Normal, com o papel configurado na impressora</option>
            <option value="raw">Direto na impressora térmica (ESC/POS)</option>
          </select>
          <span className="block text-xs font-normal text-[#666] mt-1">Saindo papel em branco? Escolha "Direto na impressora térmica" e imprima um teste.</span>
        </label>
      )}
      <p className="text-xs text-[#666]">Está cortando do lado direito? Imprima um teste e olhe a régua no topo: escolha em Largura da impressão o último número que saiu inteiro, ou um pouco menos.</p>
      <button onClick={() => void test()} disabled={!conf.printer || testing} className="w-full h-11 rounded-xl border border-gray-300 text-sm font-bold text-[#1a1a1a] flex items-center justify-center gap-2 disabled:opacity-50">
        {testing ? <Loader2 size={16} className="animate-spin" /> : <Printer size={16} />} Imprimir teste
      </button>
    </section>
  );
}
