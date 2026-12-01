/* =====================================================================
   Previsão de entrega (regra da Souza Ribeiro em 01/12/2026), só para endereço em Uberlândia:
   pedido em dia útil até as 10h → entrega hoje até as 18h; depois das 10h (ou em fim de
   semana ou feriado) → no próximo dia útil até as 18h. Dia útil = segunda a sexta, fora os
   feriados da tabela portal_feriados (Supabase). Só aparece na tela; não vai para a API.
   ===================================================================== */
import { supabaseComprador, supabaseConfigurado, LOJA } from '../api/supabase.js';

const FUSO = 'America/Sao_Paulo';
const CORTE_HORA = 10;
let feriados = null; // Set de 'AAAA-MM-DD'
let carregando = null;

export function carregarFeriados() {
  if (feriados) return Promise.resolve(feriados);
  if (carregando) return carregando;
  if (!supabaseConfigurado()) return Promise.resolve(new Set());
  carregando = (async () => {
    try {
      const { data, error } = await supabaseComprador().from('portal_feriados').select('data').eq('loja', LOJA).limit(1000);
      if (error) throw error;
      feriados = new Set((data || []).map((f) => String(f.data)));
    } catch { carregando = null; return new Set(); }
    return feriados;
  })();
  return carregando;
}

export const ehUberlandia = (cidade) => String(cidade || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().includes('UBERLANDIA');

/** Data e hora agora em Uberlândia. */
function agoraLocal(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
  return { dia: `${p.year}-${p.month}-${p.day}`, hora: Number(p.hour) };
}
const somarDias = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const diaSemana = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay();
const util = (iso, fer) => { const s = diaSemana(iso); return s !== 0 && s !== 6 && !fer.has(iso); };
const SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

/** { data, texto } da previsão; fer = Set de feriados. */
export function previsaoEntrega(fer = feriados || new Set(), agora = new Date()) {
  const { dia, hora } = agoraLocal(agora);
  let alvo = dia;
  if (!(util(dia, fer) && hora < CORTE_HORA)) { alvo = somarDias(dia, 1); while (!util(alvo, fer)) alvo = somarDias(alvo, 1); }
  const [, m, d] = alvo.split('-');
  const quando = alvo === dia ? 'hoje' : alvo === somarDias(dia, 1) ? 'amanhã' : `${SEMANA[diaSemana(alvo)]}, ${d}/${m},`;
  return { data: alvo, texto: `Será entregue ${quando} até as 18h` };
}
