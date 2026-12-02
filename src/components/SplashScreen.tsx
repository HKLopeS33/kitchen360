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

/* Animação de abertura (WebP animado, vertical 9:16, toca uma vez).
   Ao trocar a arte, mude o nome do arquivo (v3, v4…) e o MEDIA_CACHE
   para os aparelhos baixarem a nova. */
const MEDIA_URL = '/splash/intro-v2.webp';
const MEDIA_CACHE = 'splash-v2';
const ANIM_MS = 3000;   // duração da animação
const HOLD_MS = 500;    // segura o último quadro antes de sumir
const WAIT_MEDIA_MS = 3000; // 1ª abertura: espera a arte baixar; se demorar, usa a splash estática
const STATIC_MS = 1400;
const FADE_MS = 350;

/** Arte guardada no aparelho depois da 1ª vez (sem baixar a cada abertura). */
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
 * Abertura do app: animação da marca em tela cheia (celular) ou centralizada
 * com o fundo desfocado (tela larga). Sem a animação, mostra a logo.
 */
export function SplashScreen() {
  const [visible, setVisible] = useState(SHOW_SPLASH);
  const [fading, setFading] = useState(false);
  const [src, setSrc] = useState<string | null>(null);
  const done = useRef(false);

  const finish = () => {
    if (done.current) return;
    done.current = true;
    setFading(true);
    setTimeout(() => setVisible(false), FADE_MS);
  };

  // Decide entre a animação e a splash estática.
  useEffect(() => {
    if (!SHOW_SPLASH) return;
    let url: string | null = null;
    let decided = false;
    const fallback = () => { if (!decided) { decided = true; setTimeout(finish, STATIC_MS); } };

    if (reducedMotion()) { fallback(); return; }

    const timer = setTimeout(fallback, WAIT_MEDIA_MS);
    void loadMedia().then(blob => {
      if (decided || !blob) { if (!blob) fallback(); return; } // chegou tarde: fica guardada para a próxima
      decided = true;
      clearTimeout(timer);
      url = URL.createObjectURL(blob);
      setSrc(url);
    });
    // Segurança: nunca prende o usuário na abertura.
    const hardStop = setTimeout(finish, 7000);
    return () => { clearTimeout(timer); clearTimeout(hardStop); if (url) URL.revokeObjectURL(url); };
  }, []);

  // Quando a animação aparece, conta o tempo dela e fecha.
  const onLoaded = () => { setTimeout(finish, ANIM_MS + HOLD_MS); };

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
          {/* Fundo: a mesma animação, ampliada e desfocada (preenche telas largas) */}
          <img src={src} alt="" aria-hidden className="absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-70" />
          {/* Arte: cobre a tela no celular; inteira e centralizada em tela larga */}
          <img
            src={src}
            alt="Pá Pum"
            onLoad={onLoaded}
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
