import { StoreSidebar } from '../components/StoreSidebar';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowLeft, Loader2, Minus, PencilLine, Plus, Printer, Search, Trash2, ChefHat } from 'lucide-react';
import type { MenuItem } from '../lib/supabase';
import { supabase } from '../lib/supabase';
import { translateError } from '../lib/errorMessages';
import { useAuth } from '../helpers/useAuth';
import { AppLoading } from '../components/AppLoading';
import { useMyRestaurant } from '../helpers/useRestaurants';
import { useMenuItems } from '../helpers/useMenuItems';
import { useMenuOptions } from '../helpers/useMenuOptions';
import { applyPromo, useRestaurantPromotions } from '../helpers/usePromotions';
import { lineKey, lineSummary, type ChosenOption } from '../helpers/useCart';
import type { Order } from '../helpers/useOrders';
import { desktop, openPrintWindow, printOrder } from '../helpers/desktop';
import { NeighborhoodField } from '../helpers/neighborhoods';
import { brl } from '../helpers/orderKind';
import { CustomItemSheet } from '../components/CustomItemSheet';
import { ItemSheet } from '../components/ItemSheet';
import { ChangeField, readChange } from '../components/Cash';

/** unit: valor digitado pela loja (item fora do cardápio ou com outro valor). free: fora do cardápio. */
type Line = { key: string; item: MenuItem; options: ChosenOption[]; note: string; quantity: number; unit?: number; free?: boolean };
type Place = 'Balcão' | 'Mesa' | 'Para viagem';
const PAYMENTS: [string, string][] = [['pix', 'Pix'], ['cash', 'Dinheiro'], ['card', 'Cartão']];
const unitOf = (l: Line) => l.unit ?? Number(l.item.price) + l.options.reduce((t, o) => t + Number(o.price), 0);
const norm = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Pedido feito no local: a loja lança e a comanda sai na impressora para a cozinha. */
export function CounterOrder() {
  const { user, isLoading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { restaurant, isLoading: storeLoading } = useMyRestaurant(user?.id ?? null);
  const rid = restaurant?.id ?? null;
  const { items, isLoading, refresh } = useMenuItems(rid);
  const { byItem } = useMenuOptions(rid);
  const promos = useRestaurantPromotions(rid);

  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const [sheet, setSheet] = useState<MenuItem | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [name, setName] = useState('');
  const [place, setPlace] = useState<Place>('Balcão');
  const [table, setTable] = useState('');
  const [address, setAddress] = useState('');
  const [hood, setHood] = useState('');
  const [paid, setPaid] = useState(true);
  const [notes, setNotes] = useState('');
  const [custom, setCustom] = useState<Line | 'new' | null>(null); // valor livre: item novo ou linha do pedido
  const seq = useRef(0);
  const [payment, setPayment] = useState<string | null>(null);
  const [change, setChange] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<Order | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user) navigate('/login');
    else if (user.role === 'client') navigate('/restaurantes');
  }, [user, authLoading, navigate]);

  const menu = useMemo(() => items.filter(i => i.available).map(i => applyPromo(i, promos)), [items, promos]);
  const cats = useMemo(() => [...new Set(menu.map(i => i.category))], [menu]);
  const shown = menu.filter(i => q.trim() ? norm(`${i.name} ${i.category}`).includes(norm(q.trim())) : !cat || i.category === cat);
  const total = Math.round(lines.reduce((t, l) => t + unitOf(l) * l.quantity, 0) * 100) / 100;

  function add(item: MenuItem, options: ChosenOption[] = [], note = '', quantity = 1) {
    const key = lineKey(item.id, options, note);
    setLines(ls => ls.some(l => l.key === key)
      ? ls.map(l => (l.key === key ? { ...l, quantity: Math.min(99, l.quantity + quantity) } : l))
      : [...ls, { key, item, options, note: note.trim(), quantity }]);
    setLast(null);
  }
  function saveCustom({ name: n, price, note }: { name: string; price: number; note: string }) {
    const key = `valor-${++seq.current}`;
    if (custom === 'new') {
      const item = { id: '', name: n, category: 'Personalizado', price } as MenuItem;
      setLines(ls => [...ls, { key, item, options: [], note, quantity: 1, unit: price, free: true }]);
      setLast(null);
    } else if (custom) setLines(ls => ls.map(l => (l.key === custom.key ? { ...l, key, unit: price } : l)));
    setCustom(null);
  }
  const pick = (i: MenuItem) => ((byItem[i.id] ?? []).some(g => g.options.some(o => o.available)) ? setSheet(i) : add(i));
  const qty = (key: string, d: number) => setLines(ls => ls.flatMap(l => (l.key !== key ? [l] : l.quantity + d < 1 ? [] : [{ ...l, quantity: Math.min(99, l.quantity + d) }])));

  async function send() {
    if (busy || !rid) return;
    if (!lines.length) { toast.error('Escolha pelo menos um item.'); return; }
    if (place === 'Mesa' && !table.trim()) { toast.error('Informe o número da mesa.'); document.getElementById('mesa')?.focus(); return; }
    if (!payment) { toast.error('Escolha a forma de pagamento.'); return; }
    const changeFor = payment === 'cash' ? readChange(change, total) : null;
    if (changeFor === undefined) { toast.error('Confira o valor para o troco.'); document.getElementById('change-for')?.focus(); return; }
    if (place === 'Para viagem' && !paid && !address.trim()) { toast.error('Informe o endereço para receber na entrega.'); document.querySelector<HTMLInputElement>('input[placeholder="Rua, número e referência"]')?.focus(); return; }
    const trip = place === 'Para viagem' && address.trim() ? [address.trim(), hood.trim() && `Bairro ${hood.trim()}`].filter(Boolean).join(' · ') : '';
    setBusy(true);
    // No celular não imprime: o computador da loja, com a impressão automática ligada, imprime sozinho.
    const phone = !desktop() && window.matchMedia('(pointer: coarse), (max-width: 1023px)').matches;
    const win = phone ? null : openPrintWindow(); // no navegador, a janela precisa abrir já no toque
    const { data, error } = await supabase.rpc('store_counter_order', {
      p_restaurant: rid,
      p_items: lines.map(l => ({ ...(l.free ? {} : { id: l.item.id }), name: l.item.name, quantity: l.quantity, options: l.options, note: l.note, ...(l.unit != null ? { custom: true, price: l.unit } : {}) })),
      p_name: name.trim(), p_place: place === 'Mesa' ? `Mesa ${table.trim()}` : place,
      p_payment: payment, p_change_for: changeFor, p_notes: notes.trim(),
      ...(trip ? { p_address: trip, p_paid: paid } : {}),
    });
    if (error || !data) {
      win?.close(); setBusy(false);
      toast.error(/store_counter_order/.test(error?.message ?? '') ? 'Falta ativar o pedido de balcão no banco. Fale com a equipe PaPum.' : translateError(error));
      void refresh(); // a quantidade de algum item pode ter mudado
      return;
    }
    const order = (Array.isArray(data) ? data[0] : data) as Order;
    setLines([]); setName(''); setPlace('Balcão'); setTable(''); setAddress(''); setHood(''); setPaid(true); setNotes(''); setPayment(null); setChange(null); setQ(''); setLast(order);
    setBusy(false);
    void refresh();
    if (phone) { toast.success(`Pedido #${order.order_number} enviado para a cozinha. O computador da loja imprime.`); return; }
    const r = await printOrder(order, restaurant?.name, { win, autoId: order.id });
    if (r.ok) toast.success(`Pedido #${order.order_number} enviado para a cozinha.`);
    else toast.error(`Pedido #${order.order_number} registrado, mas não imprimiu. ${r.error ?? ''}`, { duration: 10000 });
    searchRef.current?.focus();
  }

  if (authLoading || !user) return <AppLoading />;
  const chip = (on: boolean) => `h-10 px-3.5 rounded-xl text-sm font-bold whitespace-nowrap ${on ? 'bg-[#1a1a1a] text-white' : 'bg-white border border-[#e0dacd] text-[#444]'}`;

  return (
    <div className="xl:pl-[88px] 2xl:pl-[348px] min-h-screen bg-[#f7f5f0] lg:h-screen lg:flex lg:flex-col">
      <StoreSidebar />
      <header className="bg-white border-b border-gray-100 sticky top-0 z-30 shrink-0">
        <div className="safe-px h-16 flex items-center gap-2">
          <Link to="/meu-restaurante" aria-label="Voltar ao painel" className="w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-[#4a4a4a] hover:bg-[#fff7dc]"><ArrowLeft size={20} /></Link>
          <h1 className="font-bold text-[#1a1a1a]">Pedido de balcão</h1>
        </div>
      </header>

      {!storeLoading && !restaurant ? (
        <p className="p-6 text-center text-sm text-[#555]">Cadastre seu estabelecimento primeiro.</p>
      ) : (
        <main className="lg:flex-1 lg:min-h-0 lg:grid lg:grid-cols-[minmax(0,1fr)_400px]">
          {/* Cardápio */}
          <section className="p-4 lg:overflow-y-auto" aria-label="Cardápio">
            <label className="flex items-center gap-2 h-12 px-4 rounded-xl bg-white border border-[#e0dacd] focus-within:border-[#d90b12]">
              <Search size={18} className="text-[#777]" />
              <input ref={searchRef} value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar item" aria-label="Buscar item"
                onKeyDown={e => { if (e.key === 'Enter' && q.trim() && shown.length) { pick(shown[0]); setQ(''); } }}
                className="flex-1 min-w-0 text-[15px] outline-none bg-transparent" />
            </label>
            {cats.length > 1 && (
              <div className="flex gap-2 overflow-x-auto scrollbar-none py-3 lg:flex-wrap">
                <button onClick={() => { setCat(null); setQ(''); }} className={chip(!cat && !q)}>Tudo</button>
                {cats.map(c => <button key={c} onClick={() => { setCat(c); setQ(''); }} className={chip(cat === c && !q)}>{c}</button>)}
              </div>
            )}
            {isLoading || storeLoading ? <Loader2 className="animate-spin text-[#d90b12] mx-auto mt-16" />
              : (
                <>
                <div className={`grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 ${cats.length > 1 ? '' : 'pt-3'}`}>
                  <button onClick={() => setCustom('new')}
                    className="min-h-[92px] p-3 rounded-2xl text-left flex flex-col justify-between gap-2 border-2 border-dashed border-[#c9bfa9] hover:border-[#d90b12]">
                    <span className="font-bold text-[15px] leading-snug text-[#1a1a1a]">Item com outro valor</span>
                    <span className="text-[13px] text-[#666]">Ex.: marmita de R$ 25 ou R$ 30</span>
                  </button>
                  {shown.map(i => {
                    const n = lines.filter(l => l.item.id === i.id).reduce((t, l) => t + l.quantity, 0);
                    return (
                      <button key={i.id} onClick={() => pick(i)}
                        className={`relative min-h-[92px] p-3 rounded-2xl bg-white text-left flex flex-col justify-between gap-2 border-2 transition-colors ${n ? 'border-[#d90b12]' : 'border-transparent hover:border-[#e0dacd]'}`}>
                        <span className="font-bold text-[15px] leading-snug text-[#1a1a1a] line-clamp-3 pr-6">{i.name}</span>
                        <span className="text-[15px] font-bold text-[#d90b12]">{brl(i.price)}{i.stock_left != null && <span className="ml-1.5 text-[12px] font-semibold text-[#7a5300]">{i.stock_left === 1 ? 'Resta 1' : `Restam ${i.stock_left}`}</span>}</span>
                        {n > 0 && <span className="absolute top-2 right-2 min-w-[26px] h-[26px] px-1.5 rounded-full bg-[#d90b12] text-white text-[13px] font-black flex items-center justify-center">{n}</span>}
                      </button>
                    );
                  })}
                </div>
                {!shown.length && <p className="text-center text-sm text-[#666] py-10">{menu.length ? 'Nenhum item encontrado.' : 'Nenhum item disponível no cardápio.'}</p>}
                </>
              )}
          </section>

          {/* Pedido */}
          <aside className="bg-white lg:border-l border-[#ece7dc] flex flex-col lg:min-h-0" aria-label="Pedido">
            <div className="flex-1 lg:overflow-y-auto p-4 space-y-5">
              {last && !lines.length && (
                <div className="rounded-2xl bg-[#e6f6ea] text-[#14532d] p-4">
                  <p className="font-bold flex items-center gap-2"><ChefHat size={18} /> Pedido #{last.order_number} na cozinha</p>
                  <p className="text-sm mt-0.5">{last.delivery_address} · {brl(last.total)}</p>
                  <button onClick={() => void printOrder(last, restaurant?.name).then(r => { if (!r.ok) toast.error(r.error ?? 'Não imprimiu.'); })}
                    className="mt-3 h-10 px-4 rounded-xl bg-white font-bold text-sm flex items-center gap-2"><Printer size={16} /> Imprimir de novo</button>
                </div>
              )}
              {!lines.length ? (!last && <p className="text-sm text-[#666] py-8 text-center">Toque nos itens do cardápio para montar o pedido.</p>) : (
                <ul className="divide-y divide-[#f0ece3]">
                  {lines.map(l => (
                    <li key={l.key} className="py-3 first:pt-0 flex items-start gap-3">
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-[15px] text-[#1a1a1a]">{l.item.name}</p>
                        {lineSummary(l) && <p className="text-[13px] text-[#666]">{lineSummary(l)}</p>}
                        <div className="flex flex-wrap items-center gap-x-3 text-[14px] text-[#444]">
                          <span>{brl(unitOf(l) * l.quantity)}</span>
                          <button onClick={() => setCustom(l)} aria-label={`Mudar o valor de ${l.item.name}`} className="h-9 inline-flex items-center gap-1 text-[13px] font-semibold text-[#d90b12] hover:underline"><PencilLine size={13} /> Mudar valor</button>
                        </div>
                      </div>
                      <div className="flex items-center rounded-xl border border-[#e0dacd] shrink-0">
                        <button onClick={() => qty(l.key, -1)} aria-label={l.quantity > 1 ? `Diminuir ${l.item.name}` : `Tirar ${l.item.name}`} className="w-10 h-10 flex items-center justify-center text-[#d90b12]">{l.quantity > 1 ? <Minus size={16} /> : <Trash2 size={16} />}</button>
                        <b className="w-6 text-center tabular-nums">{l.quantity}</b>
                        <button onClick={() => qty(l.key, 1)} aria-label={`Aumentar ${l.item.name}`} className="w-10 h-10 flex items-center justify-center text-[#d90b12]"><Plus size={16} /></button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {lines.length > 0 && (
                <>
                  <div>
                    <p className="text-sm font-semibold text-[#333] mb-2">Onde</p>
                    <div className="flex flex-wrap gap-2">
                      {(['Balcão', 'Mesa', 'Para viagem'] as Place[]).map(p => <button key={p} aria-pressed={place === p} onClick={() => { setPlace(p); if (p === 'Mesa') setTimeout(() => document.getElementById('mesa')?.focus(), 0); }} className={chip(place === p)}>{p}</button>)}
                      {place === 'Mesa' && <input id="mesa" value={table} onChange={e => setTable(e.target.value.slice(0, 12))} placeholder="Nº" aria-label="Número da mesa" className="h-10 w-16 px-3 rounded-xl border border-gray-400 text-sm font-bold outline-none focus:border-[#d90b12]" />}
                    </div>
                    {place === 'Para viagem' && (
                      <label className="block mt-3 text-sm font-semibold text-[#333]">Endereço para entrega (opcional)
                        <input value={address} onChange={e => setAddress(e.target.value.slice(0, 250))} placeholder="Rua, número e referência" autoComplete="off"
                          className="mt-1.5 w-full h-11 px-3 rounded-xl border border-gray-300 text-sm font-normal outline-none focus:border-[#d90b12]" />
                      </label>
                    )}
                    {place === 'Para viagem' && address.trim() && (
                      <div className="mt-2"><NeighborhoodField id="bairro-balcao" value={hood} onChange={setHood}
                        className="w-full h-11 px-3 rounded-xl border border-gray-300 text-sm bg-white outline-none focus:border-[#d90b12]" /></div>
                    )}
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-[#333] mb-2">Pagamento</p>
                    <div className="grid grid-cols-3 gap-2">
                      {PAYMENTS.map(([k, l]) => <button key={k} aria-pressed={payment === k} onClick={() => setPayment(k)} className={chip(payment === k)}>{l}</button>)}
                    </div>
                    {place === 'Para viagem' && (
                      <>
                        <p className="text-sm font-semibold text-[#333] mt-3 mb-2">Quando recebe?</p>
                        <div className="grid grid-cols-2 gap-2">
                          <button aria-pressed={paid} onClick={() => setPaid(true)} className={chip(paid)}>Já está pago</button>
                          <button aria-pressed={!paid} onClick={() => setPaid(false)} className={chip(!paid)}>Receber na entrega</button>
                        </div>
                        {!paid && <p className="mt-1.5 text-xs text-[#777]">O entregador leva a maquininha ou recebe o dinheiro. Informe o endereço.</p>}
                      </>
                    )}
                    {payment === 'cash' && <div className="mt-3"><ChangeField total={total} value={change} onChange={setChange} /></div>}
                  </div>
                  <div className="grid gap-3">
                    <label className="text-sm font-semibold text-[#333]">Nome do cliente (opcional)
                      <input value={name} onChange={e => setName(e.target.value.slice(0, 60))} className="mt-1.5 w-full h-11 px-3 rounded-xl border border-gray-300 text-sm font-normal outline-none focus:border-[#d90b12]" />
                    </label>
                    <label className="text-sm font-semibold text-[#333]">Observação para a cozinha (opcional)
                      <input value={notes} onChange={e => setNotes(e.target.value.slice(0, 300))} className="mt-1.5 w-full h-11 px-3 rounded-xl border border-gray-300 text-sm font-normal outline-none focus:border-[#d90b12]" />
                    </label>
                  </div>
                </>
              )}
            </div>

            <div className="sticky bottom-0 bg-white border-t border-[#ece7dc] p-4 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)]">
              <p className="flex justify-between items-baseline mb-3"><span className="font-semibold text-[#444]">Total</span><b className="text-2xl text-[#1a1a1a] tabular-nums">{brl(total)}</b></p>
              <button onClick={() => void send()} disabled={busy || !lines.length}
                className="w-full h-14 rounded-2xl bg-[#d90b12] hover:bg-[#b8070d] text-white font-bold text-[16px] flex items-center justify-center gap-2 disabled:bg-gray-300 disabled:text-gray-600">
                {busy ? <Loader2 size={20} className="animate-spin" /> : <Printer size={20} />} Enviar para a cozinha
              </button>
            </div>
          </aside>
        </main>
      )}

      {custom && <CustomItemSheet {...(custom === 'new' ? {} : { fixed: custom.item.name, price: unitOf(custom) })} onClose={() => setCustom(null)} onSave={saveCustom} />}
      {sheet && (
        <ItemSheet item={sheet} groups={byItem[sheet.id] ?? []} onClose={() => setSheet(null)}
          onAdd={p => { add(sheet, p.options, p.note, p.quantity); setSheet(null); }} />
      )}
    </div>
  );
}
