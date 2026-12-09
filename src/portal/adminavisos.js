/* Painel, aba Remarketing: "Avisos para a equipe". Quem recebe e-mail quando entra um cadastro novo
   ou um pedido novo no portal. O envio é feito pelo servidor, na hora, disparado pelo banco. */
import { chamarAvisos } from '../api/avisos.js';
import { esc, toast } from './comum.js';

const quando = (iso) => { try { return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };
const TIPO = { cadastro: '🆕 Cadastro', pedido: '🛒 Pedido', teste: '✅ Teste' };
const MODO = { enviado: 'Enviado', erro: 'Erro', sem_destinatario: 'Ninguém marcado', limite: 'Limite por hora' };

export async function desenharAvisos(alvo, { token, aoEncerrar }) {
  let cfg = null; let linhas = []; let erro = ''; let erroLinha = -1; let msg = ''; let msgErro = false;
  const chamar = async (acao, dados) => {
    try { return await chamarAvisos(token, acao, dados); } catch (e) { if (e.status === 401) aoEncerrar?.(e.message); throw e; }
  };
  const lerTela = () => [...alvo.querySelectorAll('[data-av]')].map((el) => ({
    email: el.querySelector('[data-av-email]').value.trim(), cadastro: el.querySelector('[data-av-cad]').checked, pedido: el.querySelector('[data-av-ped]').checked,
  }));
  function pintar() {
    if (!cfg) { alvo.innerHTML = `<h3 class="wpp-h" style="margin-top:0">🔔 Avisos para a equipe</h3><div class="hint">${erro ? `<span class="okmsg bad">${esc(erro)}</span>` : 'Carregando…'}</div>`; return; }
    alvo.innerHTML = `
      <h3 class="wpp-h" style="margin-top:0">🔔 Avisos para a equipe</h3>
      <small class="hint" style="display:block;margin-bottom:8px">Um e-mail na hora em que entra um cadastro novo ou um pedido novo no portal. Marque o que cada pessoa recebe.${cfg.pronto ? '' : ' <b>O e-mail (Resend) não está configurado: nada vai sair.</b>'}</small>
      <div id="avLinhas" style="display:grid;gap:8px">${linhas.map((l, i) => `
        <div class="wpp-g on" data-av="${i}" style="padding:10px">
          ${erroLinha === i && erro ? `<div class="okmsg bad" style="margin:0 0 6px">${esc(erro)}</div>` : ''}
          <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center">
            <input class="inp" data-av-email type="email" maxlength="160" value="${esc(l.email)}" placeholder="nome@empresa.com" autocapitalize="off" spellcheck="false" style="flex:1 1 200px" aria-label="E-mail">
            <label class="wpp-liga"><input type="checkbox" data-av-cad ${l.cadastro ? 'checked' : ''}> 🆕 Cadastro</label>
            <label class="wpp-liga"><input type="checkbox" data-av-ped ${l.pedido ? 'checked' : ''}> 🛒 Pedido</label>
            <button class="tool" type="button" data-av-tirar="${i}" aria-label="Tirar este e-mail">✕</button>
          </div>
        </div>`).join('') || '<div class="hint">Ninguém recebe ainda. Adicione um e-mail.</div>'}</div>
      ${erro && erroLinha < 0 ? `<div class="okmsg bad" style="margin-top:8px">${esc(erro)}</div>` : ''}
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:10px">
        <button class="tool" id="avAdd" type="button" ${linhas.length >= 10 ? 'disabled' : ''}>+ Adicionar e-mail</button>
        <button class="btn pri" id="avSalvar" type="button">Salvar avisos</button>
        <button class="tool" id="avTeste" type="button">Mandar teste</button>
      </div>
      <div id="avMsg" class="okmsg${msgErro ? ' bad' : ''}" aria-live="polite">${esc(msg)}</div>
      ${cfg.ultimos?.length ? `<small class="hint" style="display:block;margin-top:8px">Últimos avisos</small><div class="wpp-lista">${cfg.ultimos.map((u) => `<div class="wpp-l"><span><b>${esc(TIPO[u.tipo] || u.tipo)}</b><small>${esc(u.detalhe || '')} · ${esc(quando(u.criado_em))}</small></span><span class="wpp-m ${u.modo === 'enviado' ? 'enviado' : u.modo === 'erro' ? 'erro' : 'simulado'}">${esc(MODO[u.modo] || u.modo)}</span></div>`).join('')}</div>` : ''}`;
    alvo.querySelector('#avAdd').onclick = () => { linhas = lerTela(); linhas.push({ email: '', cadastro: true, pedido: true }); pintar(); alvo.querySelector(`[data-av="${linhas.length - 1}"] [data-av-email]`)?.focus(); };
    alvo.querySelectorAll('[data-av-tirar]').forEach((b) => { b.onclick = () => { linhas = lerTela(); linhas.splice(Number(b.dataset.avTirar), 1); erro = ''; erroLinha = -1; pintar(); }; });
    alvo.querySelector('#avSalvar').onclick = async (ev) => {
      linhas = lerTela().filter((l) => l.email); // linha vazia não conta
      const b = ev.currentTarget; b.disabled = true; b.textContent = 'Salvando…';
      try { const r = (await chamar('avisos_salvar', { destinatarios: linhas })).dados; linhas = r.destinatarios.map((x) => ({ ...x })); cfg.destinatarios = r.destinatarios; erro = ''; erroLinha = -1; msg = ''; msgErro = false; toast('Avisos salvos ✓'); }
      catch (e) { erro = `${e.message} Nada foi salvo ainda.`; erroLinha = Number.isInteger(e.corpo?.linha) ? e.corpo.linha : -1; }
      pintar();
    };
    alvo.querySelector('#avTeste').onclick = async (ev) => {
      const b = ev.currentTarget; b.disabled = true; b.textContent = 'Mandando…';
      try { msg = (await chamar('avisos_teste')).mensagem; msgErro = false; } catch (e) { msg = e.message; msgErro = true; }
      try { cfg = { ...cfg, ...(await chamar('avisos_ler')).dados }; } catch { /* mantém */ }
      linhas = linhas.length ? linhas : cfg.destinatarios.map((x) => ({ ...x }));
      pintar();
    };
  }
  pintar();
  try { cfg = (await chamar('avisos_ler')).dados; linhas = cfg.destinatarios.map((x) => ({ ...x })); erro = ''; }
  catch (e) { erro = e.message; }
  pintar();
}
