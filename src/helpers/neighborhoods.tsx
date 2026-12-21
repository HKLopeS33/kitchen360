import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

/* Bairros de Floresta-PE. A lista oficial fica em app_settings (chave "bairros", um por linha),
   a mesma que o robô do WhatsApp usa. Esta aqui só vale se o banco não responder. */
const FALLBACK = [
  'Alto da Ermida', 'Bela Floresta', 'Bela Vista', 'Caetano I', 'Caetano II', 'Caraibeiras', 'Centro', 'COHAB',
  'Matadouro', 'Morada Nobre', 'Né Maniçoba (AABB)', 'Parque das Caraibeiras', 'Pedras de Josina', 'Santa Rosa',
  'São Francisco de Assis (DNER)', 'Três Marias', 'Zona rural (sítio ou povoado)',
];
let cache: string[] | null = null;

export function useNeighborhoods(): string[] {
  const [list, setList] = useState<string[]>(cache ?? FALLBACK);
  useEffect(() => {
    if (cache) return;
    void supabase.from('app_settings').select('value').eq('key', 'bairros').maybeSingle().then(({ data }) => {
      const l = String(data?.value ?? '').split(/\n|;/).map(s => s.trim()).filter(Boolean);
      if (l.length) { cache = l; setList(l); }
    });
  }, []);
  return list;
}

const OTHER = '__outro__';

/** Escolha do bairro: lista da cidade + "Outro", que abre um campo para digitar. */
export function NeighborhoodField({ value, onChange, className, required, id = 'bairro' }: {
  value: string; onChange: (v: string) => void; className: string; required?: boolean; id?: string;
}) {
  const list = useNeighborhoods();
  const known = !value || list.some(b => b.toLowerCase() === value.toLowerCase());
  const [typing, setTyping] = useState(!known);
  useEffect(() => { if (!known) setTyping(true); }, [known]);
  return (
    <div className="space-y-2">
      <select id={id} value={typing ? OTHER : value} required={required && !typing}
        onChange={e => { if (e.target.value === OTHER) { setTyping(true); onChange(''); setTimeout(() => document.getElementById(`${id}-outro`)?.focus(), 0); } else { setTyping(false); onChange(e.target.value); } }}
        className={className}>
        <option value="">Escolha o bairro</option>
        {list.map(b => <option key={b} value={b}>{b}</option>)}
        <option value={OTHER}>Outro bairro (digitar)</option>
      </select>
      {typing && (
        <input id={`${id}-outro`} value={value} onChange={e => onChange(e.target.value.slice(0, 60))} required={required}
          placeholder="Nome do bairro, loteamento ou povoado" className={className} />
      )}
    </div>
  );
}
