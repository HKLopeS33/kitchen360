import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';

/** Admin: mostra ou esconde os botões de WhatsApp e Instagram nas páginas das lojas (padrão: escondidos). */
export function AdminSocialToggle() {
  const [on, setOn] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    supabase.from('app_settings').select('value').eq('key', 'show_social_buttons').maybeSingle()
      .then(({ data }) => setOn(data?.value === 'true'));
  }, []);

  async function toggle() {
    if (on == null) return;
    const next = !on;
    setSaving(true);
    const { error } = await supabase.from('app_settings')
      .upsert({ key: 'show_social_buttons', value: String(next), updated_at: new Date().toISOString() });
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    setOn(next);
    toast.success(next ? 'Botões de WhatsApp e Instagram à mostra nas lojas.' : 'Botões de WhatsApp e Instagram escondidos.');
  }

  return (
    <div className="bg-white rounded-2xl shadow-sm p-4 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm font-bold text-[#1a1a1a] flex items-center gap-1.5"><MessageCircle size={15} className="text-[#1b7a3a]" /> Botões de WhatsApp e Instagram</p>
        <p className="text-xs text-[#6b6b6b] mt-0.5">
          {on == null ? '…' : on ? 'À mostra na página de cada loja.' : 'Escondidos: os clientes não veem os botões.'}
        </p>
      </div>
      <button type="button" role="switch" aria-checked={!!on} aria-label="Mostrar botões de WhatsApp e Instagram"
        onClick={toggle} disabled={saving || on == null}
        className={`relative w-12 h-7 rounded-full shrink-0 transition-colors disabled:opacity-50 ${on ? 'bg-[#1b7a3a]' : 'bg-gray-300'}`}>
        <span className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
      </button>
    </div>
  );
}

/** Lê a chave pública (só leitura). Enquanto carrega ou sem a chave, fica escondido. */
export function useShowSocialButtons() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    supabase.from('app_settings').select('value').eq('key', 'show_social_buttons').maybeSingle()
      .then(({ data }) => setOn(data?.value === 'true'));
  }, []);
  return on;
}
