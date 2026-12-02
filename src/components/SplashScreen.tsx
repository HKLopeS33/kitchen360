import { useEffect, useRef, useState } from 'react';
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

/* Vídeo de abertura (vertical 9:16, 720×1280, ~3 s, com som).
   Ao trocar o vídeo, mude o nome do arquivo (v4, v5…) e o MEDIA_CACHE
   para os aparelhos baixarem o novo. */
const MEDIA_URL = '/splash/intro-v3.mp4';
const MEDIA_CACHE = 'splash-v3';
const HOLD_MS = 350;        // segura o último quadro antes de sumir
const WAIT_MEDIA_MS = 3000; // 1ª abertura: espera o vídeo baixar; se demorar, usa a splash estática
const STATIC_MS = 1400;
const FADE_MS = 350;

/** Vídeo guardado no aparelho depois da 1ª vez (sem baixar a cada abertura). */
async function loadMedia(): Promise<Blob | null> {
  try {
    if ('caches' in window) {
      const cache = await caches.open(MEDIA_CACHE);
      const hit = await cache.match(MEDIA_URL);
      if (hit) return await hit.blob();
      const res = await fetch(MEDIA_URL);
      if (!res.ok) return null;
      await cache.put(MEDIA_URL, res.clone());
      // Limpa versões antigas da abertura.
      for (const k of await caches.keys()) if (k.startsWith('splash-') && k !== MEDIA_CACHE) void caches.delete(k);
      return await res.blob();
    }
    const res = await fetch(MEDIA_URL);
    return res.ok ? await res.blob() : null;
  } catch {
    return null;
  }
}

function reducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Abertura do app: vídeo da marca em tela cheia (celular) ou centralizado com
 * o fundo desfocado (tela larga). Sem o vídeo, mostra a logo.
 */
export function SplashScreen() {
  const [visible, setVisible] = useState(SHOW_SPLASH);
  const [fading, setFading] = useState(false);
  const [src, setSrc] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const bgRef = useRef<HTMLVideoElement>(null);
  const done = useRef(false);

  const finish = () => {
    if (done.current) return;
    done.current = true;
    setFading(true);
    setTimeout(() => setVisible(false), FADE_MS);
  };

  // Decide entre o vídeo e a splash estática.
  useEffect(() => {
    if (!SHOW_SPLASH) return;
    let url: string | null = null;
    let decided = false;
    const fallback = () => { if (!decided) { decided = true; setTimeout(finish, STATIC_MS); } };

    if (reducedMotion()) { fallback(); return; }

    const timer = setTimeout(fallback, WAIT_MEDIA_MS);
    void loadMedia().then(blob => {
      if (decided || !blob) { if (!blob) fallback(); return; } // chegou tarde: fica guardado para a próxima
      decided = true;
      clearTimeout(timer);
      url = URL.createObjectURL(blob);
      setSrc(url);
    });
    // Segurança: nunca prende o usuário na abertura.
    const hardStop = setTimeout(finish, 8000);
    return () => { clearTimeout(timer); clearTimeout(hardStop); if (url) URL.revokeObjectURL(url); };
  }, []);

  // Toca: tenta com som; se o aparelho bloquear, toca sem som.
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !src) return;
    v.muted = false;
    v.play().catch(() => { v.muted = true; v.play().catch(finish); });
    void bgRef.current?.play().catch(() => { /* fundo é só enfeite */ });
  }, [src]);

  if (!visible) return null;

  return (
    <div
      onClick={src ? finish : undefined}
      className={`fixed inset-0 z-[9999] overflow-hidden transition-opacity ${fading ? 'opacity-0' : 'opacity-100'}`}
      style={{ background: src ? '#1d2729' : 'radial-gradient(circle at 50% 40%, #ffffff, #fff4c2 75%)', transitionDuration: `${FADE_MS}ms` }}
      aria-label="Abertura do Pá Pum"
    >
      {src ? (
        <>
          {/* Fundo: o mesmo vídeo, ampliado e desfocado (preenche telas largas) */}
          <video ref={bgRef} src={src} muted playsInline aria-hidden
            className="absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-70 hidden sm:block" />
          {/* Vídeo: cobre a tela no celular; inteiro e centralizado em tela larga */}
          <video
            ref={videoRef}
            src={src}
            playsInline
            preload="auto"
            onEnded={() => setTimeout(finish, HOLD_MS)}
            onError={finish}
            className="absolute inset-0 m-auto h-full w-full object-cover sm:w-auto sm:max-w-full sm:object-contain sm:aspect-[9/16]"
          />
        </>
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center gap-4 px-8">
          <img src={logo} alt="Pá Pum" width={520} height={394} className="w-64 sm:w-80 h-auto object-contain animate-scale-in drop-shadow-[0_10px_24px_rgba(0,0,0,0.18)]" />
          <p className="text-base font-black text-[#1a1a1a] animate-fade-in-up" style={{ animationDelay: '150ms' }}>Pediu, pá pum, chegou!</p>
        </div>
      )}
    </div>
  );
}
