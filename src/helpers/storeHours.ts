import { useEffect, useState } from 'react';

type Hours = { is_open_today?: boolean | null; open_time?: string | null; close_time?: string | null };

/** "18:30" / "18:30:00" → minutos do dia. */
function toMin(t?: string | null): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(t ?? '');
  if (!m) return null;
  return (Number(m[1]) % 24) * 60 + Number(m[2]);
}

/**
 * Está dentro do horário? Aceita horário que passa da meia-noite
 * (18:00–00:00, 18:00–02:00). Abertura igual ao fechamento = 24 horas.
 */
export function withinHours(open?: string | null, close?: string | null, now = new Date()): boolean {
  const o = toMin(open), c0 = toMin(close);
  if (o == null || c0 == null) return true; // sem horário cadastrado: vale só a chave Aberto/Fechado
  if (o === c0) return true;
  const c = c0 === 0 ? 1440 : c0;        // 00:00 no fechamento = fim do dia
  const m = now.getHours() * 60 + now.getMinutes();
  return c > o ? m >= o && m < c : m >= o || m < c;
}

/** Aberto agora = loja ligada como "Aberto" E dentro do horário de funcionamento. */
export function isOpenNow(r: Hours, now = new Date()): boolean {
  return !!r.is_open_today && withinHours(r.open_time, r.close_time, now);
}

const hhmm = (t?: string | null) => (t ?? '').slice(0, 5);

/** Texto curto do estado: "Aberto", "Abre às 18:00", "Fechado". */
export function openLabel(r: Hours, now = new Date()): { open: boolean; label: string; detail: string } {
  if (isOpenNow(r, now)) return { open: true, label: 'Aberto', detail: `Fecha às ${hhmm(r.close_time)}` };
  if (!r.is_open_today) return { open: false, label: 'Fechado', detail: 'Fechado hoje' };
  // Ligada, mas fora do horário: ainda vai abrir hoje?
  const o = toMin(r.open_time);
  const m = now.getHours() * 60 + now.getMinutes();
  if (o != null && m < o) return { open: false, label: `Abre às ${hhmm(r.open_time)}`, detail: `Abre hoje às ${hhmm(r.open_time)}` };
  return { open: false, label: 'Fechado', detail: `Abre às ${hhmm(r.open_time)}` };
}

/** Relógio que atualiza a cada minuto (para a tela trocar Aberto/Fechado sozinha). */
export function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}
