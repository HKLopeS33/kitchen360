import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, Filter, Loader2, RefreshCw, RotateCcw, ShoppingCart } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../../lib/supabase';
import { translateError } from '../../lib/errorMessages';

/* Admin: até onde o cliente foi, por que não terminou o pedido, e os erros do site. */

interface Report {
  steps: number[]; live: number; lost_value: number;
  lost: { reason: string; n: number; value: number }[];
  looked: Record<string, number>;
  hits: { reason: string; n: number; done: number }[];
  who: { who: string; cart: number; tried: number; done: number }[];
  device: { device: string; cart: number; done: number }[];
  stores: { id: string; name: string; views: number; item: number; cart: number; tried: number; done: number }[];
  recent: { at: string; store: string; step: number; reason: string; detail: string | null; items: number | null; total: number | null; who: string; device: string | null; order_number: number | null }[];
}
interface AppError {
  id: string; kind: 'aviso' | 'erro' | 'tela' | 'servidor'; message: string; detail: string | null; place: string | null; device: string | null;
  first_at: string; last_at: string; resolved: boolean; came_back: boolean; hits: number; people: number;
}

const STEPS = ['Abriram uma loja', 'Colocaram item no carrinho', 'Foram fechar o pedido', 'Tocaram em finalizar', 'Pedido criado', 'Pedido confirmado'];
const STEP_SHORT = ['', 'Abriu a loja', 'Colocou item', 'Foi fechar o pedido', 'Tocou em finalizar', 'Criou o pedido'];

/** Motivo → texto e o que fazer. */
const REASONS: Record<string, [string, string?]> = {
  so_olhou: ['Só olhou o cardápio'],
  parou_no_cardapio: ['Colocou item e não foi fechar o pedido'],
  saiu_do_carrinho: ['Viu a tela de fechar o pedido e saiu sem tentar', 'Costuma ser preço, taxa de entrega ou dúvida.'],
  nao_terminou: ['Tentou finalizar e saiu sem uma mensagem de erro', 'Pode ser internet lenta ou app fechado.'],
  precisa_entrar: ['Precisava entrar ou criar conta', 'Some quando o pedido sem cadastro está ligado no Supabase.'],
  login_erro: ['E-mail ou senha errados'],
  cadastro_erro: ['Erro ao criar a conta'],
  conta_carregando: ['A conta não abriu', 'Internet lenta no aparelho.'],
  falta_endereco: ['Não informou a rua'], falta_numero: ['Não informou o número'],
  falta_bairro: ['Não informou o bairro', 'Se for comum, confira se falta algum bairro na lista.'],
  falta_nome: ['Não informou o nome'], falta_telefone: ['Não informou o WhatsApp'],
  troco: ['Valor do troco não aceito'],
  desconto_ja_usado: ['O desconto de primeiro pedido já tinha sido usado'],
  loja_fechada: ['Loja fechada'], outra_cidade: ['Loja de outra cidade'],
  item_indisponivel: ['Item esgotado ou indisponível', 'Peça para a loja atualizar o cardápio.'],
  cupom: ['Cupom não aceito'], limite_entrega: ['Já tinha pedido para pagar na entrega'],
  forma_pagamento: ['A loja não aceita a forma de pagamento'],
  sem_internet: ['Sem internet'], sessao: ['A sessão expirou'],
  pix_falhou: ['O Pix não foi gerado', 'Confira a conta Mercado Pago da loja.'],
  pix_nao_pago: ['Gerou o Pix e não pagou'],
  cartao_nao_pago: ['Escolheu cartão e não pagou'],
  cartao_recusado: ['Cartão recusado'], cartao_erro: ['Erro ao cobrar o cartão'],
  erro: ['Erro ao criar o pedido', 'Veja a mensagem na lista de pedidos não finalizados.'],
};
const reasonText = (r: string) => REASONS[r]?.[0] ?? r.replace(/_/g, ' ');
const WHO: Record<string, string> = { visitante: 'Sem entrar', sem_cadastro: 'Sem cadastro', conta: 'Com conta' };
const KIND: Record<AppError['kind'], [string, string]> = {
  erro: ['Falha', 'bg-[#fdecec] text-[#a3080e]'], tela: ['Tela', 'bg-[#fdecec] text-[#a3080e]'],
  servidor: ['Servidor', 'bg-[#fdecec] text-[#a3080e]'], aviso: ['Aviso', 'bg-[#f1eee7] text-[#55504a]'],
};

type Period = 1 | 7 | 30;
const PERIODS: { key: Period; label: string }[] = [{ key: 1, label: 'Hoje' }, { key: 7, label: '7 dias' }, { key: 30, label: '30 dias' }];
const range = (d: Period) => {
  const from = new Date(); from.setHours(0, 0, 0, 0); from.setDate(from.getDate() - (d - 1));
  return { p_from: from.toISOString(), p_to: new Date(Date.now() + 60_000).toISOString() };
};
const brl = (n: number) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (n: number, t: number) => (t ? Math.round(n / t * 100) : 0);
const when = (d: string) => new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const card = 'bg-white rounded-2xl shadow-sm p-4 sm:p-5';
const h2 = 'font-bold text-[#1a1a1a] flex items-center gap-2';

export function AdminFunnel() {
  const [days, setDays] = useState<Period>(7);
  const [store, setStore] = useState('');
  const [stores, setStores] = useState<{ id: string; name: string }[]>([]);
  const [rep, setRep] = useState<Report | null>(null);
  const [errors, setErrors] = useState<AppError[] | null>(null);
  const [fail, setFail] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    const r = range(days);
    const [a, b] = await Promise.all([
      supabase.rpc('admin_checkout_report', { ...r, p_store: store || null }),
      supabase.rpc('admin_app_errors', r),
    ]);
    setBusy(false);
    const e = a.error ?? b.error;
    if (e) {
      setFail(/could not find|schema cache|does not exist/i.test(e.message) ? 'Rode o arquivo supabase-pedido-sem-cadastro.sql no Supabase para ligar este painel.' : translateError(e));
      return;
    }
    setFail(''); setRep(a.data as Report); setErrors(b.data as AppError[]);
    if (!store) setStores((a.data as Report).stores.map(s => ({ id: s.id, name: s.name })).sort((x, y) => x.name.localeCompare(y.name)));
  }, [days, store]);
  useEffect(() => { void load(); }, [load]);

  const resolve = async (e: AppError) => {
    const { error } = await supabase.rpc('admin_resolve_error', { p_id: e.id, p_resolved: !e.resolved });
    if (error) { toast.error(translateError(error)); return; }
    void load();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1 bg-white rounded-xl p-1 shadow-sm">
          {PERIODS.map(p => (
            <button key={p.key} onClick={() => setDays(p.key)} aria-pressed={days === p.key}
              className={`h-9 text-sm font-semibold px-3 rounded-lg ${days === p.key ? 'bg-[#d90b12] text-white' : 'text-[#555]'}`}>{p.label}</button>
          ))}
        </div>
        <select value={store} onChange={e => setStore(e.target.value)} aria-label="Filtrar por loja"
          className="h-11 min-w-0 flex-1 sm:flex-none sm:w-64 rounded-xl bg-white shadow-sm px-3 text-sm font-semibold text-[#333]">
          <option value="">Todas as lojas</option>
          {stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <button onClick={() => void load()} disabled={busy} aria-label="Atualizar" className="h-11 w-11 rounded-xl bg-white shadow-sm flex items-center justify-center text-[#555]">
          <RefreshCw size={17} className={busy ? 'animate-spin' : ''} />
        </button>
      </div>

      {fail ? <p className={`${card} text-sm text-[#b4432d]`}>{fail}</p>
        : !rep ? <div className="flex justify-center py-10"><Loader2 className="animate-spin text-[#d90b12]" /></div>
        : rep.steps[0] === 0 ? <p className={`${card} text-sm text-[#555]`}>Ainda não há visitas registradas neste período. O registro começou quando o SQL foi rodado.</p>
        : <Funnel rep={rep} store={!!store} />}
      {!fail && errors && <Errors list={errors} onResolve={resolve} />}
    </div>
  );
}

function Funnel({ rep, store }: { rep: Report; store: boolean }) {
  const s = rep.steps;
  // Maior perda entre quem já tinha ido fechar o pedido.
  const drops = [3, 4, 5].map(i => ({ i, lost: s[i - 1] - s[i] })).sort((a, b) => b.lost - a.lost);
  const lostTotal = rep.lost.reduce((t, x) => t + x.n, 0);
  const max = Math.max(1, ...rep.lost.map(x => x.n));
  return (
    <>
      <div className="grid lg:grid-cols-2 gap-4 items-start">
        <section className={card}>
          <h2 className={h2}><Filter size={18} className="text-[#e8590c]" /> Até onde o cliente foi</h2>
          <ol className="mt-4 space-y-3">
            {STEPS.map((label, i) => (
              <li key={label}>
                <div className="flex justify-between gap-3 text-sm">
                  <span className="text-[#333]">{label}</span>
                  <span className="tabular-nums whitespace-nowrap"><b className="text-[#1a1a1a]">{s[i]}</b>
                    {i > 0 && <span className="text-[#666]"> · {pct(s[i], s[i - 1])}% do passo anterior</span>}</span>
                </div>
                <div className="mt-1 h-2.5 rounded-full bg-[#f1eee7]"><div className={`h-full rounded-full ${i === 5 ? 'bg-[#1b7a3a]' : 'bg-[#e8590c]'}`} style={{ width: `${pct(s[i], s[0])}%` }} /></div>
              </li>
            ))}
          </ol>
          <p className="mt-4 text-sm text-[#333]">
            De cada 100 pessoas que foram fechar o pedido, <b>{pct(s[5], s[2])}</b> terminaram o pedido.
            {drops[0].lost > 0 && <> A maior perda é entre “{STEPS[drops[0].i - 1].toLowerCase()}” e “{STEPS[drops[0].i].toLowerCase()}”: <b>{drops[0].lost}</b>.</>}
          </p>
          {rep.live > 0 && <p className="mt-1 text-sm text-[#666]">{rep.live} {rep.live === 1 ? 'pessoa está comprando' : 'pessoas estão comprando'} agora e ainda não {rep.live === 1 ? 'conta' : 'contam'} como perda.</p>}
        </section>

        <section className={card}>
          <h2 className={h2}><ShoppingCart size={18} className="text-[#e8590c]" /> Por que não terminaram</h2>
          <p className="mt-1 text-sm text-[#666]">{lostTotal} {lostTotal === 1 ? 'pessoa colocou' : 'pessoas colocaram'} item e não {lostTotal === 1 ? 'terminou' : 'terminaram'} · {brl(rep.lost_value)} em carrinhos parados</p>
          {!rep.lost.length ? <p className="mt-4 text-sm text-[#666]">Ninguém desistiu no período.</p> : (
            <ul className="mt-4 space-y-3">
              {rep.lost.map(x => (
                <li key={x.reason}>
                  <div className="flex justify-between gap-3 text-sm"><span className="text-[#333]">{reasonText(x.reason)}</span><b className="tabular-nums text-[#1a1a1a]">{x.n}</b></div>
                  <div className="mt-1 h-2 rounded-full bg-[#f1eee7]"><div className="h-full rounded-full bg-[#d90b12]" style={{ width: `${x.n / max * 100}%` }} /></div>
                  {REASONS[x.reason]?.[1] && <p className="mt-1 text-xs text-[#666]">{REASONS[x.reason][1]}</p>}
                </li>
              ))}
            </ul>
          )}
          {!!rep.looked.loja_fechada && <p className="mt-4 text-sm text-[#333]"><b>{rep.looked.loja_fechada}</b> {rep.looked.loja_fechada === 1 ? 'pessoa abriu uma loja fechada e saiu' : 'pessoas abriram uma loja fechada e saíram'}.</p>}
        </section>
      </div>

      <div className="grid lg:grid-cols-2 gap-4 items-start">
        <section className={card}>
          <h2 className={h2}>O que atrapalhou</h2>
          <p className="mt-1 text-sm text-[#666]">Conta também quem viu a mensagem, corrigiu e conseguiu pedir.</p>
          {!rep.hits.length ? <p className="mt-3 text-sm text-[#666]">Nada registrado.</p> : (
            <table className="mt-3 w-full text-sm">
              <thead><tr className="text-xs text-[#666] text-left"><th className="font-semibold py-1">Motivo</th><th className="font-semibold py-1 px-2 text-right">Pessoas</th><th className="font-semibold py-1 text-right">Pediram mesmo assim</th></tr></thead>
              <tbody className="divide-y divide-[#f1eee7]">
                {rep.hits.map(h => <tr key={h.reason}><td className="py-2 text-[#333]">{reasonText(h.reason)}</td><td className="py-2 px-2 text-right tabular-nums font-bold">{h.n}</td><td className="py-2 text-right tabular-nums">{h.done} ({pct(h.done, h.n)}%)</td></tr>)}
              </tbody>
            </table>
          )}
        </section>
        <section className={card}>
          <h2 className={h2}>Quem termina o pedido</h2>
          <table className="mt-3 w-full text-sm">
            <thead><tr className="text-xs text-[#666] text-left"><th className="font-semibold py-1">Cliente ou aparelho</th><th className="font-semibold py-1 px-2 text-right">Foram fechar</th><th className="font-semibold py-1 text-right">Pediram</th></tr></thead>
            <tbody className="divide-y divide-[#f1eee7]">
              {[...rep.who.map(w => ({ k: WHO[w.who] ?? w.who, cart: w.cart, done: w.done })), ...rep.device.map(d => ({ k: d.device, cart: d.cart, done: d.done }))].filter(r => r.cart > 0).map(r => (
                <tr key={r.k}><td className="py-2 text-[#333]">{r.k}</td><td className="py-2 px-2 text-right tabular-nums">{r.cart}</td><td className="py-2 text-right tabular-nums"><b>{r.done}</b> ({pct(r.done, r.cart)}%)</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      {!store && rep.stores.length > 0 && (
        <section className={card}>
          <h2 className={h2}>Por loja</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-xs text-[#666] text-left"><th className="font-semibold py-1 pr-2">Loja</th>{['Visitas', 'Com item', 'Fechar pedido', 'Finalizar', 'Pedidos'].map(t => <th key={t} className="font-semibold py-1 px-2 text-right">{t}</th>)}</tr></thead>
              <tbody className="divide-y divide-[#f1eee7]">
                {rep.stores.map(r => (
                  <tr key={r.id}><td className="py-2 pr-2 min-w-[140px] font-semibold text-[#1a1a1a]">{r.name}</td>
                    {[r.views, r.item, r.cart, r.tried].map((n, i) => <td key={i} className="py-2 px-2 text-right tabular-nums">{n}</td>)}
                    <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap"><b>{r.done}</b> ({pct(r.done, r.cart)}%)</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-[#666]">A porcentagem compara os pedidos com quem foi fechar o pedido.</p>
        </section>
      )}

      {rep.recent.length > 0 && (
        <section className={card}>
          <h2 className={h2}>Últimos pedidos não finalizados</h2>
          <ul className="mt-2 divide-y divide-[#f1eee7]">
            {rep.recent.map((r, i) => (
              <li key={i} className="py-3 text-sm sm:flex sm:justify-between sm:gap-4">
                <div className="min-w-0">
                  <p className="font-semibold text-[#1a1a1a]">{reasonText(r.reason)}</p>
                  {r.detail && <p className="text-[#a3080e] break-words">“{r.detail}”</p>}
                  <p className="text-[#666]">{r.store} · {STEP_SHORT[r.step]}{r.order_number ? ` (pedido #${r.order_number})` : ''}</p>
                </div>
                <p className="shrink-0 sm:text-right text-[#666] tabular-nums">{r.total != null && <b className="text-[#1a1a1a]">{brl(r.total)}</b>}<span className="sm:block"> {when(r.at)}</span><span className="sm:block"> {[WHO[r.who], r.device].filter(Boolean).join(' · ')}</span></p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Errors({ list, onResolve }: { list: AppError[]; onResolve: (e: AppError) => void }) {
  const [view, setView] = useState<'falhas' | 'avisos' | 'resolvidos'>('falhas');
  const groups = {
    falhas: list.filter(e => e.kind !== 'aviso' && !e.resolved),
    avisos: list.filter(e => e.kind === 'aviso' && !e.resolved),
    resolvidos: list.filter(e => e.resolved),
  };
  const shown = groups[view];
  return (
    <section className={card}>
      <h2 className={h2}><AlertTriangle size={18} className="text-[#e8590c]" /> Erros do site</h2>
      <p className="mt-1 text-sm text-[#666]">De todas as lojas e telas. Falha é problema técnico. Aviso é uma mensagem do próprio app, como “Informe o bairro”.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {(['falhas', 'avisos', 'resolvidos'] as const).map(k => (
          <button key={k} onClick={() => setView(k)} aria-pressed={view === k}
            className={`h-9 px-3 rounded-full text-sm font-semibold capitalize ${view === k ? 'bg-[#1a1a1a] text-white' : 'bg-[#f1eee7] text-[#444]'}`}>{k} ({groups[k].length})</button>
        ))}
      </div>
      {!shown.length ? <p className="mt-4 text-sm text-[#666]">{view === 'falhas' ? 'Nenhuma falha no período.' : 'Nada aqui no período.'}</p> : (
        <ul className="mt-2 divide-y divide-[#f1eee7]">
          {shown.map(e => (
            <li key={e.id} className="py-3 flex gap-3 items-start">
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold text-[#1a1a1a] break-words">
                  <span className={`mr-2 inline-block rounded-md px-1.5 py-0.5 text-xs font-bold ${KIND[e.kind][1]}`}>{KIND[e.kind][0]}</span>{e.message}
                  {e.came_back && <span className="ml-2 text-xs font-bold text-[#a3080e]">Voltou a acontecer</span>}
                </p>
                <p className="mt-0.5 text-[#666]"><b className="text-[#333]">{e.people} {e.people === 1 ? 'pessoa' : 'pessoas'}</b> · {e.hits} {e.hits === 1 ? 'vez' : 'vezes'} · {e.place ?? 'sem tela'} · {e.device} · última em {when(e.last_at)}</p>
                {e.detail && <details className="mt-1"><summary className="cursor-pointer text-[#666]">Detalhe técnico</summary><pre className="mt-1 whitespace-pre-wrap break-words rounded-lg bg-[#f7f5f0] p-3 text-xs text-[#444]">{e.detail}</pre></details>}
              </div>
              <button onClick={() => onResolve(e)} className="shrink-0 h-9 px-3 rounded-lg bg-[#f1eee7] text-sm font-semibold text-[#333] flex items-center gap-1.5">
                {e.resolved ? <><RotateCcw size={14} /> Reabrir</> : <><Check size={14} /> Resolvido</>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
