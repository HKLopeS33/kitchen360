import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import logo from '../assets/logo.webp';
import { isStandalone } from '../helpers/pwaInstall';

// App instalado (PWA ou APK): a abertura aparece sempre.
// Site no navegador: uma vez por visita (não repete a cada recarregar).
// "?splash=1" força a abertura (para testar).
const SESSION_KEY = 'splash-shown';
function shouldShow() {
  if (typeof window === 'undefined') return false;
  if (new URLSearchParams(location.search).has('splash')) return true;
  if (Capacitor.isNativePlatform() || isStandalone()) return true;
  try {
    if (sessionStorage.getItem(SESSION_KEY)) return false;
    sessionStorage.setItem(SESSION_KEY, '1');
  } catch { /* sem armazenamento: mostra */ }
  return true;
}
const SHOW_SPLASH = shouldShow();

/* Vídeo de abertura. Ao trocar o vídeo, mude o nome do arquivo (v2, v3…)
   para os aparelhos baixarem o novo. */
const VIDEO_URL = '/splash/intro-v1.mp4';
const VIDEO_CACHE = 'splash-v1';
// Parte útil do quadro (o resto do vídeo é borda preta), em pixels do vídeo.
const FRAME = { w: 1280, h: 720 };
const CONTENT = { x: 437, y: 38, w: 406, h: 660 };
const BG = '#01362a'; // cor das bordas do vídeo: sem "piscar" preto antes de tocar

const WAIT_VIDEO_MS = 3000; // 1ª abertura: espera o vídeo baixar; se demorar, usa a splash estática
const STATIC_MS = 1100;
const FADE_MS = 350;

/** Vídeo guardado no aparelho depois da 1ª vez (sem baixar a cada abertura). */
async function loadVideo(): Promise<Blob | null> {
  try {
    if ('caches' in window) {
      const cache = await caches.open(VIDEO_CACHE);
      const hit = await cache.match(VIDEO_URL);
      if (hit) return await hit.blob();
      const res = await fetch(VIDEO_URL);
      if (!res.ok) return null;
      await cache.put(VIDEO_URL, res.clone());
      // Limpa versões antigas do vídeo.
      for (const k of await caches.keys()) if (k.startsWith('splash-') && k !== VIDEO_CACHE) void caches.delete(k);
      return await res.blob();
    }
    const res = await fetch(VIDEO_URL);
    return res.ok ? await res.blob() : null;
  } catch {
    return null;
  }
}

function reducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Splash de abertura do app instalado: vídeo da marca recortado para ocupar a
 * tela toda. Na 1ª abertura (vídeo ainda não baixado) mostra a splash estática.
 */
export function SplashScreen() {
  const [visible, setVisible] = useState(SHOW_SPLASH);
  const [fading, setFading] = useState(false);
  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  // box = área recortada (só a arte do vídeo); w/h/left/top = vídeo dentro dela.
  const [layout, setLayout] = useState({ boxW: 0, boxH: 0, w: 0, h: 0, left: 0, top: 0 });
  const done = useRef(false);

  const finish = () => {
    if (done.current) return;
    done.current = true;
    setFading(true);
    setTimeout(() => setVisible(false), FADE_MS);
  };

  // Decide entre vídeo e splash estática.
  useEffect(() => {
    if (!SHOW_SPLASH) return;
    let url: string | null = null;
    let decided = false;
    const fallback = () => { if (!decided) { decided = true; setTimeout(finish, STATIC_MS); } };

    if (reducedMotion()) { fallback(); return; }

    const timer = setTimeout(fallback, WAIT_VIDEO_MS);
    void loadVideo().then(blob => {
      if (decided || !blob) { if (!blob) fallback(); return; } // chegou tarde: fica guardado para a próxima
      decided = true;
      clearTimeout(timer);
      url = URL.createObjectURL(blob);
      setVideoSrc(url);
    });
    // Segurança: nunca prende o usuário na abertura.
    const hardStop = setTimeout(finish, 7000);
    return () => { clearTimeout(timer); clearTimeout(hardStop); if (url) URL.revokeObjectURL(url); };
  }, []);

  // Recorta a parte útil do vídeo para cobrir a tela (como object-fit: cover).
  useLayoutEffect(() => {
    if (!videoSrc) return;
    const fit = () => {
      const box = boxRef.current;
      if (!box) return;
      const W = box.clientWidth, H = box.clientHeight;
      // Celular (tela em pé): a arte cobre a tela toda.
      // Computador/tela larga: a arte fica inteira no centro, na altura da tela.
      const wide = W / H > (CONTENT.w / CONTENT.h) * 1.25;
      const s = wide ? H / CONTENT.h : Math.max(W / CONTENT.w, H / CONTENT.h);
      const boxW = Math.min(W, CONTENT.w * s);
      const boxH = Math.min(H, CONTENT.h * s);
      setLayout({
        boxW, boxH,
        w: FRAME.w * s,
        h: FRAME.h * s,
        left: boxW / 2 - (CONTENT.x + CONTENT.w / 2) * s,
        top: boxH / 2 - (CONTENT.y + CONTENT.h / 2) * s,
      });
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [videoSrc]);

  // Toca: tenta com som; se o aparelho bloquear, toca sem som.
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !videoSrc) return;
    v.muted = false;
    v.play().catch(() => { v.muted = true; v.play().catch(finish); });
  }, [videoSrc]);

  if (!visible) return null;

  return (
    <div
      ref={boxRef}
      onClick={videoSrc ? finish : undefined}
      className={`fixed inset-0 z-[9999] overflow-hidden transition-opacity ${fading ? 'opacity-0' : 'opacity-100'}`}
      style={{ background: videoSrc ? BG : 'radial-gradient(circle at 30% 20%, #3d6b1e, #1f3a0f 70%)', transitionDuration: `${FADE_MS}ms` }}
      aria-label="Abertura do Floresta Já"
    >
      {videoSrc ? (
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 overflow-hidden"
          style={{ width: layout.boxW, height: layout.boxH }}>
          <video
            ref={videoRef}
            src={videoSrc}
            playsInline
            preload="auto"
            onEnded={finish}
            onError={finish}
            className="absolute max-w-none"
            style={{ width: layout.w, height: layout.h, left: layout.left, top: layout.top }}
          />
        </div>
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center gap-5">
          <div className="w-28 h-28 rounded-[2rem] bg-[#eafbe0] shadow-[0_8px_32px_rgba(0,0,0,0.25)] flex items-center justify-center animate-scale-in">
            <img src={logo} alt="" width={80} height={80} className="w-20 h-20 object-contain" />
          </div>
          <div className="text-center animate-fade-in-up" style={{ animationDelay: '120ms' }}>
            <h1 className="text-3xl font-black text-white tracking-tight">Floresta Já</h1>
            <p className="text-sm text-[#bfe0a0] font-semibold mt-1">Sabores de Floresta - PE, na sua porta</p>
          </div>
        </div>
      )}
    </div>
  );
}
