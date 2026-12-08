import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import QRCode from 'qrcode';
import { Copy, Download, Loader2, Share2, X } from 'lucide-react';
import logoUrl from '../assets/logo.webp';
import { storeUrl } from '../helpers/siteUrl';

type Store = { id: string; name: string; category?: string | null; city?: string | null; state?: string | null; logo_url?: string | null; image_url?: string | null; free_shipping?: boolean | null };
type Theme = 'red' | 'yellow' | 'dark';

const W = 1080, H = 1920;
/** Instagram do PaPum (lojas marcam nos stories). */
export const PAPUM_IG = '@papumdelivery.oficial';
const THEMES: Record<Theme, { bg: string; bg2: string; bolt: string; text: string; accent: string; label: string }> = {
  red: { bg: '#d90b12', bg2: '#a8060b', bolt: '#ffd000', text: '#ffffff', accent: '#ffd000', label: 'Vermelho' },
  yellow: { bg: '#ffd000', bg2: '#f5b400', bolt: '#d90b12', text: '#1a1a1a', accent: '#d90b12', label: 'Amarelo' },
  dark: { bg: '#1a1a1a', bg2: '#000000', bolt: '#d90b12', text: '#ffffff', accent: '#ffd000', label: 'Preto' },
};

function loadImg(src: string): Promise<HTMLImageElement | null> {
  return new Promise(res => {
    const i = new Image();
    i.crossOrigin = 'anonymous';
    i.onload = () => res(i);
    i.onerror = () => res(null);
    i.src = src;
  });
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}

/** Desenha a imagem cobrindo a área (como object-cover). */
function cover(c: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const s = Math.max(w / img.width, h / img.height);
  const sw = w / s, sh = h / s;
  c.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}

/** Quebra o texto em até `max` linhas que caibam na largura. */
function lines(c: CanvasRenderingContext2D, text: string, width: number, max: number) {
  const words = text.split(/\s+/); const out: string[] = []; let cur = '';
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (c.measureText(t).width <= width) cur = t;
    else { if (cur) out.push(cur); cur = w; }
  }
  if (cur) out.push(cur);
  if (out.length > max) { out.length = max; out[max - 1] = out[max - 1].replace(/\s*\S*$/, '…'); }
  return out;
}

function bolt(c: CanvasRenderingContext2D, x: number, y: number, s: number, color: string, alpha: number) {
  c.save(); c.globalAlpha = alpha; c.fillStyle = color; c.translate(x, y); c.scale(s, s);
  c.beginPath(); c.moveTo(60, 0); c.lineTo(10, 110); c.lineTo(52, 110); c.lineTo(30, 200); c.lineTo(100, 75); c.lineTo(58, 75); c.lineTo(80, 0); c.closePath(); c.fill();
  c.restore();
}

const capital = (s?: string | null) => (s ?? '').replace(/^\w/, m => m.toUpperCase());

async function drawArt(canvas: HTMLCanvasElement, store: Store, theme: Theme) {
  const t = THEMES[theme];
  const c = canvas.getContext('2d')!;
  canvas.width = W; canvas.height = H;
  await document.fonts?.ready;
  const font = (w: number, px: number) => `${w} ${px}px Inter, system-ui, -apple-system, sans-serif`;
  const url = storeUrl(store.id);
  const [logo, storeLogo, photo, qr] = await Promise.all([
    loadImg(logoUrl),
    store.logo_url ? loadImg(store.logo_url) : Promise.resolve(null),
    store.image_url ? loadImg(store.image_url) : Promise.resolve(null),
    QRCode.toDataURL(url, { margin: 1, width: 360, color: { dark: '#1a1a1a', light: '#ffffff' } }).then(loadImg),
  ]);

  // Fundo com raios
  const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, t.bg); g.addColorStop(1, t.bg2);
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  bolt(c, -40, 120, 2.6, t.bolt, 0.14); bolt(c, 820, 40, 1.8, t.bolt, 0.18); bolt(c, 860, 1420, 2.4, t.bolt, 0.14); bolt(c, -30, 1500, 1.6, t.bolt, 0.12);

  // Logo do PaPum
  if (logo) { const lw = 380, lh = lw * logo.height / logo.width; c.drawImage(logo, (W - lw) / 2, 90, lw, lh); }

  // Chamada
  c.textAlign = 'center'; c.fillStyle = t.text;
  c.font = font(900, 92); c.fillText('AGORA ESTAMOS NO', W / 2, 470);
  c.fillStyle = t.accent; c.font = font(900, 150); c.fillText('PAPUM!', W / 2, 620);

  // Cartão da loja
  const cx = 90, cy = 690, cw = W - 180, ch = 820;
  c.save(); c.shadowColor = 'rgba(0,0,0,.28)'; c.shadowBlur = 60; c.shadowOffsetY = 24;
  roundRect(c, cx, cy, cw, ch, 56); c.fillStyle = '#fff'; c.fill(); c.restore();
  const ph = 320;
  c.save(); roundRect(c, cx, cy, cw, ch, 56); c.clip();
  if (photo) cover(c, photo, cx, cy, cw, ph);
  else { const pg = c.createLinearGradient(cx, cy, cx + cw, cy + ph); pg.addColorStop(0, '#fff4d6'); pg.addColorStop(1, '#ffd000'); c.fillStyle = pg; c.fillRect(cx, cy, cw, ph); }
  c.restore();

  // Logo da loja (círculo sobre a foto)
  const r = 110, lx = W / 2, ly = cy + ph;
  c.save(); c.shadowColor = 'rgba(0,0,0,.2)'; c.shadowBlur = 24; c.beginPath(); c.arc(lx, ly, r + 10, 0, Math.PI * 2); c.fillStyle = '#fff'; c.fill(); c.restore();
  c.save(); c.beginPath(); c.arc(lx, ly, r, 0, Math.PI * 2); c.clip();
  if (storeLogo) {
    // Logo inteira (contain) sobre fundo branco: logos largas não ficam cortadas.
    c.fillStyle = '#fff'; c.fillRect(lx - r, ly - r, r * 2, r * 2);
    const box = r * 1.6, s = Math.min(box / storeLogo.width, box / storeLogo.height);
    const w = storeLogo.width * s, h = storeLogo.height * s;
    c.drawImage(storeLogo, lx - w / 2, ly - h / 2, w, h);
  }
  else { c.fillStyle = '#d90b12'; c.fillRect(lx - r, ly - r, r * 2, r * 2); c.fillStyle = '#fff'; c.font = font(900, 110); c.textBaseline = 'middle'; c.fillText(store.name.trim().charAt(0).toUpperCase(), lx, ly + 6); c.textBaseline = 'alphabetic'; }
  c.restore();

  // Nome e detalhes (a fonte diminui para o nome caber em até 2 linhas)
  c.fillStyle = '#1a1a1a';
  let size = 76, nameLines: string[] = [];
  for (; size >= 52; size -= 4) {
    c.font = font(900, size);
    nameLines = lines(c, store.name, cw - 100, 99);
    if (nameLines.length <= 2 && nameLines.every(l => c.measureText(l).width <= cw - 100)) break;
  }
  if (nameLines.length > 2) nameLines = lines(c, store.name, cw - 100, 2);
  const sub = [capital(store.category), store.city ? `${store.city}${store.state ? ` - ${store.state}` : ''}` : ''].filter(Boolean).join(' · ');
  const lineH = size * 1.12;
  const blockH = nameLines.length * lineH + (sub ? 52 : 0) + 28 + 76;
  const top = ly + r + 30, bottom = cy + ch - 40;
  let y = top + Math.max(0, (bottom - top - blockH) / 2) + size * 0.85;
  for (const l of nameLines) { c.fillText(l, W / 2, y); y += lineH; }
  y -= lineH - size * 0.3;
  if (sub) { c.fillStyle = '#777'; c.font = font(600, 40); y += 48; c.fillText(sub, W / 2, y); }
  y += 28;

  // Selos
  const pills = ['Pix ou cartão', store.free_shipping ? 'Frete grátis' : 'Peça pelo app'];
  c.font = font(800, 36);
  const pw = pills.map(p => c.measureText(p).width + 70); const gap = 24;
  let px = W / 2 - (pw.reduce((a, b) => a + b, 0) + gap * (pills.length - 1)) / 2;
  const py = y;
  pills.forEach((p, i) => {
    roundRect(c, px, py, pw[i], 76, 38); c.fillStyle = i === 0 ? '#fff3cc' : '#ffe9ea'; c.fill();
    c.fillStyle = i === 0 ? '#7a4d00' : '#d90b12'; c.fillText(p, px + pw[i] / 2, py + 51); px += pw[i] + gap;
  });

  // QR + chamada final
  const qy = cy + ch + 50, qs = 210;
  c.save(); c.shadowColor = 'rgba(0,0,0,.2)'; c.shadowBlur = 30; roundRect(c, 110, qy, qs + 40, qs + 40, 32); c.fillStyle = '#fff'; c.fill(); c.restore();
  if (qr) c.drawImage(qr, 130, qy + 20, qs, qs);
  c.textAlign = 'left'; c.fillStyle = t.text;
  c.font = font(900, 64); c.fillText('Peça agora!', 410, qy + 85);
  c.font = font(600, 38); c.globalAlpha = 0.92;
  c.fillText('Aponte a câmera para o', 410, qy + 148); c.fillText('código ou toque no link', 410, qy + 196);
  c.globalAlpha = 1;
  c.textAlign = 'center'; c.font = font(800, 34); c.fillStyle = t.accent;
  c.fillText(`${PAPUM_IG}  •  papumdelivery.com.br`, W / 2, H - 56);
}

/** Quadro "Compartilhe sua loja": arte 9:16 para stories/status + link. */
export function ShareStoreArt({ store, onClose }: { store: Store; onClose: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [theme, setTheme] = useState<Theme>('red');
  const [busy, setBusy] = useState(true);
  const url = storeUrl(store.id);

  useEffect(() => {
    let alive = true;
    setBusy(true);
    if (ref.current) void drawArt(ref.current, store, theme).finally(() => alive && setBusy(false));
    return () => { alive = false; };
  }, [store, theme]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k); document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = ''; };
  }, [onClose]);

  const fileName = `papum-${store.name.toLowerCase().normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') || 'loja'}.png`;
  // toBlob não devolve nada (responde no callback): o "?? res(null)" antigo resolvia null na hora.
  const blob = () => new Promise<Blob | null>(res => {
    const cv = ref.current;
    if (!cv) { res(null); return; }
    try { cv.toBlob(b => res(b), 'image/png'); } catch { res(null); }
  });

  async function download() {
    const b = await blob(); if (!b) { toast.error('Não foi possível gerar a imagem.'); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = fileName; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast.success('Imagem salva! Poste nos stories e no status do WhatsApp.');
  }
  async function share() {
    const b = await blob(); if (!b) return;
    const file = new File([b], fileName, { type: 'image/png' });
    const text = `Agora ${store.name} está no PaPum! ${PAPUM_IG} Peça aqui: ${url}`;
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text, title: store.name });
      else if (navigator.share) await navigator.share({ title: store.name, text, url });
      else { await download(); }
    } catch { /* cancelado */ }
  }
  async function copyIg() {
    try { await navigator.clipboard.writeText(PAPUM_IG); toast.success(`${PAPUM_IG} copiado! Cole na figurinha Menção do story.`); } catch { toast.error('Não foi possível copiar.'); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(url); toast.success('Link copiado!'); } catch { toast.error('Não foi possível copiar.'); }
  }

  // Portal no <body>: o cartão de origem tem animação (transform), que prenderia o "fixed" dentro dele.
  return createPortal(
    <div className="fixed inset-0 z-[70] bg-black/70 flex items-end sm:items-center justify-center" onClick={onClose} role="dialog" aria-modal="true" aria-label="Compartilhe sua loja">
      <div className="bg-white w-full sm:max-w-[760px] rounded-t-3xl sm:rounded-3xl max-h-[94vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 pt-4 pb-2">
          <div>
            <p className="font-black text-[#1a1a1a] text-lg">Compartilhe sua loja</p>
            <p className="text-xs text-[#888]">Arte pronta para stories do Instagram e status do WhatsApp</p>
          </div>
          <button onClick={onClose} className="w-10 h-10 rounded-full hover:bg-gray-100 flex items-center justify-center" aria-label="Fechar"><X size={20} /></button>
        </div>
        <div className="sm:flex gap-5 px-5 pb-5">
          <div className="relative mx-auto w-[min(62vw,300px)] sm:w-[300px] shrink-0 aspect-[9/16] rounded-2xl overflow-hidden bg-[#f3f0ea] shadow-md">
            <canvas ref={ref} className="w-full h-full" />
            {busy && <div className="absolute inset-0 flex items-center justify-center bg-white/60"><Loader2 className="animate-spin text-[#d90b12]" /></div>}
          </div>
          <div className="flex-1 mt-4 sm:mt-1 space-y-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#999] mb-2">Cor</p>
              <div className="flex gap-2">
                {(Object.keys(THEMES) as Theme[]).map(k => (
                  <button key={k} onClick={() => setTheme(k)}
                    className={`flex items-center gap-2 h-10 px-3 rounded-xl border-2 text-sm font-bold ${theme === k ? 'border-[#1a1a1a]' : 'border-[#ece7dc]'}`}>
                    <span className="w-5 h-5 rounded-full border border-black/10" style={{ background: THEMES[k].bg }} /> {THEMES[k].label}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <button onClick={() => void share()} disabled={busy} className="w-full h-12 rounded-xl bg-[#d90b12] hover:bg-[#b8070d] text-white font-bold flex items-center justify-center gap-2 disabled:opacity-50"><Share2 size={17} /> Compartilhar arte</button>
              <button onClick={() => void download()} disabled={busy} className="w-full h-12 rounded-xl bg-[#1a1a1a] text-white font-bold flex items-center justify-center gap-2 disabled:opacity-50"><Download size={17} /> Baixar imagem</button>
              <button onClick={() => void copy()} className="w-full h-12 rounded-xl border-2 border-[#ece7dc] text-[#1a1a1a] font-bold flex items-center justify-center gap-2"><Copy size={16} /> Copiar link da loja</button>
            </div>
            <div className="rounded-2xl bg-gradient-to-br from-[#fff4f0] to-[#fff0f6] border border-[#f7d6dc] p-3.5">
              <p className="text-[13px] font-bold text-[#1a1a1a]">Marque o PaPum no story 📸</p>
              <p className="text-[12px] text-[#666] mt-0.5 leading-relaxed">Poste a arte, adicione a figurinha <b>Menção</b> com <b>{PAPUM_IG}</b> e a figurinha <b>Link</b> com o endereço da sua loja.</p>
              <button onClick={() => void copyIg()} className="mt-2 h-9 px-3 rounded-lg bg-white border border-[#f0c9d0] text-[13px] font-bold text-[#c13584] flex items-center gap-1.5"><Copy size={14} /> Copiar {PAPUM_IG}</button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
