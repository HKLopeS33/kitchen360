import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Plus, Route, Trash2, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { translateError } from '../../lib/errorMessages';
import { useNeighborhoods } from '../../helpers/neighborhoods';

type Region = { name: string; bairros: string[] };
const KEYS = ['courier_batch_max', 'courier_batch_store_km', 'courier_regions'];
const inp = 'h-11 px-3 rounded-xl border border-gray-300 bg-white text-sm text-[#1a1a1a]';

/** Quantos pedidos o entregador leva por vez e quais bairros ficam na mesma direção. */
export function BatchSettings() {
  const hoods = useNeighborhoods();
  const [max, setMax] = useState<string | null>(null); // null = SQL ainda não rodado
  const [km, setKm] = useState('1');
  const [regions, setRegions] = useState<Region[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    supabase.from('app_settings').select('key, value').in('key', KEYS).then(({ data }) => {
      const v = Object.fromEntries(((data as { key: string; value: string }[]) ?? []).map(r => [r.key, r.value]));
      if (!v.courier_batch_max) return;
      setMax(v.courier_batch_max); setKm((v.courier_batch_store_km ?? '1').replace('.', ','));
      try {
        const l = JSON.parse(v.courier_regions || '[]');
        if (Array.isArray(l)) setRegions(l.filter(r => r && typeof r.name === 'string' && Array.isArray(r.bairros)));
      } catch { /* configuração inválida: começa vazia */ }
    });
  }, []);
  if (max == null) return null;
  const used = new Set(regions.flatMap(r => r.bairros));
  const left = hoods.filter(b => !used.has(b));
  const patch = (i: number, r: Partial<Region>) => setRegions(l => l.map((x, j) => j === i ? { ...x, ...r } : x));

  async function save() {
    const n = Number(km.replace(',', '.'));
    if (!(n >= 0 && n <= 20) || !km.trim()) { toast.error('A distância entre lojas precisa ser de 0 a 20 km.'); return; }
    const list = regions.map(r => ({ name: r.name.trim(), bairros: r.bairros }));
    if (list.some(r => !r.name)) { toast.error('Dê um nome para cada região.'); return; }
    if (new Set(list.map(r => r.name.toLowerCase())).size !== list.length) { toast.error('Há duas regiões com o mesmo nome.'); return; }
    if (list.some(r => r.bairros.length < 2)) { toast.error('Cada região precisa de pelo menos 2 bairros.'); return; }
    setBusy(true);
    const now = new Date().toISOString();
    const { error } = await supabase.from('app_settings').upsert([
      { key: 'courier_batch_max', value: max!, updated_at: now }, { key: 'courier_batch_store_km', value: String(n), updated_at: now },
      { key: 'courier_regions', value: JSON.stringify(list), updated_at: now }]);
    setBusy(false);
    if (error) toast.error(translateError(error)); else { setRegions(list); toast.success('Corridas na mesma direção salvas.'); }
  }

  return (
    <div className="bg-white rounded-2xl shadow-sm p-5">
      <h3 className="font-bold text-[#1a1a1a] flex items-center gap-2"><Route size={16} className="text-[#e8590c]" /> Pedidos na mesma direção</h3>
      <p className="text-[13px] text-[#555] mt-1">O entregador pode somar pedidos à corrida até retirar o primeiro. Cada entrega paga o valor normal.</p>
      <div className="grid sm:grid-cols-2 gap-3 mt-4 max-w-xl">
        <label className="text-xs font-semibold text-[#555]">Pedidos por vez
          <select value={max} onChange={e => setMax(e.target.value)} className={`${inp} w-full mt-1`}><option value="1">1 (desligado)</option><option value="2">Até 2</option><option value="3">Até 3</option></select></label>
        <label className="text-xs font-semibold text-[#555]">Distância máxima entre as lojas (km)
          <input value={km} onChange={e => setKm(e.target.value.replace(/[^\d.,]/g, ''))} inputMode="decimal" className={`${inp} w-full mt-1`} /></label>
      </div>

      {max !== '1' && <>
        <h4 className="font-bold text-sm text-[#1a1a1a] mt-5">Regiões</h4>
        <p className="text-[13px] text-[#555]">Junte os bairros que ficam no mesmo caminho. Bairro fora de região só combina com ele mesmo. Zona rural fora de região vai sempre sozinha.</p>
        <ul className="mt-3 grid lg:grid-cols-2 gap-3">
          {regions.map((r, i) => (
            <li key={i} className="border border-gray-200 rounded-xl p-3 min-w-0">
              <div className="flex gap-2">
                <input value={r.name} onChange={e => patch(i, { name: e.target.value.slice(0, 40) })} placeholder="Nome da região" aria-label={`Nome da região ${i + 1}`} className={`${inp} flex-1 min-w-0 font-bold`} />
                <button onClick={() => setRegions(l => l.filter((_, j) => j !== i))} aria-label={`Remover região ${r.name || i + 1}`} className="w-11 h-11 shrink-0 rounded-xl border border-gray-200 text-[#b4080e] flex items-center justify-center"><Trash2 size={16} /></button>
              </div>
              {r.bairros.length > 0 && <ul className="flex flex-wrap gap-1.5 mt-2.5">
                {r.bairros.map(b => (
                  <li key={b}><button onClick={() => patch(i, { bairros: r.bairros.filter(x => x !== b) })} aria-label={`Tirar ${b}`} className="min-h-9 pl-3 pr-2 rounded-full bg-[#f4f3ef] text-[13px] font-semibold text-[#1a1a1a] flex items-center gap-1">{b} <X size={14} /></button></li>
                ))}
              </ul>}
              {left.length > 0 && <select value="" onChange={e => { if (e.target.value) patch(i, { bairros: [...r.bairros, e.target.value] }); }} aria-label={`Adicionar bairro em ${r.name || `região ${i + 1}`}`} className={`${inp} w-full mt-2.5`}>
                <option value="">Adicionar bairro</option>{left.map(b => <option key={b}>{b}</option>)}</select>}
            </li>
          ))}
        </ul>
        <button onClick={() => setRegions(l => [...l, { name: '', bairros: [] }])} className="mt-3 h-11 px-4 rounded-xl border border-[#d9d3c6] text-sm font-bold text-[#1a1a1a] flex items-center gap-1.5"><Plus size={16} /> Nova região</button>
      </>}
      <button onClick={() => void save()} disabled={busy} className="mt-4 h-11 px-4 rounded-xl bg-[#d90b12] text-white text-sm font-bold disabled:opacity-50 flex items-center gap-1.5">{busy && <Loader2 size={16} className="animate-spin" />} Salvar</button>
    </div>
  );
}
