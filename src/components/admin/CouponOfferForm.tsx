import { useEffect, useState } from 'react';
import { Gift, Send } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../../lib/supabase';
import { pct } from '../../helpers/useCoupons';

const brl = (n: number) => `R$ ${Number(n).toFixed(2).replace('.', ',')}`;
type Store = { id: string; name: string; city: string | null };
type Item = { id: string; name: string; price: number; category: string };

/** Admin: oferece um cupom para uma loja aceitar ou recusar. */
export function CouponOfferForm({ offer }: {
  offer: (o: { restaurantId: string; menuItemId: string; percent: number; uses: number; platformPercent: number }) => Promise<void>;
}) {
  const [stores, setStores] = useState<Store[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [storeId, setStoreId] = useState('');
  const [itemId, setItemId] = useState('');
  const [percent, setPercent] = useState('20');
  const [uses, setUses] = useState('5');
  const [mode, setMode] = useState<'all' | 'half' | 'custom'>('half');
  const [custom, setCustom] = useState('10');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    void supabase.from('restaurants').select('id, name, city').eq('hidden_by_admin', false).order('name')
      .then(({ data }) => setStores((data ?? []) as Store[]));
  }, []);
  useEffect(() => {
    setItemId(''); setItems([]);
    if (!storeId) return;
    void supabase.from('menu_items').select('id, name, price, category').eq('restaurant_id', storeId).eq('available', true)
      .order('sort_order').order('created_at')
      .then(({ data }) => setItems(((data ?? []) as Item[]).map(i => ({ ...i, price: Number(i.price) }))));
  }, [storeId]);

  const p = Number(percent.replace(',', '.'));
  const plat = mode === 'all' ? p : mode === 'half' ? Math.round((p / 2) * 100) / 100 : Number(custom.replace(',', '.'));
  const item = items.find(i => i.id === itemId);
  const off = item ? item.price * (p / 100) : 0;

  const send = async () => {
    const u = Math.round(Number(uses));
    if (!storeId || !itemId) { toast.error('Escolha a loja e o item.'); return; }
    if (!(p >= 1 && p <= 50)) { toast.error('O desconto precisa ser de 1% a 50%.'); return; }
    if (!(u >= 1 && u <= 100)) { toast.error('A quantidade precisa ser de 1 a 100.'); return; }
    if (!(plat >= 0 && plat <= p)) { toast.error(`A parte do Pá Pum precisa ser de 0% a ${pct(p)}.`); return; }
    setSending(true);
    try {
      await offer({ restaurantId: storeId, menuItemId: itemId, percent: p, uses: u, platformPercent: plat });
      toast.success('Oferta enviada! A loja recebeu a notificação para aceitar ou recusar.');
      setItemId('');
    } catch (err: any) { toast.error(err.message); }
    finally { setSending(false); }
  };

  const field = 'w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-[#d90b12] bg-white';
  const chip = (on: boolean) => `h-9 px-3 rounded-full text-xs font-bold border ${on ? 'bg-[#d90b12] text-white border-[#d90b12]' : 'bg-white text-[#555] border-gray-200'}`;
  return (
    <section className="bg-white rounded-2xl shadow-sm p-4 space-y-3">
      <h3 className="text-sm font-bold text-[#1a1a1a] flex items-center gap-2"><Gift size={15} className="text-[#d90b12]" /> Oferecer cupom para uma loja</h3>
      <div className="grid sm:grid-cols-2 gap-2">
        <label className="text-xs text-[#666] font-semibold">Loja
          <select value={storeId} onChange={e => setStoreId(e.target.value)} className={`${field} mt-1`}>
            <option value="">Escolha a loja…</option>
            {stores.map(s => <option key={s.id} value={s.id}>{s.name}{s.city ? ` · ${s.city}` : ''}</option>)}
          </select>
        </label>
        <label className="text-xs text-[#666] font-semibold">Item
          <select value={itemId} onChange={e => setItemId(e.target.value)} disabled={!storeId} className={`${field} mt-1 disabled:opacity-50`}>
            <option value="">{storeId && items.length === 0 ? 'Nenhum item disponível' : 'Escolha o item…'}</option>
            {items.map(i => <option key={i.id} value={i.id}>{i.name} — {brl(i.price)}</option>)}
          </select>
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-[#666] font-semibold">Desconto (%)
          <input value={percent} onChange={e => setPercent(e.target.value)} inputMode="decimal" className={`${field} mt-1 font-bold`} />
        </label>
        <label className="text-xs text-[#666] font-semibold">Quantidade de cupons
          <input value={uses} onChange={e => setUses(e.target.value)} inputMode="numeric" className={`${field} mt-1 font-bold`} />
        </label>
      </div>
      <div>
        <p className="text-xs text-[#666] font-semibold mb-1.5">Quem paga o desconto</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setMode('half')} className={chip(mode === 'half')}>Metade cada</button>
          <button type="button" onClick={() => setMode('all')} className={chip(mode === 'all')}>Tudo pelo Pá Pum</button>
          <button type="button" onClick={() => setMode('custom')} className={chip(mode === 'custom')}>Outra divisão</button>
        </div>
        {mode === 'custom' && (
          <label className="mt-2 flex items-center gap-2 text-xs text-[#666] font-semibold">Pá Pum paga
            <input value={custom} onChange={e => setCustom(e.target.value)} inputMode="decimal" className="w-20 border border-gray-200 rounded-lg px-2 py-1.5 text-sm font-bold outline-none focus:border-[#d90b12]" />
            % do preço
          </label>
        )}
        {p > 0 && plat >= 0 && plat <= p && (
          <p className="mt-1.5 text-[11px] text-[#555]">Pá Pum <b>{pct(plat)}</b> · loja <b>{pct(Math.max(0, p - plat))}</b></p>
        )}
      </div>
      {item && p > 0 && (
        <p className="text-xs text-[#555] bg-[#fffbef] rounded-xl p-2.5">
          {item.name}: de {brl(item.price)} por <b className="text-[#d90b12]">{brl(item.price - off)}</b>.
          Custo máximo para o Pá Pum: <b>{brl(item.price * (Math.min(plat, p) / 100) * (Math.round(Number(uses)) || 0))}</b>.
        </p>
      )}
      <button onClick={send} disabled={sending || !storeId || !itemId}
        className="w-full h-10 rounded-xl bg-[#d90b12] text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50">
        <Send size={15} /> {sending ? 'Enviando…' : 'Enviar oferta para a loja'}
      </button>
    </section>
  );
}
