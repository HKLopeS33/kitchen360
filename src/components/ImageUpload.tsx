import { useRef, useState } from 'react';
import { ImagePlus, X, Loader2, ClipboardPaste } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { translateError } from '../lib/errorMessages';

/** Reduz a foto no próprio aparelho (máx. 1200px, WebP): carrega muito mais rápido no app. */
export async function compressImage(file: File, maxSide = 1200, quality = 0.82, type = 'image/webp'): Promise<Blob> {
  const jpeg = type === 'image/jpeg';
  if (file.type === 'image/gif' || file.type === 'image/svg+xml') return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const g = canvas.getContext('2d')!;
    if (jpeg) { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); } // JPG não tem transparência
    g.drawImage(bitmap, 0, 0, w, h);
    bitmap.close?.();
    const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, type, quality));
    if (jpeg) return blob ?? file;
    // Usa a versão menor só se realmente ficou menor (e o navegador gerou WebP).
    return blob && blob.type === 'image/webp' && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}

interface ImageUploadProps {
  currentUrl: string | null;
  onUpload: (url: string) => void;
  onRemove: () => void;
  folder?: string;         // pasta dentro do bucket (ex: "restaurantes", "cardapio")
  aspectRatio?: string;    // mantido por compatibilidade (não usado no novo layout compacto)
  label?: string | null;   // título acima da caixa (null = sem título)
  jpeg?: boolean;          // guarda em JPG e maior: o WhatsApp não aceita WebP
}

const canReadClipboard = typeof navigator !== 'undefined' && !!navigator.clipboard && 'read' in navigator.clipboard;

/** Primeira imagem de uma colagem ou de um arraste (arquivo ou imagem copiada). */
function imageFrom(data: DataTransfer | null): File | null {
  if (!data) return null;
  for (const it of Array.from(data.items ?? [])) {
    if (it.kind === 'file' && it.type.startsWith('image/')) return it.getAsFile();
  }
  return Array.from(data.files ?? []).find(f => f.type.startsWith('image/')) ?? null;
}

export function ImageUpload({ currentUrl, onUpload, onRemove, folder = 'geral', label = 'Foto', jpeg }: ImageUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);

  async function upload(file: File) {
    if (uploading) return;
    if (!file.type.startsWith('image/')) { setError('Isso não é uma imagem. Use JPG, PNG ou WEBP.'); return; }
    if (file.size > 15 * 1024 * 1024) { setError('A imagem deve ter no máximo 15 MB.'); return; }

    setError('');
    setUploading(true);
    try {
      const body = jpeg ? await compressImage(file, 1600, 0.88, 'image/jpeg') : await compressImage(file);
      if (jpeg && !['image/jpeg', 'image/png'].includes(body.type)) { setError('Não consegui abrir essa foto. Envie em JPG ou PNG.'); return; }
      const ext = body.type === 'image/webp' ? 'webp' : body.type === 'image/jpeg' ? 'jpg' : (file.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
      const fileName = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;

      const { error: uploadError } = await supabase.storage
        .from('imagens')
        .upload(fileName, body, { upsert: false, contentType: body.type || file.type, cacheControl: '31536000' });
      if (uploadError) throw uploadError;

      const { data } = supabase.storage.from('imagens').getPublicUrl(fileName);
      onUpload(data.publicUrl);
    } catch (err: any) {
      setError(translateError(err, 'Erro ao enviar a imagem. Tente de novo.'));
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  function onPaste(e: React.ClipboardEvent) {
    const file = imageFrom(e.clipboardData);
    if (file) { e.preventDefault(); upload(file); }
    else if (e.clipboardData.getData('text')) setError('Copie a própria imagem (botão direito na foto > Copiar imagem), não o link.');
  }

  /** Botão "Colar imagem": lê a área de transferência (pede permissão no navegador). */
  async function pasteFromClipboard() {
    try {
      const items = await navigator.clipboard.read();
      for (const it of items) {
        const type = it.types.find(t => t.startsWith('image/'));
        if (type) {
          const blob = await it.getType(type);
          upload(new File([blob], `colada.${type.split('/')[1]}`, { type }));
          return;
        }
      }
      setError('Não há imagem copiada. Copie a foto e tente de novo.');
    } catch {
      setError('Não consegui ler a imagem copiada. Clique na caixa e use Ctrl+V, ou escolha o arquivo.');
    }
  }

  return (
    <div>
      {label && <label className="block text-sm font-semibold text-[#333] mb-1.5">{label}</label>}

      <div
        role="button"
        tabIndex={0}
        aria-label="Foto: cole uma imagem copiada, arraste uma imagem ou toque para escolher um arquivo"
        onClick={() => !uploading && inputRef.current?.click()}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click(); } }}
        onPaste={onPaste}
        onDragOver={e => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={e => { e.preventDefault(); setOver(false); const f = imageFrom(e.dataTransfer); if (f) upload(f); else setError('Arraste uma imagem (JPG, PNG ou WEBP).'); }}
        className={`flex items-center gap-3 p-2.5 rounded-xl border-2 border-dashed cursor-pointer outline-none transition-colors focus-visible:border-[#e8590c] focus:bg-[#fffcf2] ${
          over ? 'border-[#e8590c] bg-[#fff4e0]' : 'border-gray-300 hover:border-[#e8590c] hover:bg-[#fffcf2]'
        }`}
      >
        <div className="relative w-20 h-20 shrink-0 rounded-lg overflow-hidden bg-gray-100 flex items-center justify-center text-[#e8590c]">
          {uploading
            ? <Loader2 size={22} className="animate-spin" />
            : currentUrl
              ? <img src={currentUrl} alt="Foto atual" className="w-full h-full object-cover" />
              : <ImagePlus size={24} />}
          {currentUrl && !uploading && (
            <button
              type="button"
              aria-label="Remover foto"
              onClick={e => { e.stopPropagation(); onRemove(); }}
              className="absolute top-1 right-1 bg-black/55 hover:bg-black/75 text-white rounded-full p-1"
            >
              <X size={13} />
            </button>
          )}
        </div>
        <div className="min-w-0 text-sm">
          <p className="font-semibold text-[#1a1a1a]">
            {uploading ? 'Enviando…' : over ? 'Solte a imagem aqui' : currentUrl ? 'Trocar foto' : 'Adicionar foto'}
          </p>
          <p className="text-xs text-[#777] leading-snug">
            Copie uma imagem e cole aqui (clique na caixa e Ctrl+V), arraste, ou toque para escolher o arquivo.
          </p>
        </div>
      </div>

      {canReadClipboard && (
        <button
          type="button"
          onClick={pasteFromClipboard}
          disabled={uploading}
          className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-[#e8590c] hover:text-[#d90b12] border border-gray-200 hover:border-[#e8590c] rounded-xl px-3 py-2 disabled:opacity-50"
        >
          <ClipboardPaste size={15} /> Colar imagem copiada
        </button>
      )}

      {error && <p role="alert" className="text-xs text-red-600 mt-1">{error}</p>}

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={e => { const f = e.target.files?.[0]; if (f) upload(f); }}
        className="hidden"
      />
    </div>
  );
}
