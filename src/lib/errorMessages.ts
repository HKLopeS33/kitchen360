import { toast } from 'sonner';
import { logError } from './errorLog';

/*
  Mensagens de erro em português.
  O Supabase, o navegador e o Mercado Pago devolvem erros em inglês; aqui elas
  viram textos que o usuário entende. Mensagens que já estão em português
  passam sem mudança.
*/
const RULES: [RegExp, string | ((m: RegExpMatchArray) => string)][] = [
  // ── Login e cadastro ──
  [/invalid login credentials/i, 'E-mail ou senha incorretos.'],
  [/email not confirmed/i, 'Confirme seu e-mail antes de entrar. Veja a mensagem que enviamos para sua caixa de entrada (ou lixo eletrônico).'],
  [/user already registered|already been registered|email address.*already/i, 'Já existe uma conta com este e-mail. Entre ou use "Esqueci minha senha".'],
  [/user not found/i, 'Não encontramos uma conta com este e-mail.'],
  [/password should be at least (\d+)/i, m => `A senha precisa ter pelo menos ${m[1]} caracteres.`],
  [/password.*(weak|pwned|leaked|known to be)/i, 'Essa senha é muito fraca ou conhecida. Escolha uma senha mais difícil.'],
  [/new password should be different/i, 'A nova senha precisa ser diferente da senha atual.'],
  [/unable to validate email address|invalid format|email address .* is invalid|invalid email/i, 'E-mail inválido. Confira se digitou certo.'],
  [/signups? not allowed|signup is disabled/i, 'Novos cadastros estão desativados no momento.'],
  [/email rate limit|over_email_send_rate_limit|you can only request this after (\d+) seconds?/i,
    m => m[1] ? `Por segurança, aguarde ${m[1]} segundos para pedir de novo.` : 'Muitos e-mails enviados. Aguarde alguns minutos e tente de novo.'],
  [/too many requests|rate limit/i, 'Muitas tentativas seguidas. Aguarde um pouco e tente de novo.'],
  [/(token|link|otp).*(expired|invalid)|(expired|invalid).*(token|link|otp)/i, 'Este link expirou ou já foi usado. Peça um novo.'],
  [/auth session missing|session.*(not found|expired|missing)|jwt expired|invalid jwt|refresh token/i, 'Sua sessão expirou. Entre na sua conta de novo.'],
  [/same_password/i, 'A nova senha precisa ser diferente da senha atual.'],

  // ── Banco de dados / permissões ──
  [/row-level security|violates row-level|permission denied|not authorized|unauthorized/i, 'Você não tem permissão para fazer isso. Entre com a conta certa.'],
  [/duplicate key|already exists|unique constraint/i, 'Esse registro já existe.'],
  [/violates foreign key/i, 'Não foi possível concluir: há informações ligadas a este item.'],
  [/violates not-null|null value in column "?(\w+)"?/i, 'Preencha todos os campos obrigatórios.'],
  [/violates check constraint/i, 'Algum valor informado não é válido. Confira os campos.'],
  [/value too long/i, 'Um dos textos está longo demais.'],
  [/invalid input syntax/i, 'Algum valor está em formato inválido. Confira os campos.'],
  [/could not find the .* column|schema cache/i, 'O sistema está sendo atualizado. Tente de novo em instantes.'],

  // ── Rede ──
  [/failed to fetch|networkerror|network request failed|load failed|fetch failed/i, 'Sem conexão com a internet. Confira sua rede e tente de novo.'],
  [/timeout|timed out/i, 'A conexão demorou demais. Tente de novo.'],

  // ── Arquivos / imagens ──
  [/payload too large|exceeded the maximum allowed size|file size/i, 'A imagem é grande demais. Escolha uma menor.'],
  [/mime type .* not supported|invalid mime/i, 'Formato de arquivo não aceito. Use JPG, PNG ou WebP.'],

  // ── Notificações / navegador ──
  [/permission.*denied|notallowederror/i, 'Permissão negada no aparelho. Libere nas configurações do navegador.'],

  // ── Funções (Edge Functions) ──
  [/edge function returned a non-2xx|functionshttperror|functionsfetcherror|functionsrelayerror/i, 'O servidor não respondeu como esperado. Tente de novo em instantes.'],
];

/** Parece português? (acentos ou palavras comuns) → não mexe. */
function looksPortuguese(s: string) {
  return /[ãõçáéíóúâêô]/i.test(s) || /\b(não|para|seu|sua|tente|erro|pedido|senha|conta|loja|informe|confira|escolha|digite|preencha|selecione|coloque|envie|toque|entre|espere|este|esta|esse|essa|uma|um|da|das|dos|na|nas|nos|que|foi|sem|pelo|pela|valor|item|itens|cupom|entrega|pix|de|precisa|nenhum|nenhuma|aceite|tire|escreva|salve|rode)\b/i.test(s);
}

export function translateError(input: unknown, fallback = 'Algo deu errado. Tente de novo.'): string {
  const msg = typeof input === 'string' ? input
    : input instanceof Error ? input.message
    : (input as any)?.message ?? (input as any)?.error_description ?? (input as any)?.error ?? '';
  const s = String(msg || '').trim();
  if (!s) return fallback;
  if (looksPortuguese(s)) return s;
  for (const [re, out] of RULES) {
    const m = s.match(re);
    if (m) return typeof out === 'function' ? out(m) : out;
  }
  // Inglês que não conhecemos: mensagem genérica em português.
  return fallback;
}

/** Faz todo toast.error do app sair em português. Chamar uma vez, ao iniciar. */
let installed = false;
export function installErrorTranslation() {
  if (installed) return;
  installed = true;
  const original = toast.error;
  (toast as any).error = (message: any, data?: any) => {
    if (typeof message !== 'string') return original(message, data);
    const shown = translateError(message);
    // Mensagem que veio em inglês = falha técnica; em português = aviso do próprio app.
    const own = shown === message.trim();
    logError(own ? 'aviso' : 'erro', shown, own ? undefined : message);
    return original(shown, data);
  };
}
