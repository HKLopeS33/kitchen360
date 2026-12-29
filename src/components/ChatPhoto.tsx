import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { supabase } from '../lib/supabase';

/* Foto dentro da conversa: miniatura que abre em tela cheia. */

const BUCKET = 'conversas'; // pasta privada: só a loja da conversa lê
const HOUR = 3600;
const links = new Map<string, { url: string; until: number }>();

/** Endereço da foto: o próprio link (foto do cardápio) ou um link temporário da pasta privada. */
async function photoUrl(media: string): Promise<string | null> {
  if (/^https?:/.test(media)) return media;
  const hit = links.get(media);
  if (hit && hit.until > Date.now()) return hit.url;
  const { data } = await supabase.storage.from(BUCKET).createSignedUrl(media, 2 * HOUR);
  if (data?.signedUrl) links.set(media, { url: data.signedUrl, until: Date.now() + HOUR * 1000 });
  return data?.signedUrl ?? null;
}

export function ChatPhoto({ media, label }: { media: string; label: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [fail, setFail] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    setUrl(null); setFail(false);
    photoUrl(media).then(u => { if (alive) { setUrl(u); setFail(!u); } }, () => { if (alive) setFail(true); });
    return () => { alive = false; };
  }, [media]);

  if (fail) return <p className="text-sm italic opacity-80">Foto não disponível</p>;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} disabled={!url} aria-label={`Ampliar: ${label}`}
        className="relative block w-52 max-w-full h-52 -mx-1.5 mt-0.5 mb-1 rounded-xl overflow-hidden bg-black/10 cursor-zoom-in">
        {url ? <img src={url} alt={label} onError={() => { links.delete(media); setFail(true); }} className="w-full h-full object-cover" />
          : <Loader2 size={20} className="animate-spin absolute inset-0 m-auto" />}
        {url && <span aria-hidden className="absolute right-1.5 bottom-1.5 w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center"><ZoomIn size={16} /></span>}
      </button>
      {open && url && <PhotoViewer url={url} label={label} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Foto em tela cheia. Fecha no X, tocando fora, com Esc ou com o "voltar" do celular. */
export function PhotoViewer({ url, label, onClose }: { url: string; label: string; onClose: () => void }) {
  const [zoom, setZoom] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const done = useRef(onClose);
  done.current = onClose;

  // O "voltar" fecha só a foto: ela entra no histórico por cima da conversa.
  const close = () => { if (history.state?.photo) history.back(); else done.current(); };
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    if (!history.state?.photo) history.pushState({ ...history.state, photo: true }, '');
    const back = () => { if (!history.state?.photo) done.current(); };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Tab') { // o foco fica nos botões da foto
        e.preventDefault();
        const all = [...document.querySelectorAll<HTMLElement>('[data-photo-viewer] button')];
        all[(all.indexOf(document.activeElement as HTMLElement) + (e.shiftKey ? all.length - 1 : 1)) % all.length]?.focus();
      }
      if (e.key !== 'Escape') return;
      e.stopPropagation(); // sem isto, o Esc fecharia também a janela de conversas
      close();
    };
    window.addEventListener('popstate', back);
    document.addEventListener('keydown', key, true);
    closeBtn.current?.focus();
    return () => {
      window.removeEventListener('popstate', back);
      document.removeEventListener('keydown', key, true);
      before?.focus({ preventScroll: true });
    };
  }, []);

  // Amplia mantendo no centro o ponto que a pessoa tocou.
  function toggle(e?: MouseEvent<HTMLImageElement>) {
    const r = e?.currentTarget.getBoundingClientRect();
    const x = r ? (e!.clientX - r.left) / r.width : 0.5, y = r ? (e!.clientY - r.top) / r.height : 0.5;
    setZoom(!zoom);
    if (!zoom) requestAnimationFrame(() => requestAnimationFrame(() => {
      const a = area.current;
      a?.scrollTo(a.scrollWidth * x - a.clientWidth / 2, a.scrollHeight * y - a.clientHeight / 2);
    }));
  }

  const btn = 'w-11 h-11 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80';
  return createPortal(
    <div data-photo-viewer role="dialog" aria-modal="true" aria-label={label} className="fixed inset-0 z-[100] bg-black/90">
      <div ref={area} onClick={e => { if (e.target !== e.currentTarget && (e.target as HTMLElement).tagName === 'IMG') return; close(); }}
        className={`absolute inset-0 overscroll-contain ${zoom ? 'overflow-auto' : 'overflow-hidden flex items-center justify-center p-3'}`}>
        <img src={url} alt={label} onClick={toggle} draggable={false}
          className={zoom ? 'block w-[250%] max-w-none md:w-[160%] cursor-zoom-out' : 'max-w-full max-h-full object-contain rounded-lg cursor-zoom-in'} />
      </div>
      <div className="absolute right-3 top-[calc(0.75rem+env(safe-area-inset-top))] flex gap-2">
        <button type="button" onClick={() => toggle()} aria-label={zoom ? 'Diminuir a foto' : 'Aumentar a foto'} className={btn}>{zoom ? <ZoomOut size={20} /> : <ZoomIn size={20} />}</button>
        <button type="button" ref={closeBtn} onClick={close} aria-label="Fechar a foto" className={btn}><X size={22} /></button>
      </div>
    </div>, document.body);
}
