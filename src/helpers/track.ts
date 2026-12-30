import { deviceKind, fireRpc, scrub } from '../lib/errorLog';

/* Funil: até onde o cliente foi e o que impediu o pedido.
   Uma linha por visita a uma loja, com um código sorteado neste aparelho.
   Não leva nome, telefone, e-mail nem endereço. */

export const STEP = { store: 1, item: 2, cart: 3, submit: 4, order: 5 } as const;
export type Who = 'visitante' | 'sem_cadastro' | 'conta';
interface Attempt { id: string; r: string; step: number; at: number }

const KEY = 'papum-visita';
const LIFE_MS = 4 * 3600_000;
let who: Who = 'visitante';
let off = false; // loja e admin não entram na conta

export function setTrackUser(user: { role: string; email?: string } | null) {
  off = !!user && user.role !== 'client';
  who = !user ? 'visitante' : user.email ? 'conta' : 'sem_cadastro';
}

function read(): Attempt | null {
  try {
    const a = JSON.parse(localStorage.getItem(KEY) || 'null');
    return a?.id && Date.now() - a.at < LIFE_MS ? a : null;
  } catch { return null; }
}
const newId = () => crypto.randomUUID?.() ?? '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c =>
  (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16));

interface Extra { reason?: string; detail?: string; items?: number; total?: number; orderId?: string }

export function track(step: number, restaurantId: string | null | undefined, x: Extra = {}) {
  if (off || !restaurantId) return;
  try {
    let a = read();
    // Outra loja, ou uma nova visita depois do pedido feito: começa outra linha.
    if (!a || a.r !== restaurantId || (a.step >= STEP.order && step < STEP.submit)) a = { id: newId(), r: restaurantId, step: 0, at: 0 };
    if (step <= a.step && !x.reason && step < STEP.cart) return; // nada novo para contar
    a = { ...a, step: Math.max(a.step, step), at: Date.now() };
    localStorage.setItem(KEY, JSON.stringify(a));
    send(a, step, x);
  } catch { /* ignore */ }
}

/** Algo atrapalhou no meio do caminho (senha errada, cartão recusado…), sem mudar o passo. */
export function trackReason(reason: string, detail?: string) {
  if (off) return;
  const a = read();
  if (a && a.step >= STEP.item) send(a, a.step, { reason, detail });
}

function send(a: Attempt, step: number, x: Extra) {
  fireRpc('track_checkout', {
    p_id: a.id, p_store: a.r, p_step: step, p_reason: x.reason ?? null, p_detail: x.detail ? scrub(x.detail).slice(0, 200) : null,
    p_items: x.items ?? null, p_total: x.total ?? null, p_order: x.orderId ?? null, p_who: who, p_device: deviceKind(),
  });
}

/** Mensagem de recusa → motivo do funil. */
export function reasonOf(message: string) {
  const m = message.toLowerCase();
  if (/fechad|horário de funcionamento/.test(m)) return 'loja_fechada';
  if (/sua cidade/.test(m)) return 'outra_cidade';
  if (/esgot|só resta|indispon/.test(m)) return 'item_indisponivel';
  if (/cupom/.test(m)) return 'cupom';
  if (/em andamento/.test(m)) return 'limite_entrega';
  if (/não está recebendo/.test(m)) return 'forma_pagamento';
  if (/conex|internet|demorou demais/.test(m)) return 'sem_internet';
  if (/sessão expirou|permissão/.test(m)) return 'sessao';
  return 'erro';
}
