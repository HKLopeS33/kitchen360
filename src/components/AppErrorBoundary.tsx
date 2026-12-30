import { Component, type ReactNode } from 'react';
import { logError } from '../lib/errorLog';

/** Se uma tela quebrar (ex.: versão antiga do app depois de uma atualização), mostra um aviso em vez da tela branca. */
export class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err: any) { console.error(err); logError('tela', err?.message ?? err, err?.stack); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="min-h-screen bg-[#f7f5f0] flex flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-lg font-black text-[#1a1a1a]">O PaPum foi atualizado</p>
        <p className="text-sm text-[#5e5e5e] max-w-xs">Toque em atualizar para carregar a versão nova.</p>
        <button onClick={() => window.location.reload()}
          className="h-11 px-6 rounded-2xl bg-[#d90b12] text-white font-bold hover:bg-[#b8070d]">Atualizar</button>
      </div>
    );
  }
}
