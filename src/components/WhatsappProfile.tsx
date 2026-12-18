import { useEffect, useRef, useState } from 'react';
import { Camera, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { invokeFunction } from '../lib/supabase';

type Profile = { about?: string; address?: string; description?: string; email?: string; profile_picture_url?: string; websites?: string[] };
const INPUT = 'mt-1 w-full px-3 rounded-xl border border-gray-200 text-sm text-[#1a1a1a] bg-white';

/** Corta a imagem no centro, em quadrado de 640 px, e devolve em JPG (a Meta pede de 192 a 640 px, até 5 MB). */
function squareJpeg(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const side = Math.min(img.width, img.height);
      if (side < 192) { reject(new Error('A foto é muito pequena. Use uma de pelo menos 192 × 192 pixels.')); return; }
      const out = Math.min(640, side);
      const c = document.createElement('canvas');
      c.width = out; c.height = out;
      const g = c.getContext('2d');
      if (!g) { reject(new Error('Não deu para preparar a foto.')); return; }
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, out, out);
      g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, out, out);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', 0.9));
    };
    img.onerror = () => reject(new Error('Não deu para abrir esta imagem. Use JPG ou PNG.'));
    img.src = URL.createObjectURL(file);
  });
}

/**
 * Perfil do WhatsApp da loja: foto, recado, descrição, endereço, e-mail e sites.
 * Sem restaurantId mexe na loja de quem está logado; com restaurantId (admin), na loja escolhida.
 */
export function WhatsappProfile({ restaurantId, storeUrl }: { restaurantId?: string; storeUrl?: string }) {
  const [p, setP] = useState<Profile | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState<'' | 'save' | 'photo'>('');
  const [preview, setPreview] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const extra = restaurantId ? { restaurantId } : {};

  async function load() {
    const { data, error } = await invokeFunction('whatsapp-connect', { body: { action: 'profile_get', ...extra } });
    if (error || data?.error) { setErr(data?.error ?? 'Não foi possível ler o perfil.'); return; }
    const prof = (data.profile ?? {}) as Profile;
    setP({ ...prof, websites: prof.websites?.length ? prof.websites : storeUrl ? [storeUrl] : [] });
  }
  useEffect(() => { void load(); }, [restaurantId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    if (!p) return;
    setBusy('save');
    const { data, error } = await invokeFunction('whatsapp-connect', { body: { action: 'profile_save', ...extra, about: p.about, description: p.description, address: p.address, email: p.email, websites: p.websites } });
    setBusy('');
    if (error || data?.error) { toast.error(data?.error ?? 'Não foi possível salvar.'); return; }
    toast.success('Perfil do WhatsApp atualizado. Pode levar alguns minutos para aparecer para os clientes.');
  }

  async function photo(f: File | undefined) {
    if (!f) return;
    let image: string;
    try { image = await squareJpeg(f); } catch (e) { toast.error((e as Error).message); return; }
    setPreview(image); setBusy('photo');
    const { data, error } = await invokeFunction('whatsapp-connect', { body: { action: 'profile_photo', ...extra, image } });
    setBusy('');
    if (error || data?.error) { setPreview(''); toast.error(data?.error ?? 'Não foi possível trocar a foto.'); return; }
    toast.success('Foto do WhatsApp trocada.');
  }

  if (err) return <p className="text-sm text-[#b4432d]">{err}</p>;
  if (!p) return <div className="h-24 rounded-xl bg-[#f3f0ea] animate-pulse" />;
  const site = (i: number, v: string) => { const w = [...(p.websites ?? [])]; w[i] = v; setP({ ...p, websites: w }); };
  const pic = preview || p.profile_picture_url;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => file.current?.click()} disabled={!!busy} aria-label="Trocar a foto do perfil"
          className="relative w-20 h-20 rounded-full overflow-hidden bg-[#f3f0ea] border border-gray-200 shrink-0 flex items-center justify-center disabled:opacity-70">
          {pic ? <img src={pic} alt="" className="w-full h-full object-cover" /> : <Camera size={22} className="text-[#888]" />}
          {busy === 'photo' && <span className="absolute inset-0 bg-black/40 flex items-center justify-center"><Loader2 size={20} className="animate-spin text-white" /></span>}
        </button>
        <div className="min-w-0">
          <button type="button" onClick={() => file.current?.click()} disabled={!!busy} className="h-10 px-4 rounded-xl border border-gray-300 bg-white text-sm font-bold disabled:opacity-50">Trocar foto</button>
          <p className="mt-1 text-xs text-[#666]">Quadrada, JPG ou PNG. A logo da loja fica ótima.</p>
        </div>
        <input ref={file} type="file" accept="image/jpeg,image/png" className="hidden" onChange={e => { void photo(e.target.files?.[0]); e.target.value = ''; }} />
      </div>

      <label className="block text-xs font-semibold text-[#666]">Recado (aparece embaixo do nome)
        <input value={p.about ?? ''} onChange={e => setP({ ...p, about: e.target.value })} maxLength={139} placeholder="Peça pelo WhatsApp ou pelo app PaPum 🍽️" className={`${INPUT} h-10`} />
      </label>
      <label className="block text-xs font-semibold text-[#666]">Descrição
        <textarea value={p.description ?? ''} onChange={e => setP({ ...p, description: e.target.value })} maxLength={512} rows={3} placeholder="O que a loja vende, dias e horários de entrega" className={`${INPUT} py-2`} />
      </label>
      <label className="block text-xs font-semibold text-[#666]">Endereço
        <input value={p.address ?? ''} onChange={e => setP({ ...p, address: e.target.value })} maxLength={256} className={`${INPUT} h-10`} />
      </label>
      <label className="block text-xs font-semibold text-[#666]">E-mail
        <input value={p.email ?? ''} onChange={e => setP({ ...p, email: e.target.value })} maxLength={128} type="email" className={`${INPUT} h-10`} />
      </label>
      <div className="grid sm:grid-cols-2 gap-2">
        <label className="block text-xs font-semibold text-[#666]">Site
          <input value={p.websites?.[0] ?? ''} onChange={e => site(0, e.target.value)} maxLength={256} placeholder="https://" className={`${INPUT} h-10`} />
        </label>
        <label className="block text-xs font-semibold text-[#666]">Outro site (opcional)
          <input value={p.websites?.[1] ?? ''} onChange={e => site(1, e.target.value)} maxLength={256} placeholder="https://instagram.com/…" className={`${INPUT} h-10`} />
        </label>
      </div>
      <p className="text-xs text-[#666]">O nome que aparece no WhatsApp não muda por aqui: quem aprova é a Meta.</p>
      <button type="button" onClick={() => void save()} disabled={!!busy} className="h-10 px-5 rounded-xl bg-[#d90b12] text-white text-sm font-bold disabled:opacity-50 flex items-center gap-2">
        {busy === 'save' && <Loader2 size={15} className="animate-spin" />} Salvar perfil
      </button>
    </div>
  );
}
