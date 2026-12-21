import { useEffect, useState, type ReactNode } from 'react';
import { Wallet, Bot, Receipt, Gift, CalendarClock, Moon, MessageCircle, Loader2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { AdminOrderSources } from './AdminOrderSources';

const brl = (n: number) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const monthLabel = (d: string) => { const [y, m] = d.split('-'); return `${MONTHS[Number(m) - 1]}/${y.slice(2)}`; };
const waLink = (p?: string | null) => { const d = (p || '').replace(/\D/g, ''); return d ? `https://wa.me/${d.length <= 11 ? '55' + d : d}` : null; };

interface Rev { month: string; mensalidades: number; qtd_mensalidades: number; chatbot: number; taxas: number; creditos: number; total: number; }
interface Due { id: string; name: string; city: string; phone: string | null; whatsapp: string | null; status: string; due_at: string; days_left: number; chatbot: boolean; }
interface Idle { id: string; name: string; city: string; phone: string | null; whatsapp: string | null; last_order_at: string | null; days_idle: number; orders_30d: number; }

function Card({ title, icon, children, right }: { title: string; icon: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="bg-white rounded-2xl shadow-sm p-4">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="font-bold text-[#1a1a1a] flex items-center gap-2">{icon} {title}</h2>{right}
      </div>
      {children}
    </section>
  );
}

function Chat({ phone, whatsapp }: { phone: string | null; whatsapp: string | null }) {
  const href = waLink(whatsapp || phone);
  return href ? <a href={href} target="_blank" rel="noreferrer" className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-green-700 border border-green-200 rounded-full px-2.5 py-1"><MessageCircle size={13} /> Chamar</a> : null;
}

export function AdminRevenue() {
  const [rev, setRev] = useState<Rev[] | null>(null);
  const [due, setDue] = useState<Due[]>([]);
  const [idle, setIdle] = useState<Idle[]>([]);
  const [err, setErr] = useState('');

  useEffect(() => {
    Promise.all([
      supabase.rpc('admin_revenue', { p_months: 6 }),
      supabase.rpc('admin_due_stores'),
      supabase.rpc('admin_inactive_stores', { p_days: 7 }),
    ]).then(([a, b, c]) => {
      if (a.error) { setErr('Rode o arquivo supabase-receita-inativas.sql no Supabase.'); setRev([]); return; }
      setRev((a.data ?? []) as Rev[]); setDue((b.data ?? []) as Due[]); setIdle((c.data ?? []) as Idle[]);
    });
  }, []);

  if (!rev) return <div className="flex justify-center py-10"><Loader2 className="animate-spin text-[#d90b12]" /></div>;
  if (err) return <div className="bg-white rounded-2xl p-6 text-center text-sm text-[#b4432d]">{err}</div>;

  const cur = rev[0] ?? { mensalidades: 0, qtd_mensalidades: 0, chatbot: 0, taxas: 0, creditos: 0, total: 0, month: '' };
  const max = Math.max(1, ...rev.map(r => Number(r.total)));

  return (
    <div className="space-y-4">
      <Card title={`Receita de ${cur.month ? monthLabel(cur.month) : 'este mês'}`} icon={<Wallet size={18} className="text-[#e8590c]" />}>
        <p className="text-3xl font-black text-[#1a1a1a] tabular-nums">{brl(cur.total)}</p>
        <div className="grid grid-cols-2 gap-2 mt-3 text-sm">
          <Line icon={<Receipt size={14} />} label={`Mensalidades (${cur.qtd_mensalidades})`} value={cur.mensalidades} />
          <Line icon={<Bot size={14} />} label="Chatbot" value={cur.chatbot} />
          <Line icon={<Receipt size={14} />} label="Taxas e comissão do dinheiro" value={cur.taxas} />
          <Line icon={<Gift size={14} />} label="Créditos dados" value={cur.creditos} />
        </div>
        <div className="mt-4 space-y-1.5">
          {rev.map(r => (
            <div key={r.month} className="flex items-center gap-2 text-xs">
              <span className="w-12 text-[#888]">{monthLabel(r.month)}</span>
              <span className="flex-1 h-3 bg-[#f5f3ef] rounded-full overflow-hidden">
                <span className="block h-full bg-[#d90b12] rounded-full" style={{ width: `${Math.max(0, Number(r.total)) / max * 100}%` }} />
              </span>
              <span className="w-24 text-right font-semibold tabular-nums">{brl(r.total)}</span>
            </div>
          ))}
        </div>
        <p className="text-[11px] text-[#999] mt-3">Créditos = cupons e 1ª compra devolvidos às lojas (descontam da receita). Mensalidades anteriores ao painel têm data estimada.</p>
      </Card>

      <AdminOrderSources />

      <Card title="Vencendo ou vencidas" icon={<CalendarClock size={18} className="text-[#e8590c]" />}
        right={<span className="text-xs text-[#888]">{due.length} loja{due.length !== 1 ? 's' : ''}</span>}>
        {!due.length ? <p className="text-sm text-[#888]">Nenhuma loja vence nos próximos 7 dias. 👍</p> : (
          <div className="divide-y divide-gray-50">
            {due.map(d => (
              <div key={d.id} className="flex items-center gap-3 py-2.5">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-[#1a1a1a] truncate">{d.name} {d.chatbot && <Bot size={13} className="inline text-[#e8590c]" />}</p>
                  <p className="text-xs text-[#888]">{d.status === 'trial' ? 'Teste grátis' : 'Mensalidade'} · {new Date(d.due_at).toLocaleDateString('pt-BR')}</p>
                </div>
                <span className={`text-[11px] font-bold rounded-full px-2 py-0.5 whitespace-nowrap ${d.days_left < 0 ? 'bg-red-50 text-red-600' : d.days_left <= 1 ? 'bg-[#fff7dc] text-[#8a6d00]' : 'bg-gray-100 text-[#666]'}`}>
                  {d.days_left < 0 ? `vencida há ${-d.days_left}d` : d.days_left === 0 ? 'vence hoje' : `em ${d.days_left}d`}
                </span>
                <Chat phone={d.phone} whatsapp={d.whatsapp} />
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="Lojas paradas (7+ dias sem pedido)" icon={<Moon size={18} className="text-[#e8590c]" />}
        right={<span className="text-xs text-[#888]">{idle.length} loja{idle.length !== 1 ? 's' : ''}</span>}>
        {!idle.length ? <p className="text-sm text-[#888]">Todas as lojas tiveram pedido na última semana. 🎉</p> : (
          <div className="divide-y divide-gray-50">
            {idle.map(s => (
              <div key={s.id} className="flex items-center gap-3 py-2.5">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-[#1a1a1a] truncate">{s.name}</p>
                  <p className="text-xs text-[#888]">
                    {s.last_order_at ? `Último pedido há ${s.days_idle} dias` : `Nunca recebeu pedido (${s.days_idle} dias no app)`} · {s.city}
                  </p>
                </div>
                <Chat phone={s.phone} whatsapp={s.whatsapp} />
              </div>
            ))}
          </div>
        )}
        <p className="text-[11px] text-[#999] mt-2">Você recebe um aviso todo dia às 10h quando uma loja completa 7 dias parada.</p>
      </Card>
    </div>
  );
}

function Line({ icon, label, value }: { icon: ReactNode; label: string; value: number }) {
  return (
    <div className="bg-[#f7f5f0] rounded-xl px-3 py-2">
      <p className="text-[11px] text-[#777] flex items-center gap-1">{icon}{label}</p>
      <p className={`font-bold tabular-nums ${value < 0 ? 'text-[#b4432d]' : 'text-[#1a1a1a]'}`}>{brl(value)}</p>
    </div>
  );
}
