/* Login salvo no cofre de senhas do próprio navegador (Chrome, Edge e Android).
   O PaPum nunca grava a senha: quem guarda, e pergunta antes, é o navegador. */

type SavedPassword = Credential & { password?: string };
type PasswordCtor = new (d: { id: string; password: string }) => Credential;
const ctor = () => (window as unknown as { PasswordCredential?: PasswordCtor }).PasswordCredential;

/** Depois de entrar: o navegador oferece salvar o email e a senha. */
export function offerSaveLogin(email: string, password: string) {
  const C = ctor();
  if (!C) return;
  try { void navigator.credentials.store(new C({ id: email, password })).catch(() => {}); } catch { /* sem suporte */ }
}

/** Login salvo, quando o navegador libera entrar sem perguntar. */
export async function savedLogin(): Promise<{ email: string; password: string } | null> {
  if (!ctor()) return null;
  try {
    const c = await navigator.credentials.get({ password: true, mediation: 'silent' } as CredentialRequestOptions) as SavedPassword | null;
    return c?.password ? { email: c.id, password: c.password } : null;
  } catch { return null; }
}

/** A pessoa tocou em "Sair": não entra sozinho de novo. */
export async function forgetAutoLogin() {
  try { if (ctor()) await navigator.credentials.preventSilentAccess(); } catch { /* sem suporte */ }
}
