/* Janela da Meta ("Cadastro Incorporado"): a loja entra com o Facebook e
   autoriza o número do WhatsApp. Devolve o código que a função troca pela chave. */

export interface SignupResult { code: string; wabaId: string; phoneNumberId?: string; usesApp: boolean }
export class SignupCancelled extends Error {}

type Fb = {
  init: (o: Record<string, unknown>) => void;
  login: (cb: (r: { authResponse?: { code?: string } | null }) => void, o: Record<string, unknown>) => void;
};
declare global { interface Window { FB?: Fb; fbAsyncInit?: () => void } }

let ready: Promise<Fb> | null = null;
export function loadMeta(appId: string, version: string): Promise<Fb> {
  ready ??= new Promise<Fb>((resolve, reject) => {
    const fail = () => { ready = null; reject(new Error('Não foi possível abrir a Meta. Desative o bloqueador de anúncios e tente de novo.')); };
    const timer = setTimeout(fail, 15_000);
    window.fbAsyncInit = () => {
      clearTimeout(timer);
      window.FB!.init({ appId, autoLogAppEvents: false, xfbml: false, version });
      resolve(window.FB!);
    };
    const s = document.createElement('script');
    s.src = 'https://connect.facebook.net/pt_BR/sdk.js';
    s.async = true; s.crossOrigin = 'anonymous';
    s.onerror = () => { clearTimeout(timer); fail(); };
    document.body.appendChild(s);
  });
  return ready;
}

/** Precisa ser chamada direto no toque do botão, senão o navegador bloqueia a janela. */
export function openSignup(fb: Fb, configId: string): Promise<SignupResult> {
  return new Promise((resolve, reject) => {
    let code = '';
    let info: { wabaId: string; phoneNumberId?: string; usesApp: boolean } | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = (fn: () => void) => { window.removeEventListener('message', onMessage); clearTimeout(timer); fn(); };
    // Os dados do número e o código chegam separados, em qualquer ordem.
    const check = () => { if (code && info) { const i = info; end(() => resolve({ code, ...i })); } };

    function onMessage(e: MessageEvent) {
      let host = '';
      try { const u = new URL(e.origin); if (u.protocol === 'https:') host = u.hostname; } catch { return; }
      if (host !== 'facebook.com' && !host.endsWith('.facebook.com')) return;
      let d: { type?: string; event?: string; data?: Record<string, string> };
      try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
      if (d?.type !== 'WA_EMBEDDED_SIGNUP') return;
      if (d.event === 'ERROR') { end(() => reject(new Error(`A Meta informou um erro: ${d.data?.error_message ?? 'tente de novo'}`))); return; }
      if (d.event?.startsWith('FINISH') && d.data?.waba_id) {
        info = { wabaId: String(d.data.waba_id), phoneNumberId: d.data.phone_number_id ? String(d.data.phone_number_id) : undefined, usesApp: d.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING' };
        check();
      }
    }
    window.addEventListener('message', onMessage);

    fb.login((r) => {
      code = r.authResponse?.code ?? '';
      if (!code) { end(() => reject(new SignupCancelled('Conexão cancelada.'))); return; }
      timer = setTimeout(() => end(() => reject(new Error('A Meta não informou qual número foi escolhido. Tente de novo e vá até o fim da janela.'))), 8000);
      check();
    }, {
      config_id: configId, response_type: 'code', override_default_response_type: true,
      // Permite continuar usando o WhatsApp Business no celular com o mesmo número.
      extras: { setup: {}, featureType: 'whatsapp_business_app_onboarding', sessionInfoVersion: '3' },
    });
  });
}
