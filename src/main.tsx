import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Capacitor } from '@capacitor/core'
import { App as CapApp } from '@capacitor/app'
import './index.css'
import App from './App.tsx'
import { installErrorTranslation } from './lib/errorMessages'
import { desktop } from './helpers/desktop'
import { keepDesktopUpdated } from './helpers/desktopUpdate'

// Todas as mensagens de erro (toast) em português.
installErrorTranslation()

// O app Android (Capacitor) carrega sempre a versão ao vivo do site (server.url),
// então não há motivo para o Service Worker do PWA cachear conteúdo aqui dentro —
// isso só faz o app instalado mostrar versões antigas mesmo após atualizações no
// servidor. Removemos qualquer SW/cache registrado para garantir que o WebView
// sempre busque o conteúdo mais recente da rede.
if (Capacitor.isNativePlatform() && 'serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then(regs => {
    regs.forEach(reg => reg.unregister());
  });
  if ('caches' in window) {
    caches.keys().then(keys => keys.forEach(key => caches.delete(key)));
  }
}

if (desktop()) keepDesktopUpdated();

// Botão voltar do Android: navega para a página anterior no histórico.
// Se não houver histórico (já está na raiz), não fecha o app — apenas ignora.
if (Capacitor.isNativePlatform()) {
  CapApp.addListener('backButton', ({ canGoBack }) => {
    if (canGoBack) {
      window.history.back();
    }
    // canGoBack === false → está na tela inicial, não faz nada (não fecha o app)
  });
}

// Depois de uma atualização do site, uma aba antiga pode pedir um pedaço do
// app que já não existe: recarrega uma vez para pegar a versão nova.
// Vale para cada nova atualização; só não repete se já recarregou há menos de 20 s
// (aí deixa o erro aparecer, em vez de recarregar sem parar).
window.addEventListener('vite:preloadError', (e) => {
  let last = 0;
  try { last = Number(sessionStorage.getItem('reloaded-after-update')) || 0; } catch { /* ignore */ }
  if (Date.now() - last < 20_000) return;
  e.preventDefault();
  try { sessionStorage.setItem('reloaded-after-update', String(Date.now())); } catch { /* ignore */ }
  window.location.reload();
});

// Tela vazia ao abrir (versão antiga guardada ou login que não respondeu):
// se depois de 12 s não apareceu nada, recarrega. Se continuar vazia, tenta de novo a cada minuto.
function reloadIfBlank(wait: number) {
  setTimeout(() => {
    const root = document.getElementById('root');
    const blank = !root || (root.innerText.trim() === '' && !root.querySelector('img, svg, canvas, video, input, button'));
    if (!blank) return;
    if (document.visibilityState !== 'visible') { reloadIfBlank(3000); return; } // janela escondida: espera aparecer
    let last = 0;
    try { last = Number(sessionStorage.getItem('reloaded-blank')) || 0; } catch { /* ignore */ }
    if (Date.now() - last < 60_000) { reloadIfBlank(60_000 - (Date.now() - last)); return; }
    try { sessionStorage.setItem('reloaded-blank', String(Date.now())); } catch { /* ignore */ }
    window.location.reload();
  }, wait);
}
reloadIfBlank(12_000);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
