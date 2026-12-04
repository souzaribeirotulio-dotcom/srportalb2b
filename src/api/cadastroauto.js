/* Cadastro automático do "Quero ser cliente" (função cadastro-g360).
   O navegador manda o documento do pedido que acabou de enviar e, quando a pessoa já criou a senha
   no formulário, a senha (só por HTTPS para a função; nunca vai para log nem para o Supabase).
   A função confere, cria a ficha no G360 e grava a senha (ou manda o link por e-mail).
   Resposta: { resultado: 'criado' | 'analise', senha: 'gravada' | 'email' | 'pendente' }.
   'pendente' (03/12/2026): a ficha está liberada, mas o G360 ainda não aceitou a senha. A tela, que ainda tem a
   senha na memória, tenta de novo com concluirSenha; a senha nunca é guardada (nem no navegador, nem no servidor). */
const URL_CAD = String(import.meta.env.VITE_PONTE_URL || '').trim().replace(/\/ponte-g360$/, '/cadastro-g360');

export async function cadastroAutomatico(documento, senha = null) {
  if (!/\/cadastro-g360$/.test(URL_CAD)) return { resultado: 'analise' };
  try {
    // Até 2 minutos: o servidor insiste por quase 1 minuto quando o G360 demora a liberar a senha.
    const r = await fetch(URL_CAD, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(senha ? { acao: 'cadastrar', documento, senha } : { acao: 'cadastrar', documento }), credentials: 'omit', signal: AbortSignal.timeout(120000) });
    const c = await r.json().catch(() => ({}));
    if (r.ok && c.resultado === 'documento_invalido') return { resultado: 'documento_invalido' };
    if (r.ok && senha && c.senha === 'pendente') return { resultado: c.resultado === 'criado' ? 'criado' : 'analise', senha: 'pendente', espera_s: Number(c.espera_s) > 0 ? Number(c.espera_s) : 0 };
    return r.ok && c.resultado === 'criado' ? { resultado: 'criado', senha: c.senha === 'gravada' ? 'gravada' : 'email' } : { resultado: 'analise' };
  } catch { return senha ? { resultado: 'analise', senha: 'pendente' } : { resultado: 'analise' }; }
}

/** Nova tentativa de gravar a senha. { gravou } · { espera_s } (o G360 pediu para esperar) · { definitivo } (não adianta tentar de novo). */
export async function concluirSenha(documento, senha) {
  if (!/\/cadastro-g360$/.test(URL_CAD) || !senha) return { gravou: false, definitivo: true };
  try {
    const r = await fetch(URL_CAD, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ acao: 'concluir_senha', documento, senha }), credentials: 'omit', signal: AbortSignal.timeout(120000) });
    const c = await r.json().catch(() => ({}));
    if (r.ok && c.resultado === 'criado' && c.senha === 'gravada') return { gravou: true };
    if (r.ok && c.senha === 'pendente') return { gravou: false, espera_s: Number(c.espera_s) > 0 ? Number(c.espera_s) : 0 };
    return { gravou: false, definitivo: r.ok };
  } catch { return { gravou: false }; }
}
