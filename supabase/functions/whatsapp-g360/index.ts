/* =====================================================================
   whatsapp-g360 — remarketing do Portal B2B pelo WhatsApp e por e-mail (Resend).

   Gatilhos (cada um liga e desliga no painel, com prazo e texto próprios):
   - cadastro_sem_senha: ficha criada (aprovado com código do G360) e o cliente ainda não entrou.
   - sem_primeira_compra: já entrou no portal e ainda não fez pedido.
   - carrinho_abandonado: deixou itens no carrinho e não finalizou.
   - sem_comprar (09/12/2026): já comprou pelo portal e está há X dias sem pedir de novo.
   - recompra (09/12/2026): passou do intervalo médio entre os pedidos do cliente, mais a folga.
   O painel adiciona e remove gatilhos (até 12), de qualquer tipo; cada um tem o próprio nome, prazo, canais e textos.
   Recebe quem se cadastrou pelo portal (aceita_whatsapp, gravado em todo cadastro por decisão da Souza
   Ribeiro), não está na lista de saída e não recebeu nada nos últimos N dias (intervalo do painel).

   Cada gatilho escolhe os canais (WhatsApp, e-mail ou os dois).
   WhatsApp de verdade: API da Zaper (go.zaper.app). Segredo WHATSAPP_CHAVE = API Key da CONEXÃO do WhatsApp
   (Zaper → Conexões → a conexão da API Oficial → API Key) + "WhatsApp ligado". WHATSAPP_ENDPOINT é opcional
   (padrão https://go.zaper.app). Fora da janela de 24 horas o WhatsApp só aceita MODELO aprovado pela Meta:
   POST /api/v1/send-template. As variáveis do corpo são preenchidas pelo nome delas ([nome] ou {{nome}},
   [empresa], [link]) ou, se forem números, na ordem {{1}} = primeiro nome, {{2}} = empresa, {{3}} = link do
   portal (com a contagem de cliques), como nos modelos que a Souza Ribeiro já tem na Zaper.
   Sem modelo, só o teste (POST /api/v1/send-message, texto livre,
   que a Meta só entrega a quem falou com a Souza Ribeiro nas últimas 24 horas).
   - modelos_listar → modelos aprovados (GET /api/v1/templates), para escolher no painel.
   E-mail de verdade: os mesmos segredos do Resend da ponte (EMAIL_ENDPOINT, EMAIL_CHAVE) + "E-mail ligado";
   remetente em REMARKETING_REMETENTE (padrão "Souza Ribeiro <ofertas@souzaribeiro.net>").
   Fora disso, o canal roda em MODO SIMULAÇÃO: escolhe quem receberia e registra (modo "simulado").
   Todo e-mail leva "Não quero mais receber" (página /sair-emails do portal) e List-Unsubscribe de um clique.

   Ações (POST, só Content-Type, origens de PORTAL_ORIGENS, token do operador do G360):
   - config_ler, config_salvar {envio_ligado, intervalo_dias, gatilhos}
   - rodar {simular?}  → roda os gatilhos agora
   - manual_contar / manual_teste {para} / manual_enviar {confirmar} → envio manual escrito no painel
     {canal, publico (todos|aprovados|pendentes), cidade?, assunto, texto, modelo?}: respeita a lista de saída,
     em lotes de 100 (campanha = id gerado no painel; o lote seguinte pula quem já recebeu)
   - envios_listar     → últimos 100 envios (empresa, gatilho, final do telefone, modo)
   - saida_adicionar {contato, motivo} (celular ou e-mail) / saidas_listar → quem pediu para não receber
   - sair_email {t} (sem token de operador) → descadastro pelo link do e-mail
   - resultados {dias} → por gatilho e canal: enviados, entregues, abertos, cliques, devolvidos, spam, saídas,
     pedidos e faturamento em até 7 dias depois da mensagem (só pedido com nota, sem cancelado: SR Central)
   Agendado (sem navegador): POST com o cabeçalho X-Agenda-Chave = chave "remarketing_agenda" do Vault
   (conferida por remarketing_agenda_confere) ou o segredo antigo WHATSAPP_AGENDA_CHAVE.
   Métricas (01/12/2026): o botão do e-mail e o link do WhatsApp passam por ?c=<envio> (marca o clique e leva
   ao portal) e o e-mail leva um pixel ?a=<envio> (marca a abertura), ambos assinados. O webhook do Resend
   (POST ?resend=1, assinado com RESEND_WEBHOOK_SECRET) marca entregue, devolvido e spam; devolução
   definitiva e spam entram na lista de saída. O remetente do marketing é REMARKETING_REMETENTE (use um
   subdomínio só de marketing, separado do e-mail dos links de senha).
   Descadastro de um clique (provedor de e-mail): POST ?sair=<t> (GET só mostra o aviso).

   Telefone e e-mail completos, token e chaves não vão para log nem para as tabelas de envio
   (lá ficam só os 4 últimos dígitos, o e-mail mascarado e um resumo).
   ===================================================================== */
import { createClient } from "npm:@supabase/supabase-js@2.119.0";

function obrigatoria(nome: string): string {
  const v = Deno.env.get(nome)?.trim();
  if (!v || v === "<preencha>") throw new Error(`Configure ${nome}`);
  return v;
}
const API = obrigatoria("G360_BASE_URL").replace(/\/$/, "");
const LOJA = obrigatoria("G360_LOJA");
if (!/^[a-f0-9]{16}$/.test(LOJA)) throw new Error("Configure G360_LOJA");
const ORIGENS = new Set(obrigatoria("PORTAL_ORIGENS").split(",").map((o) => o.trim()));
const chaveAdmin = JSON.parse(obrigatoria("SUPABASE_SECRET_KEYS")).default as string;
const admin = createClient(obrigatoria("SUPABASE_URL"), chaveAdmin, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});
const PORTAL = [...ORIGENS].find((o) => o.startsWith("https://")) ?? "";

const segredo = (n: string) => { const v = Deno.env.get(n)?.trim() ?? ""; return v === "<preencha>" ? "" : v; };
const ZAPER = (segredo("WHATSAPP_ENDPOINT") || "https://go.zaper.app").replace(/\/(api\/v1\/?.*)?$/, "").replace(/\/$/, "");
const CHAVE_WPP = segredo("WHATSAPP_CHAVE");
const CHAVE_AGENDA = segredo("WHATSAPP_AGENDA_CHAVE");
const provedorPronto = () => /^https:\/\/[^\s/]+$/.test(ZAPER) && CHAVE_WPP.length >= 10;
const EMAIL_ENDPOINT = segredo("EMAIL_ENDPOINT");
const EMAIL_CHAVE = segredo("EMAIL_CHAVE");
const REMETENTE = segredo("REMARKETING_REMETENTE") || "Souza Ribeiro <ofertas@souzaribeiro.net>";
const emailPronto = () => /^https:\/\/[^\s]+$/.test(EMAIL_ENDPOINT) && EMAIL_CHAVE.length >= 10;
const SUPABASE_URL = obrigatoria("SUPABASE_URL").replace(/\/$/, "");
const WEBHOOK_RESEND = segredo("RESEND_WEBHOOK_SECRET");
const SR_PEDIDOS = "https://cvhcgihumdvytjvbkxvt.supabase.co/functions/v1/portal-pedidos";
const URL_FUNCAO = `${SUPABASE_URL}/functions/v1/whatsapp-g360`;
const MAX_POR_RODADA = 50;
const MAX_MANUAL = 100; // por lote: o painel manda o próximo lote da mesma campanha sem repetir ninguém
const RITMO_EMAIL_MS = 500; // o Resend aceita poucas mensagens por segundo
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Gatilho = { tipo: string; nome: string; ativo: boolean; espera: number; unidade: "horas" | "dias"; modelo: string; texto: string; canais: { whatsapp: boolean; email: boolean }; assunto: string; email_texto: string };
/* Tipos de gatilho (09/12/2026): o painel adiciona e remove gatilhos; cada um é de um destes tipos, com prazo, canais e textos próprios.
   Os três primeiros vêm de fábrica (com o id igual ao tipo). Gatilhos novos ganham id "<tipo>_<n>". */
type Padrao = Omit<Gatilho, "tipo" | "nome" | "unidade">;
const DEF: Record<string, { rotulo: string; descricao: string; unidade: "horas" | "dias"; min: number; max: number; padrao: Padrao }> = {
  cadastro_sem_senha: {
    rotulo: "Cadastrou e não criou a senha", descricao: "Cadastro aprovado, e o cliente ainda não entrou no portal.", unidade: "horas", min: 1, max: 168,
    padrao: { ativo: false, espera: 24, modelo: "", texto: "Olá, {nome}! Seu acesso ao Portal B2B da Souza Ribeiro já está pronto. Entre em {portal}, toque em Entrar e depois em \"Ainda não tenho senha\" para criar a sua e ver os seus preços.",
      canais: { whatsapp: true, email: true }, assunto: "{nome}, seu acesso ao Portal B2B está pronto",
      email_texto: "Olá, {nome}!\n\nO acesso da {empresa} ao Portal B2B da Souza Ribeiro já está pronto. Falta só criar a sua senha: entre no portal, toque em Entrar e depois em \"Ainda não tenho senha\".\n\nOs seus preços e as compras já estão liberados." },
  },
  sem_primeira_compra: {
    rotulo: "Entrou e ainda não comprou", descricao: "Já entrou no portal e ainda não fez o primeiro pedido.", unidade: "dias", min: 1, max: 30,
    padrao: { ativo: false, espera: 3, modelo: "", texto: "Olá, {nome}! Os seus preços na Souza Ribeiro já estão liberados no portal. Que tal fazer o primeiro pedido? {portal}",
      canais: { whatsapp: true, email: true }, assunto: "{nome}, seus preços já estão liberados",
      email_texto: "Olá, {nome}!\n\nOs preços da {empresa} já estão liberados no Portal B2B da Souza Ribeiro: descartáveis, embalagens, limpeza e copa com preço de distribuidor.\n\nQue tal fazer o primeiro pedido? Leva poucos minutos." },
  },
  carrinho_abandonado: {
    rotulo: "Deixou itens no carrinho", descricao: "Montou o carrinho e não finalizou o pedido.", unidade: "horas", min: 1, max: 72,
    padrao: { ativo: false, espera: 4, modelo: "", texto: "Olá, {nome}! Você deixou itens no carrinho do Portal B2B. É só entrar e finalizar: {portal}",
      canais: { whatsapp: true, email: true }, assunto: "{nome}, você deixou itens no carrinho",
      email_texto: "Olá, {nome}!\n\nVocê deixou itens no carrinho do Portal B2B da Souza Ribeiro. Eles continuam lá: é só entrar e finalizar o pedido.\n\n{itens}" },
  },
  sem_comprar: {
    rotulo: "Já comprou e parou de comprar", descricao: "Fez pedido pelo portal e está há X dias sem pedir de novo. Sai uma vez para cada último pedido.", unidade: "dias", min: 7, max: 180,
    padrao: { ativo: false, espera: 30, modelo: "", texto: "Olá, {nome}! Faz um tempo que a {empresa} não faz pedido com a gente. Seus preços continuam liberados no portal: {portal}",
      canais: { whatsapp: true, email: true }, assunto: "{nome}, sentimos a falta da {empresa}",
      email_texto: "Olá, {nome}!\n\nFaz um tempo que a {empresa} não faz pedido no Portal B2B da Souza Ribeiro. Os seus preços continuam liberados, e a entrega é direto na sua empresa.\n\nSe preferir, responda este e-mail que montamos o pedido para você." },
  },
  recompra: {
    rotulo: "Hora de repor (recompra)", descricao: "Cliente com 2 pedidos ou mais pelo portal: sai quando passa do intervalo médio entre os pedidos dele, mais a folga escolhida.", unidade: "dias", min: 0, max: 30,
    padrao: { ativo: false, espera: 2, modelo: "", texto: "Olá, {nome}! Está chegando a hora de repor os itens da {empresa}. Seus produtos recorrentes estão no portal: {portal}",
      canais: { whatsapp: true, email: true }, assunto: "{nome}, hora de repor os itens da {empresa}",
      email_texto: "Olá, {nome}!\n\nPelo ritmo dos seus pedidos, está chegando a hora de repor os itens da {empresa}. Os seus produtos recorrentes estão no portal, prontos para pedir de novo." },
  },
};
const FABRICA = ["cadastro_sem_senha", "sem_primeira_compra", "carrinho_abandonado"];
/* Prazo em horas ou em dias (10/12/2026): cada gatilho escolhe. Limites de cada tipo, em horas. */
const LIMITE_H: Record<string, [number, number]> = { cadastro_sem_senha: [1, 168], sem_primeira_compra: [1, 720], carrinho_abandonado: [1, 72], sem_comprar: [24, 4320], recompra: [0, 720] };
const emHoras = (g: Pick<Gatilho, "espera" | "unidade">) => (g.unidade === "dias" ? g.espera * 24 : g.espera);
const faixaTexto = (tipo: string, unidade: "horas" | "dias") => {
  const [a, b] = LIMITE_H[tipo]; const f = (h: number) => (unidade === "dias" ? `${Math.ceil(h / 24)}` : `${h}`);
  return unidade === "dias" ? `${f(a)} a ${Math.floor(b / 24)} dias` : `${f(a)} a ${f(b)} horas`;
};
const MAX_GATILHOS = 12;
const idValido = (k: string) => /^[a-z][a-z_]{2,29}(_[0-9]{1,3})?$/.test(k);
const tipoDe = (k: string, x?: { tipo?: unknown }) => { const t = typeof x?.tipo === "string" ? x.tipo : k; return DEF[t] ? t : (DEF[k] ? k : null); };
/** O que o painel precisa para desenhar os gatilhos: definição de cada um (por id) e os tipos que dá para adicionar. */
function catalogo(cfg: { gatilhos: Record<string, Gatilho> }) {
  const definicoes = Object.fromEntries(Object.entries(cfg.gatilhos).map(([k, g]) => { const v = DEF[g.tipo]; return [k, { tipo: g.tipo, rotulo: rotuloDe(g), descricao: v.descricao, unidade: v.unidade, min: v.min, max: v.max, min_h: LIMITE_H[g.tipo][0], max_h: LIMITE_H[g.tipo][1] }]; }));
  const tipos = Object.fromEntries(Object.entries(DEF).map(([k, v]) => [k, { rotulo: v.rotulo, descricao: v.descricao, unidade: v.unidade, min: v.min, max: v.max, min_h: LIMITE_H[k][0], max_h: LIMITE_H[k][1], padrao: { ...v.padrao, unidade: v.unidade } }]));
  return { definicoes, tipos, max_gatilhos: MAX_GATILHOS };
}
const rotuloDe = (g: Pick<Gatilho, "tipo" | "nome"> | undefined) => (g?.nome || DEF[g?.tipo ?? ""]?.rotulo || "Gatilho");

const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
async function resumo(t: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))), (b) => b.toString(16).padStart(2, "0")).join("");
}
/** Celular brasileiro → 55DDDNÚMERO, ou null. */
function telefone(v: unknown): string | null {
  let x = String(v ?? "").replace(/\D/g, "");
  if ((x.length === 12 || x.length === 13) && x.startsWith("55")) x = x.slice(2);
  if ((x.length === 11 || x.length === 12) && x.startsWith("0")) x = x.slice(1);
  return /^[1-9][0-9]{9,10}$/.test(x) ? `55${x}` : null;
}
const destino = (fone: string) => resumo(`${LOJA}|${fone}`);
const emailValido = (v: unknown) => { const e = texto(v, 160).toLowerCase(); return /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(e) ? e : null; };
const destinoEmail = (email: string) => resumo(`${LOJA}|email|${email}`);
const mascarar = (email: string) => { const [u, d] = email.split("@"); return `${u.slice(0, 2)}***@${d}`.slice(0, 80); };

/* ---------- descadastro do e-mail (link assinado; não expõe o endereço) ---------- */
let chaveSair: CryptoKey | null = null;
async function assinatura(dest: string) {
  if (!chaveSair) chaveSair = await crypto.subtle.importKey("raw", new TextEncoder().encode(`remarketing-sair|${chaveAdmin}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const b = new Uint8Array(await crypto.subtle.sign("HMAC", chaveSair, new TextEncoder().encode(`sair|${LOJA}|${dest}`)));
  return Array.from(b.slice(0, 16), (x) => x.toString(16).padStart(2, "0")).join("");
}
const tokenSair = async (dest: string) => `${dest}.${await assinatura(dest)}`;
/** Confere o link e põe o e-mail na lista de saída. true = feito (ou já estava). */
async function sairPorToken(t: unknown): Promise<boolean> {
  const m = /^([a-f0-9]{64})\.([a-f0-9]{32})$/.exec(String(t ?? ""));
  if (!m || (await assinatura(m[1])) !== m[2]) return false;
  const { error } = await admin.from("whatsapp_saidas").upsert({ loja: LOJA, destinatario: m[1], canal: "email", motivo: "Pediu pelo link do e-mail" }, { onConflict: "loja,destinatario", ignoreDuplicates: true });
  if (error) throw error;
  return true;
}
const primeiroNome = (v: unknown) => texto(v, 60).split(/\s+/)[0] || "";

/* ---------- operador do G360 ---------- */
const conferidos = new Map<string, { ate: number; nome: string; codigo: number; usuario: string }>();
async function operador(token: string): Promise<{ nome: string; codigo: number; usuario: string } | null> {
  if (!/^op_[A-Za-z0-9_-]{20,80}$/.test(token)) return null;
  const h = await resumo(token);
  const c = conferidos.get(h);
  if (c && c.ate > Date.now()) return c;
  const r = await fetch(`${API}/b2b/v1/lojas/${LOJA}/operadores/me`, { headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(10_000) });
  if (r.status === 401) { conferidos.delete(h); await r.body?.cancel(); return null; }
  if (!r.ok) { await r.body?.cancel(); throw new Error(`operadores/me ${r.status}`); }
  const o = (await r.json())?.dados?.operador ?? {};
  if (!Number.isSafeInteger(o.codigo)) throw new Error("me sem operador");
  const v = { ate: Date.now() + 60_000, nome: texto(o.nome || o.usuario, 80) || "Equipe", codigo: o.codigo as number, usuario: texto(o.usuario, 60) };
  conferidos.set(h, v);
  if (conferidos.size > 300) for (const [k, x] of conferidos) if (x.ate < Date.now()) conferidos.delete(k);
  return v;
}
/** Permissão própria do painel (tabela painel_operadores, gravada pela função permissoes-g360). */
async function podeRemarketing(op: { codigo: number; usuario: string; nome: string }) {
  await admin.from("painel_operadores").upsert({ loja: LOJA, codigo: op.codigo, usuario: op.usuario, nome: op.nome, visto_em: new Date().toISOString() }, { onConflict: "loja,codigo" });
  const { data, error } = await admin.rpc("painel_permissoes_efetivas", { p_loja: LOJA, p_codigo: op.codigo });
  if (error) throw error;
  return Array.isArray(data) && data.includes("remarketing");
}

/* ---------- configuração ---------- */
async function lerConfig() {
  const { data, error } = await admin.from("whatsapp_config").select("envio_ligado, email_ligado, intervalo_dias, gatilhos, atualizado_em, atualizado_por").eq("loja", LOJA).maybeSingle();
  if (error) throw error;
  // Sem configuração salva: os três de fábrica. Com configuração, vale o que está salvo (o painel pode ter removido algum).
  const g = (data?.gatilhos && typeof data.gatilhos === "object" ? data.gatilhos : Object.fromEntries(FABRICA.map((k) => [k, {}]))) as Record<string, Partial<Gatilho>>;
  const gatilhos: Record<string, Gatilho> = {};
  for (const [k, x] of Object.entries(g)) {
    const tipo = tipoDe(k, x); if (!tipo || !idValido(k)) continue;
    const d = DEF[tipo];
    gatilhos[k] = { ...d.padrao, ...(x ?? {}), tipo, nome: texto(x?.nome, 60), unidade: x?.unidade === "horas" || x?.unidade === "dias" ? x.unidade : d.unidade, canais: { ...d.padrao.canais, ...(x?.canais ?? {}) } };
  }
  return { envio_ligado: data?.envio_ligado === true, email_ligado: data?.email_ligado === true, intervalo_dias: data?.intervalo_dias ?? 3, gatilhos, atualizado_em: data?.atualizado_em ?? null, atualizado_por: data?.atualizado_por ?? null };
}

type FalhaGatilho = { mensagem: string; gatilho: string };
function validarGatilhos(entrada: unknown): Record<string, Gatilho> | string | FalhaGatilho {
  const g = (entrada ?? {}) as Record<string, Record<string, unknown>>;
  if (typeof g !== "object" || Array.isArray(g)) return "Gatilhos inválidos.";
  const entradas = Object.entries(g);
  if (entradas.length > MAX_GATILHOS) return `No máximo ${MAX_GATILHOS} gatilhos.`;
  const saida: Record<string, Gatilho> = {};
  for (const [k, x0] of entradas) {
    const x = (x0 ?? {}) as Record<string, unknown>;
    const tipo = tipoDe(k, x);
    if (!tipo || !idValido(k)) return "Tipo de gatilho desconhecido. Recarregue a página e tente de novo.";
    const d = DEF[tipo]; const nome = texto(x.nome, 60); const rot = nome || d.rotulo;
    const espera = Number(x.espera); const unidade = x.unidade === "horas" || x.unidade === "dias" ? x.unidade : d.unidade;
    const [minH, maxH] = LIMITE_H[tipo]; const h = unidade === "dias" ? espera * 24 : espera;
    if (!Number.isInteger(espera) || espera < 0 || h < minH || h > maxH) return { mensagem: `${rot}: o prazo vai de ${faixaTexto(tipo, unidade)}.`, gatilho: k };
    const t = texto(x.texto, 700);
    if (t.length < 10) return { mensagem: `${rot}: escreva a mensagem.`, gatilho: k };
    const modelo = texto(x.modelo, 80);
    if (modelo && !/^[a-z0-9_]{1,80}$/.test(modelo)) return { mensagem: `${rot}: o nome do modelo usa só letras minúsculas, números e _ (como está aprovado na Meta).`, gatilho: k };
    const cx = (x.canais ?? {}) as Record<string, unknown>;
    const canais = { whatsapp: cx.whatsapp === true, email: cx.email === true };
    if (x.ativo === true && !canais.whatsapp && !canais.email) return { mensagem: `${rot}: escolha WhatsApp, e-mail ou os dois.`, gatilho: k };
    const assunto = texto(x.assunto, 120); const emailTexto = texto(x.email_texto, 2000);
    if (canais.email && assunto.length < 3) return { mensagem: `${rot}: escreva o assunto do e-mail.`, gatilho: k };
    if (canais.email && emailTexto.length < 10) return { mensagem: `${rot}: escreva o texto do e-mail.`, gatilho: k };
    saida[k] = { tipo, nome, ativo: x.ativo === true, espera, unidade, modelo, texto: t, canais, assunto, email_texto: emailTexto };
  }
  return saida;
}

/* ---------- candidatos de cada gatilho ---------- */
type Item = { produto_id: number; nome: string; quantidade: string; unidade: string };
type Cand = { gatilho: string; ref: string; empresa: string; nome: string; fone: string | null; email: string | null; comprador: number | null; itens?: Item[] };
const horasAtras = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

/** Cadastros com aceite, por código do G360 (o mais recente de cada cliente). */
async function cadastrosComAceite(codigos?: number[]) {
  let q = admin.from("portal_cadastros").select("id, codigo_g360, razao_social, fantasia, responsavel, whats, email, criado_em, status")
    .eq("loja", LOJA).eq("aceita_whatsapp", true).not("codigo_g360", "is", null).order("criado_em", { ascending: false }).limit(1000);
  if (codigos) { if (!codigos.length) return new Map(); q = q.in("codigo_g360", codigos.slice(0, 500)); }
  const { data, error } = await q;
  if (error) throw error;
  const m = new Map<number, NonNullable<typeof data>[number]>();
  for (const c of data ?? []) if (!m.has(c.codigo_g360)) m.set(c.codigo_g360, c);
  return m;
}

async function compradoresComPedido(codigos: number[], desde?: Map<number, string>) {
  if (!codigos.length) return new Set<number>();
  const { data, error } = await admin.from("portal_eventos").select("comprador_codigo, criado_em").eq("loja", LOJA).eq("tipo", "pedido").in("comprador_codigo", codigos.slice(0, 500));
  if (error) throw error;
  const s = new Set<number>();
  for (const e of data ?? []) { const d = desde?.get(e.comprador_codigo); if (!d || e.criado_em >= d) s.add(e.comprador_codigo); }
  return s;
}

async function candidatos(cfg: Awaited<ReturnType<typeof lerConfig>>): Promise<Cand[]> {
  const lista: Cand[] = [];
  const add = (gatilho: string, ref: string, c: { codigo_g360?: number | null; razao_social?: string | null; fantasia?: string | null; responsavel?: string | null; whats?: string | null; email?: string | null }, itens?: Item[]) => {
    const fone = telefone(c.whats); const email = emailValido(c.email);
    if (fone || email) lista.push({ gatilho, ref, empresa: texto(c.fantasia || c.razao_social, 200), nome: primeiroNome(c.responsavel) || texto(c.fantasia || c.razao_social, 60), fone, email,
      comprador: Number.isSafeInteger(Number(c.codigo_g360)) && Number(c.codigo_g360) > 0 ? Number(c.codigo_g360) : null, itens });
  };
  for (const [id, gt] of Object.entries(cfg.gatilhos)) {
    if (!gt.ativo) continue;
    await candidatosDo(id, gt, add);
  }
  return lista;
}

type Add = (gatilho: string, ref: string, c: { codigo_g360?: number | null; razao_social?: string | null; fantasia?: string | null; responsavel?: string | null; whats?: string | null; email?: string | null }, itens?: Item[]) => void;
/** Pedidos do portal por cliente (último ano), em ordem de data. */
async function pedidosPorCliente(): Promise<Map<number, string[]>> {
  const { data, error } = await admin.from("portal_eventos").select("comprador_codigo, criado_em").eq("loja", LOJA).eq("tipo", "pedido")
    .gte("criado_em", horasAtras(24 * 365)).order("criado_em", { ascending: true }).limit(10000);
  if (error) throw error;
  const m = new Map<number, string[]>();
  for (const e of data ?? []) { const c = Number(e.comprador_codigo); if (!Number.isSafeInteger(c)) continue; const l = m.get(c) ?? []; l.push(e.criado_em as string); m.set(c, l); }
  return m;
}

async function candidatosDo(id: string, gt: Gatilho, add: Add) {
  const esperaH = emHoras(gt);
  if (gt.tipo === "cadastro_sem_senha") {
    const { data, error } = await admin.from("portal_cadastros").select("id, codigo_g360, razao_social, fantasia, responsavel, whats, email")
      .eq("loja", LOJA).eq("aceita_whatsapp", true).eq("status", "aprovado").not("codigo_g360", "is", null)
      .lte("criado_em", horasAtras(esperaH)).gte("criado_em", horasAtras(Math.max(24 * 7, esperaH + 48))).limit(500);
    if (error) throw error;
    const cods = (data ?? []).map((c) => c.codigo_g360 as number);
    const { data: ac, error: e2 } = cods.length ? await admin.from("portal_acessos").select("comprador_codigo").eq("loja", LOJA).in("comprador_codigo", cods) : { data: [], error: null };
    if (e2) throw e2;
    const entrou = new Set((ac ?? []).map((a) => a.comprador_codigo));
    for (const c of data ?? []) if (!entrou.has(c.codigo_g360)) add(id, id === "cadastro_sem_senha" ? `cad:${c.id}` : `${id}:${c.id}`, c);
    return;
  }

  if (gt.tipo === "sem_primeira_compra") {
    const { data, error } = await admin.from("portal_acessos").select("comprador_codigo")
      .eq("loja", LOJA).lte("primeiro_em", horasAtras(esperaH)).gte("primeiro_em", horasAtras(24 * 60)).limit(500);
    if (error) throw error;
    const cods = (data ?? []).map((a) => a.comprador_codigo as number);
    const [cads, compraram] = await Promise.all([cadastrosComAceite(cods), compradoresComPedido(cods)]);
    for (const cod of cods) { const c = cads.get(cod); if (c && !compraram.has(cod)) add(id, id === "sem_primeira_compra" ? `cli:${cod}` : `${id}:${cod}`, c); }
    return;
  }

  if (gt.tipo === "carrinho_abandonado") {
    const { data, error } = await admin.from("portal_carrinhos").select("comprador_codigo, linhas, atualizado_em")
      .eq("loja", LOJA).lte("atualizado_em", horasAtras(esperaH)).gte("atualizado_em", horasAtras(Math.max(72, esperaH + 24))).limit(500);
    if (error) throw error;
    const cheios = (data ?? []).filter((c) => Array.isArray(c.linhas) && c.linhas.length > 0);
    const cods = cheios.map((c) => c.comprador_codigo as number);
    const desde = new Map(cheios.map((c) => [c.comprador_codigo as number, c.atualizado_em as string]));
    const [cads, compraram] = await Promise.all([cadastrosComAceite(cods), compradoresComPedido(cods, desde)]);
    for (const c of cheios) {
      const cad = cads.get(c.comprador_codigo);
      if (cad && !compraram.has(c.comprador_codigo)) add(id, `${id === "carrinho_abandonado" ? "car" : id}:${c.comprador_codigo}:${Date.parse(c.atualizado_em)}`, cad, itensDoCarrinho(c.linhas));
    }
    return;
  }

  // Já comprou e parou: último pedido há mais de X dias (e até X + 30, para não alcançar gente parada há muito tempo).
  // Uma mensagem por último pedido: quando o cliente compra de novo, o contador recomeça.
  if (gt.tipo === "sem_comprar") {
    const ped = await pedidosPorCliente();
    const de = Date.now() - esperaH * 3_600_000 - 30 * 86_400_000; const ate = Date.now() - esperaH * 3_600_000;
    const alvos = [...ped.entries()].map(([cod, l]) => [cod, l[l.length - 1]] as const).filter(([, ult]) => { const t = Date.parse(ult); return t <= ate && t >= de; });
    const cads = await cadastrosComAceite(alvos.map(([c]) => c));
    for (const [cod, ult] of alvos) { const c = cads.get(cod); if (c) add(id, `${id}:${cod}:${ult.slice(0, 10)}`, c); }
    return;
  }

  // Recompra: 2 pedidos ou mais; intervalo médio entre eles (mínimo 3 dias); sai depois de último + média + folga,
  // e até 14 dias depois disso. Uma mensagem por último pedido.
  if (gt.tipo === "recompra") {
    const ped = await pedidosPorCliente();
    const agora = Date.now(); const alvos: Array<[number, string]> = [];
    for (const [cod, l] of ped) {
      if (l.length < 2) continue;
      const pri = Date.parse(l[0]); const ult = Date.parse(l[l.length - 1]);
      const media = (ult - pri) / (l.length - 1);
      if (!(media >= 3 * 86_400_000)) continue;
      const hora = ult + media + esperaH * 3_600_000;
      if (agora >= hora && agora <= hora + 14 * 86_400_000) alvos.push([cod, l[l.length - 1]]);
    }
    const cads = await cadastrosComAceite(alvos.map(([c]) => c));
    for (const [cod, ult] of alvos) { const c = cads.get(cod); if (c) add(id, `${id}:${cod}:${ult.slice(0, 10)}`, c); }
  }
}

/** Itens do carrinho guardado (nome do portal, quantidade, unidade), sem preço: o preço é o do momento, no portal. */
function itensDoCarrinho(linhas: unknown): Item[] {
  return (Array.isArray(linhas) ? linhas : []).slice(0, 8).map((l: Record<string, unknown>) => ({
    produto_id: Number(l?.produto_id), nome: texto(l?.nome, 120), quantidade: texto(String(l?.quantidade ?? ""), 12).replace(".", ","), unidade: texto(String(l?.unidadeNome ?? l?.unidade ?? ""), 20),
  })).filter((i) => Number.isSafeInteger(i.produto_id) && i.produto_id > 0 && i.nome);
}
const textoItens = (c: Cand) => (c.itens?.length ? c.itens.map((i) => `• ${i.quantidade}${i.unidade ? ` ${i.unidade}` : ""} — ${i.nome}`).join("\n") : "");

/* ---------- envio ---------- */
function montarTexto(t: string, c: Cand, portal = PORTAL) {
  return t.replaceAll("{nome}", c.nome || "tudo bem").replaceAll("{empresa}", c.empresa || "sua empresa").replaceAll("{portal}", portal)
    .replaceAll("{itens}", textoItens(c)).replace(/\n{3,}/g, "\n\n").trim().slice(0, 2000);
}

/* ---------- métricas: links assinados de clique e de abertura, por envio ---------- */
let chaveMetrica: CryptoKey | null = null;
async function assinaEnvio(id: number) {
  if (!chaveMetrica) chaveMetrica = await crypto.subtle.importKey("raw", new TextEncoder().encode(`remarketing-metrica|${chaveAdmin}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const b = new Uint8Array(await crypto.subtle.sign("HMAC", chaveMetrica, new TextEncoder().encode(`envio|${LOJA}|${id}`)));
  return Array.from(b.slice(0, 10), (x) => x.toString(16).padStart(2, "0")).join("");
}
const tokenEnvio = async (id: number) => `${id}.${await assinaEnvio(id)}`;
/** Link do WhatsApp (09/12/2026): endereço do próprio portal; o portal avisa o clique a esta função (?c=) e tira o código da barra. */
const linkPortal = async (id: number) => (PORTAL ? `${PORTAL}/?r=${await tokenEnvio(id)}` : `${URL_FUNCAO}?c=${await tokenEnvio(id)}`);
async function envioDoToken(t: string | null): Promise<number | null> {
  const m = /^([0-9]{1,15})\.([a-f0-9]{20})$/.exec(String(t ?? ""));
  if (!m) return null;
  return (await assinaEnvio(Number(m[1]))) === m[2] ? Number(m[1]) : null;
}
/** Marca o evento uma vez (a primeira vez vale). */
async function marcar(id: number, campo: "aberto_em" | "clicado_em" | "entregue_em" | "devolvido_em" | "spam_em", quando = new Date().toISOString()) {
  await admin.from("whatsapp_envios").update({ [campo]: quando }).eq("loja", LOJA).eq("id", id).is(campo, null);
}
const PIXEL = Uint8Array.from(atob("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"), (c) => c.charCodeAt(0));

/** Registra o envio antes de mandar (para o link de clique levar o id) e devolve o id. */
async function registrarEnvio(linha: Record<string, unknown>): Promise<number | null> {
  const { data, error } = await admin.from("whatsapp_envios").insert(linha).select("id").single();
  if (error) { if (error.code === "23505") return null; throw error; }
  return Number(data.id);
}

/** Foto de capa pública (vitrine) dos itens, para o e-mail do carrinho. Sem vitrine, vai sem foto. */
async function fotosVitrine(ids: number[]): Promise<Map<number, string>> {
  const m = new Map<number, string>();
  if (!ids.length) return m;
  try {
    const r = await fetch(`${API}/b2b/v1/lojas/${LOJA}/vitrine/produtos?ids=${[...new Set(ids)].slice(0, 50).join(",")}&limite=50`, { redirect: "error", signal: AbortSignal.timeout(8000) });
    if (!r.ok) { await r.body?.cancel(); return m; }
    for (const p of (await r.json())?.dados ?? []) {
      const item = Array.isArray(p?.fotos) && p.fotos.length ? Number(p.fotos[0]) : 0;
      if (Number.isSafeInteger(p?.id) && item > 0) m.set(Number(p.id), `${API}/b2b/v1/lojas/${LOJA}/vitrine/produtos/${Number(p.id)}/fotos/${item}`);
    }
  } catch { /* sem foto */ }
  return m;
}
const escHtml = (t: string) => t.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] as string);

/* ---------- WhatsApp pela Zaper ---------- */
type Modelo = { name: string; language: string; body: string; params: number; header_params: number; category: string };
let modelosCache: { ate: number; lista: Modelo[] } | null = null;
/** Modelos aprovados pela Meta na conexão (guardados por 10 minutos). */
async function modelosZaper(forcar = false): Promise<Modelo[]> {
  if (!forcar && modelosCache && modelosCache.ate > Date.now()) return modelosCache.lista;
  const r = await fetch(`${ZAPER}/api/v1/templates${forcar ? "?refresh=1" : ""}`, { headers: { Authorization: `Bearer ${CHAVE_WPP}`, Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(15_000) });
  const j = await r.json().catch(() => null) as Record<string, unknown> | null;
  if (!r.ok || j?.success !== true) throw new Error(r.status === 401 ? "A chave do WhatsApp (Zaper) foi recusada. Confira o segredo WHATSAPP_CHAVE." : `A Zaper não devolveu os modelos (${r.status}).`);
  const lista = (Array.isArray(j.templates) ? j.templates : []).map((t: Record<string, unknown>) => ({
    name: texto(t.name, 80), language: texto(t.language, 10) || "pt_BR", body: texto(t.body, 1024), category: texto(t.category, 20),
    params: Math.max(0, Number(t.params) || 0), header_params: Math.max(0, Number(t.header_params) || 0),
  })).filter((t: Modelo) => /^[a-z0-9_]{1,80}$/.test(t.name));
  modelosCache = { ate: Date.now() + 10 * 60_000, lista };
  return lista;
}
const detalheZaper = (st: number, j: Record<string, unknown> | null) => {
  const cod = typeof j?.code === "string" && /^[A-Z_]{2,40}$/.test(j.code) ? ` ${j.code}` : "";
  const msg = typeof j?.error === "string" ? `: ${j.error.slice(0, 120)}` : "";
  return `Zaper recusou (${st}${cod})${msg}`.slice(0, 250);
};
/** Variáveis do modelo, na ordem em que aparecem: {{1}}, {{nome}} ou [nome]. */
function variaveisDoModelo(m: Modelo): string[] {
  const vistos: string[] = [];
  // Com {{...}} no texto, os colchetes são só texto; sem eles, [nome] é a variável (como a Zaper mostra).
  const re = /\{\{\s*[A-Za-z0-9_]+\s*\}\}/.test(m.body) ? /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g : /\[([A-Za-z_]+)\]/g;
  for (const x of m.body.matchAll(re)) { const v = x[1].toLowerCase(); if (!vistos.includes(v)) vistos.push(v); }
  if (vistos.length < m.params) for (let n = 1; vistos.length < m.params; n++) if (!vistos.includes(String(n))) vistos.push(String(n));
  // Variáveis numeradas vão na ordem do número ({{1}}, {{2}}…), não na ordem em que aparecem no texto.
  if (vistos.every((v) => /^[0-9]+$/.test(v))) vistos.sort((x, y) => Number(x) - Number(y));
  return vistos.slice(0, Math.max(m.params, vistos.length));
}
const ORDEM = ["nome", "empresa", "link"];
const SINONIMOS: Record<string, string> = { nome: "nome", primeiro_nome: "nome", cliente: "nome", contato: "nome", empresa: "empresa", razao_social: "empresa", fantasia: "empresa", loja: "empresa", link: "link", portal: "link", url: "link", site: "link" };
/** O que vai em cada variável: pelo nome ou, sendo número, na ordem nome, empresa, link. null = não sabe preencher. */
function papelDaVariavel(v: string): string | null {
  if (/^[0-9]+$/.test(v)) return ORDEM[Number(v) - 1] ?? null;
  return SINONIMOS[v] ?? null;
}

/** Envia pela Zaper: com modelo, o modelo aprovado (vale fora das 24 horas); sem modelo, texto livre (só teste). */
async function enviarParceiro(fone: string, modelo: string, mensagem: string, c: Cand, link = PORTAL, envio: number | null = null): Promise<{ ok: boolean; detalhe: string; provedor_id?: string }> {
  try {
    let corpo: Record<string, unknown>; let caminho: string;
    if (modelo) {
      const m = (await modelosZaper()).find((x) => x.name === modelo) ?? (await modelosZaper(true)).find((x) => x.name === modelo);
      if (!m) return { ok: false, detalhe: `O modelo "${modelo}" não está aprovado na Zaper/Meta.` };
      if (m.header_params > 0) return { ok: false, detalhe: `O modelo "${modelo}" tem variável no cabeçalho, que o portal não preenche. Use um modelo com variáveis só no texto.` };
      const valor: Record<string, string> = { nome: c.nome || "tudo bem", empresa: c.empresa || "sua empresa", link: link || PORTAL };
      const vars = m.params ? variaveisDoModelo(m) : [];
      const sem = vars.find((v) => !papelDaVariavel(v));
      if (sem) return { ok: false, detalhe: `O modelo "${modelo}" tem a variável "${sem}", que o portal não sabe preencher (use nome, empresa ou link).` };
      // Variável com nome (Meta "named"): vai com parameter_name; número: só o texto, na ordem.
      const parametros = vars.map((v) => (/^[0-9]+$/.test(v) || m.body.includes(`[${v}]`) ? { type: "text", text: valor[papelDaVariavel(v)!] } : { type: "text", parameter_name: v, text: valor[papelDaVariavel(v)!] }));
      caminho = "/api/v1/send-template";
      corpo = { to: fone, template: { name: m.name, language: { code: m.language }, components: parametros.length ? [{ type: "body", parameters: parametros }] : [] } };
    } else {
      caminho = "/api/v1/send-message";
      corpo = { to: fone, text: mensagem };
    }
    const chave = envio ? `rmkt-${LOJA}-${envio}` : `rmkt-teste-${crypto.randomUUID()}`;
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      const r = await fetch(`${ZAPER}${caminho}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${CHAVE_WPP}`, "Idempotency-Key": chave },
        body: JSON.stringify(corpo), redirect: "error", signal: AbortSignal.timeout(20_000),
      });
      const j = await r.json().catch(() => null) as Record<string, unknown> | null;
      if (r.status === 429 && tentativa === 0) { await esperar(Math.min(10, Math.max(1, Number(r.headers.get("Retry-After") ?? j?.retry_after ?? 2))) * 1000); continue; }
      if (r.ok && j?.success === true) {
        const id = typeof j.message_id === "string" && j.message_id.length <= 80 ? j.message_id : undefined;
        return { ok: true, detalhe: modelo ? `Enviado pela Zaper (modelo ${modelo}).` : "Enviado pela Zaper (texto livre).", provedor_id: id };
      }
      return { ok: false, detalhe: detalheZaper(r.status, j) };
    }
    return { ok: false, detalhe: "Zaper: limite de envios. Tente de novo em instantes." };
  } catch (e) {
    return { ok: false, detalhe: `Sem resposta da Zaper (${(e as Error)?.name ?? "erro"}).` };
  }
}

/** E-mail pelo Resend, com o visual do portal, botão para entrar e o descadastro (link + um clique). */
async function enviarEmail(para: string, dest: string, assunto: string, corpo: string, envio: number | null = null, itens: Item[] = []): Promise<{ ok: boolean; detalhe: string; provedor_id?: string }> {
  const t = await tokenSair(dest);
  const sairPagina = `${PORTAL}/sair-emails#t=${t}`;
  const sairUmClique = `${SUPABASE_URL}/functions/v1/whatsapp-g360?sair=${t}`;
  const te = envio ? await tokenEnvio(envio) : null;
  const linkPortal = te ? `${URL_FUNCAO}?c=${te}` : PORTAL;
  // A lista de itens vira uma tabela com foto; no texto puro ela fica como está.
  const semItens = itens.length ? corpo.replace(textoItens({ itens } as Cand), "").trim() : corpo;
  const fotos = itens.length ? await fotosVitrine(itens.map((i) => i.produto_id)) : new Map<number, string>();
  const tabela = itens.length ? `<table role="presentation" style="width:100%;border-collapse:collapse;margin:4px 0 18px">${itens.map((i) =>
    `<tr><td style="width:64px;padding:8px 10px 8px 0;border-top:1px solid #eef1ed">${fotos.get(i.produto_id) ? `<img src="${escHtml(fotos.get(i.produto_id)!)}" width="56" height="56" alt="" style="display:block;width:56px;height:56px;object-fit:contain;border-radius:8px;background:#f5f7f4">` : `<div style="width:56px;height:56px;border-radius:8px;background:#f5f7f4"></div>`}</td>` +
    `<td style="padding:8px 0;border-top:1px solid #eef1ed;font-size:14px"><b>${escHtml(i.nome)}</b><br><span style="color:#6b7a72">${escHtml(i.quantidade)}${i.unidade ? ` ${escHtml(i.unidade)}` : ""}</span></td></tr>`).join("")}</table>` : "";
  const paragrafos = semItens.split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px">${escHtml(p).replace(/\n/g, "<br>")}</p>`).join("") + tabela;
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#17242e">` +
    `<div style="background:#061505;padding:20px 22px;border-radius:14px 14px 0 0"><span style="color:#b2e04a;font-weight:800;font-size:20px">Souza Ribeiro</span>` +
    `<span style="color:#a9c19a;font-size:13px;margin-left:8px">Portal B2B</span></div>` +
    `<div style="border:1px solid #e2e6e1;border-top:none;padding:24px;border-radius:0 0 14px 14px;font-size:15px;line-height:1.5">${paragrafos}` +
    (PORTAL ? `<p style="text-align:center;margin:24px 0"><a href="${escHtml(linkPortal)}" style="background:#b2e04a;color:#132c09;text-decoration:none;font-weight:700;padding:13px 24px;border-radius:10px;display:inline-block">Entrar no portal</a></p>` : "") +
    `<p style="font-size:12px;color:#6b7a72;margin-top:24px;border-top:1px solid #e2e6e1;padding-top:12px">Você recebe este e-mail porque se cadastrou no Portal B2B da Souza Ribeiro. ` +
    `<a href="${escHtml(sairPagina)}" style="color:#4b5a52">Não quero mais receber</a></p></div>` +
    (te ? `<img src="${escHtml(`${URL_FUNCAO}?a=${te}`)}" width="1" height="1" alt="" style="display:block;border:0">` : "") + `</div>`;
  const textoPuro = `${corpo}\n\nEntrar no portal: ${linkPortal}\n\nNão quer mais receber? ${sairPagina}`;
  try {
    const r = await fetch(EMAIL_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${EMAIL_CHAVE}` },
      body: JSON.stringify({ from: REMETENTE, to: [para], subject: assunto, html, text: textoPuro,
        headers: { "List-Unsubscribe": `<${sairUmClique}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } }),
      redirect: "error", signal: AbortSignal.timeout(15_000),
    });
    let tipo = ""; let provedor_id: string | undefined;
    const j = await r.json().catch(() => null);
    if (!r.ok) tipo = typeof j?.name === "string" && /^[a-z_]{1,60}$/.test(j.name) ? ` ${j.name}` : "";
    else if (typeof j?.id === "string" && /^[A-Za-z0-9-]{8,80}$/.test(j.id)) provedor_id = j.id;
    return { ok: r.ok, detalhe: r.ok ? "Aceito pelo Resend." : `Resend recusou (${r.status}${tipo}).`, provedor_id };
  } catch (e) {
    return { ok: false, detalhe: `Sem resposta do Resend (${(e as Error)?.name ?? "erro"}).` };
  }
}

async function rodar(forcarSimulacao: boolean) {
  const cfg = await lerConfig();
  const realWpp = !forcarSimulacao && cfg.envio_ligado && provedorPronto();
  const realEmail = !forcarSimulacao && cfg.email_ligado && emailPronto();
  const lista = await candidatos(cfg);
  const res = { modo: realWpp || realEmail ? "real" : "simulacao", candidatos: lista.length, enviados: 0, simulados: 0, erros: 0, pulados: 0 };
  if (!lista.length) return res;

  const limiteDias = new Date(Date.now() - cfg.intervalo_dias * 86_400_000).toISOString();
  const dia = new Date(Date.now() - 86_400_000).toISOString();
  const { data: saidas } = await admin.from("whatsapp_saidas").select("destinatario").eq("loja", LOJA);
  const fora = new Set((saidas ?? []).map((x) => x.destinatario));
  const { data: recentes } = await admin.from("whatsapp_envios").select("canal, gatilho, ref, destinatario, modo, criado_em").eq("loja", LOJA).gte("criado_em", horasAtras(24 * 60)).limit(5000);
  const jaReal = new Set((recentes ?? []).filter((e) => e.modo !== "simulado").map((e) => `${e.canal}|${e.gatilho}|${e.ref}`));
  const simHoje = new Set((recentes ?? []).filter((e) => e.modo === "simulado" && e.criado_em >= dia).map((e) => `${e.canal}|${e.gatilho}|${e.ref}`));
  // Intervalo entre mensagens (por canal: cada destino é de um canal): na simulação conta o simulado; no real, só o enviado.
  const ultimo = new Map<string, string>();
  for (const e of recentes ?? []) {
    const real = e.canal === "email" ? realEmail : realWpp;
    if ((real ? e.modo === "enviado" : e.modo !== "erro") && (!ultimo.has(e.destinatario) || e.criado_em > ultimo.get(e.destinatario)!)) ultimo.set(e.destinatario, e.criado_em);
  }

  let feitos = 0;
  for (const c of lista) {
    const g = cfg.gatilhos[c.gatilho];
    const canais: Array<["whatsapp" | "email", string]> = [];
    if (g.canais.whatsapp && c.fone) canais.push(["whatsapp", c.fone]);
    if (g.canais.email && c.email) canais.push(["email", c.email]);
    for (const [canal, contato] of canais) {
      if (feitos >= MAX_POR_RODADA) { res.pulados++; continue; }
      const real = canal === "email" ? realEmail : realWpp;
      const dest = canal === "email" ? await destinoEmail(contato) : await destino(contato);
      const chave = `${canal}|${c.gatilho}|${c.ref}`;
      if (fora.has(dest) || jaReal.has(chave) || (!real && simHoje.has(chave)) || (ultimo.get(dest) ?? "") >= limiteDias) { res.pulados++; continue; }
      let modo: "simulado" | "enviado" | "erro" = "simulado";
      // Grava antes (já como "enviado", para o índice único segurar repetição) e corrige se falhar.
      const id = await registrarEnvio({
        loja: LOJA, canal, gatilho: c.gatilho, ref: c.ref, empresa: c.empresa || null, destinatario: dest, comprador_codigo: c.comprador,
        modo: real ? "enviado" : "simulado", detalhe: real ? "Enviando…" : "Simulação: nada foi enviado.",
        telefone_final: canal === "whatsapp" ? contato.slice(-4) : null, email_mascara: canal === "email" ? mascarar(contato) : null,
      });
      if (id === null) { res.pulados++; continue; }
      if (real) {
        const portal = await linkPortal(id);
        const r = canal === "email"
          ? await enviarEmail(contato, dest, montarTexto(g.assunto, c).slice(0, 150), montarTexto(g.email_texto, c), id, c.itens ?? [])
          : await enviarParceiro(contato, g.modelo, montarTexto(g.texto, c, portal), c, portal, id);
        modo = r.ok ? "enviado" : "erro";
        await admin.from("whatsapp_envios").update({ modo, detalhe: r.detalhe, provedor_id: (r as { provedor_id?: string }).provedor_id ?? null }).eq("id", id);
      }
      ultimo.set(dest, new Date().toISOString()); feitos++;
      if (modo === "enviado") res.enviados++; else if (modo === "erro") res.erros++; else res.simulados++;
      if (real && canal === "email") await esperar(RITMO_EMAIL_MS);
    }
  }
  return res;
}

/* ---------- envio manual (campanha escrita no painel) ---------- */
type Publico = "todos" | "aprovados" | "pendentes";
async function publicoManual(publico: Publico, cidade: string) {
  let q = admin.from("portal_cadastros").select("id, codigo_g360, razao_social, fantasia, responsavel, whats, email, cidade, status")
    .eq("loja", LOJA).eq("aceita_whatsapp", true).order("criado_em", { ascending: false }).limit(2000);
  if (publico === "aprovados") q = q.eq("status", "aprovado");
  if (publico === "pendentes") q = q.eq("status", "pendente");
  if (cidade) q = q.ilike("cidade", cidade.replace(/[%_]/g, ""));
  const { data, error } = await q;
  if (error) throw error;
  return data ?? [];
}

/** Destinatários de uma campanha, já sem quem saiu da lista e sem contato repetido. */
async function destinatariosManual(canal: "whatsapp" | "email", publico: Publico, cidade: string) {
  const [lista, { data: saidas }] = await Promise.all([publicoManual(publico, cidade), admin.from("whatsapp_saidas").select("destinatario").eq("loja", LOJA)]);
  const fora = new Set((saidas ?? []).map((x) => x.destinatario));
  const vistos = new Set<string>(); const saida: Array<{ c: Cand; contato: string; dest: string }> = [];
  for (const k of lista) {
    const contato = canal === "email" ? emailValido(k.email) : telefone(k.whats);
    if (!contato) continue;
    const dest = canal === "email" ? await destinoEmail(contato) : await destino(contato);
    if (fora.has(dest) || vistos.has(dest)) continue;
    vistos.add(dest);
    saida.push({ contato, dest, c: { gatilho: "manual", ref: `cad:${k.id}`, empresa: texto(k.fantasia || k.razao_social, 200), nome: primeiroNome(k.responsavel) || texto(k.fantasia || k.razao_social, 60), fone: canal === "whatsapp" ? contato : null, email: canal === "email" ? contato : null, comprador: Number(k.codigo_g360) > 0 ? Number(k.codigo_g360) : null } });
  }
  return saida;
}

function lerCampanha(d: Record<string, unknown>) {
  const canal = d.canal === "whatsapp" ? "whatsapp" : d.canal === "email" ? "email" : null;
  const publico = (["todos", "aprovados", "pendentes"].includes(String(d.publico)) ? d.publico : "todos") as Publico;
  const cidade = texto(d.cidade, 60);
  const assunto = texto(d.assunto, 120); const corpo = texto(d.texto, 2000); const modelo = texto(d.modelo, 80);
  if (!canal) return "Escolha o canal: e-mail ou WhatsApp.";
  if (canal === "email" && assunto.length < 3) return "Escreva o assunto do e-mail.";
  if (corpo.length < 10) return "Escreva a mensagem.";
  if (canal === "whatsapp" && modelo && !/^[a-z0-9_]{1,80}$/.test(modelo)) return "O nome do modelo usa só letras minúsculas, números e _.";
  return { canal, publico, cidade, assunto, corpo, modelo } as const;
}
const canalPronto = (canal: string) => (canal === "email" ? emailPronto() : provedorPronto());

/* ---------- servidor ---------- */
/* ---------- webhook do Resend (assinatura Svix: id.timestamp.corpo com a chave whsec_) ---------- */
async function webhookResendValido(req: Request, corpo: string): Promise<boolean> {
  if (!/^whsec_[A-Za-z0-9+/=]{20,}$/.test(WEBHOOK_RESEND)) return false;
  const id = req.headers.get("svix-id") ?? ""; const ts = req.headers.get("svix-timestamp") ?? ""; const assin = req.headers.get("svix-signature") ?? "";
  if (!id || !/^[0-9]{9,12}$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > 600) return false;
  const chave = await crypto.subtle.importKey("raw", Uint8Array.from(atob(WEBHOOK_RESEND.slice(6)), (c) => c.charCodeAt(0)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const esperado = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC", chave, new TextEncoder().encode(`${id}.${ts}.${corpo}`)))));
  return assin.split(" ").some((p) => p.split(",")[1] === esperado);
}
async function eventoResend(ev: Record<string, unknown>) {
  const tipo = String(ev?.type ?? ""); const d = (ev?.data ?? {}) as Record<string, unknown>;
  const pid = typeof d.email_id === "string" ? d.email_id : "";
  if (!/^[A-Za-z0-9-]{8,80}$/.test(pid)) return;
  const quando = typeof ev?.created_at === "string" && !Number.isNaN(Date.parse(ev.created_at)) ? new Date(ev.created_at).toISOString() : new Date().toISOString();
  const campo = ({ "email.delivered": "entregue_em", "email.opened": "aberto_em", "email.clicked": "clicado_em", "email.bounced": "devolvido_em", "email.complained": "spam_em" } as Record<string, string>)[tipo];
  if (!campo) return;
  const { data } = await admin.from("whatsapp_envios").select("id, destinatario, email_mascara").eq("loja", LOJA).eq("provedor_id", pid).maybeSingle();
  if (!data) return;
  await marcar(Number(data.id), campo as Parameters<typeof marcar>[1], quando);
  // Spam e devolução definitiva: não manda mais para esse e-mail.
  const definitiva = tipo === "email.bounced" && String((d.bounce as Record<string, unknown>)?.type ?? "").toLowerCase() !== "transient";
  if (tipo === "email.complained" || definitiva) {
    await admin.from("whatsapp_saidas").upsert({ loja: LOJA, destinatario: data.destinatario, canal: "email", email_mascara: data.email_mascara,
      motivo: tipo === "email.complained" ? "Marcou o e-mail como spam" : "E-mail não existe (devolvido)" }, { onConflict: "loja,destinatario", ignoreDuplicates: true });
  }
}

/* ---------- resultados (quadro do painel) ---------- */
async function resultados(token: string, dias: number) {
  const desde = horasAtras(24 * dias);
  const envios: Array<Record<string, unknown>> = [];
  for (let de = 0; de < 20000; de += 1000) {
    const { data, error } = await admin.from("whatsapp_envios").select("id, canal, gatilho, comprador_codigo, entregue_em, aberto_em, clicado_em, devolvido_em, spam_em, criado_em")
      .eq("loja", LOJA).eq("modo", "enviado").gte("criado_em", desde).order("criado_em").range(de, de + 999);
    if (error) throw error;
    envios.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  // Pedidos do portal dos clientes que receberam, até 7 dias depois da mensagem.
  const cods = [...new Set(envios.map((e) => Number(e.comprador_codigo)).filter((n) => n > 0))];
  const pedidos: Array<{ pedido_id: number; comprador_codigo: number; valor: number; criado_em: string }> = [];
  for (let i = 0; i < cods.length; i += 300) {
    const { data, error } = await admin.from("portal_eventos").select("pedido_id, comprador_codigo, valor, criado_em").eq("loja", LOJA).eq("tipo", "pedido")
      .in("comprador_codigo", cods.slice(i, i + 300)).gte("criado_em", desde).limit(5000);
    if (error) throw error;
    for (const p of data ?? []) pedidos.push({ pedido_id: Number(p.pedido_id), comprador_codigo: Number(p.comprador_codigo), valor: Number(p.valor) || 0, criado_em: String(p.criado_em) });
  }
  // Só pedido com nota e não cancelado (mesma regra do painel de vendas).
  let conferido = true; let fat = new Set<number>(); let canc = new Set<number>();
  const ids = [...new Set(pedidos.map((p) => p.pedido_id).filter((n) => n > 0))];
  if (ids.length) {
    try {
      const r = await fetch(SR_PEDIDOS, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "cancelados", token, pedido_ids: ids }), signal: AbortSignal.timeout(8000) });
      const j = r.ok ? await r.json() : null;
      if (!Array.isArray(j?.faturados)) throw new Error("sem faturados");
      fat = new Set(j.faturados.map(Number)); canc = new Set((j.cancelados ?? []).map(Number));
    } catch { conferido = false; }
  }
  // Cada pedido conta para a mensagem mais recente que o cliente recebeu antes dele (até 7 dias).
  const porCli = new Map<number, Array<Record<string, unknown>>>();
  for (const e of envios) { const c = Number(e.comprador_codigo); if (c > 0) (porCli.get(c) ?? porCli.set(c, []).get(c)!).push(e); }
  const conv = new Map<number, { pedidos: number; valor: number; aguardando: number }>();
  for (const p of pedidos) {
    if (canc.has(p.pedido_id)) continue;
    const cand = (porCli.get(p.comprador_codigo) ?? []).filter((e) => String(e.criado_em) <= p.criado_em && Date.parse(p.criado_em) - Date.parse(String(e.criado_em)) <= 7 * 86_400_000);
    const e = cand[cand.length - 1]; if (!e) continue;
    const c = conv.get(Number(e.id)) ?? { pedidos: 0, valor: 0, aguardando: 0 };
    if (!conferido || fat.has(p.pedido_id)) { c.pedidos++; c.valor += p.valor; } else c.aguardando++;
    conv.set(Number(e.id), c);
  }
  const grupos = new Map<string, Record<string, number | string>>();
  for (const e of envios) {
    const k = `${e.gatilho}|${e.canal}`;
    const g = grupos.get(k) ?? { gatilho: String(e.gatilho), canal: String(e.canal), enviados: 0, entregues: 0, abertos: 0, cliques: 0, devolvidos: 0, spam: 0, pedidos: 0, faturamento: 0, aguardando_nota: 0 };
    (g.enviados as number)++;
    if (e.entregue_em) (g.entregues as number)++;
    if (e.aberto_em) (g.abertos as number)++;
    if (e.clicado_em) (g.cliques as number)++;
    if (e.devolvido_em) (g.devolvidos as number)++;
    if (e.spam_em) (g.spam as number)++;
    const c = conv.get(Number(e.id));
    if (c) { (g.pedidos as number) += c.pedidos; g.faturamento = Math.round(((g.faturamento as number) + c.valor) * 100) / 100; (g.aguardando_nota as number) += c.aguardando; }
    grupos.set(k, g);
  }
  const { count: saidas } = await admin.from("whatsapp_saidas").select("destinatario", { count: "exact", head: true }).eq("loja", LOJA).gte("criado_em", desde);
  return { dias, grupos: [...grupos.values()], saidas: saidas ?? 0, nota_conferida: conferido, webhook_resend: WEBHOOK_RESEND.startsWith("whsec_") };
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  // Clique no botão do e-mail ou no link do WhatsApp: marca e leva ao portal (link assinado, sem dado pessoal).
  if (url.searchParams.has("c") && req.method === "GET") {
    const id = await envioDoToken(url.searchParams.get("c"));
    if (id) { try { await marcar(id, "clicado_em"); await marcar(id, "aberto_em"); } catch { /* não segura o cliente */ } }
    return new Response(null, { status: 302, headers: { Location: PORTAL || "/", "Cache-Control": "no-store" } });
  }
  // Pixel de abertura do e-mail.
  if (url.searchParams.has("a") && req.method === "GET") {
    const id = await envioDoToken(url.searchParams.get("a"));
    if (id) { try { await marcar(id, "aberto_em"); } catch { /* sem efeito */ } }
    return new Response(PIXEL, { status: 200, headers: { "Content-Type": "image/gif", "Cache-Control": "no-store, max-age=0" } });
  }
  // Webhook do Resend (entregue, devolvido, spam).
  if (url.searchParams.get("resend") === "1") {
    if (req.method !== "POST") return new Response(null, { status: 405 });
    const corpo = await req.text();
    if (corpo.length > 100_000 || !(await webhookResendValido(req, corpo))) return new Response(null, { status: 401 });
    try { await eventoResend(JSON.parse(corpo)); } catch (e) { console.warn("whatsapp-g360 webhook", String((e as Error)?.message ?? "").slice(0, 100)); return new Response(null, { status: 500 }); }
    return new Response(null, { status: 204 });
  }
  // Descadastro de um clique (List-Unsubscribe do provedor de e-mail): sem navegador do portal.
  const sairParam = url.searchParams.get("sair");
  if (sairParam !== null) {
    const txt = (t: string, st = 200) => new Response(t, { status: st, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
    // Só POST (RFC 8058): antivírus e prévias de link fazem GET e não podem descadastrar ninguém.
    if (req.method !== "POST") return txt("Para sair da lista, use o link \"Não quero mais receber\" do e-mail.");
    try { return txt((await sairPorToken(sairParam)) ? "Pronto: você não recebe mais estes e-mails." : "Link inválido."); }
    catch { return txt("Tente de novo em instantes.", 503); }
  }
  // Rodada agendada (sem navegador): só com a chave da agenda.
  const agenda = req.headers.get("X-Agenda-Chave") ?? "";
  if (agenda) {
    if (req.method !== "POST") return new Response(null, { status: 403 });
    let ok = CHAVE_AGENDA.length >= 20 && agenda === CHAVE_AGENDA;
    if (!ok) { const { data } = await admin.rpc("remarketing_agenda_confere", { p_chave: agenda }); ok = data === true; }
    if (!ok) return new Response(null, { status: 403 });
    try {
      // Tudo desligado no painel: a agenda não faz nada (nem simulação).
      const cfg = await lerConfig();
      if (!cfg.envio_ligado && !cfg.email_ligado) return Response.json({ dados: { modo: "desligado" } });
      return Response.json({ dados: await rodar(false) });
    }
    catch (e) { console.warn("whatsapp-g360 agenda", String((e as Error)?.message ?? "").slice(0, 120)); return Response.json({ mensagem: "Falhou." }, { status: 500 }); }
  }

  const origem = req.headers.get("Origin") ?? "";
  if (!ORIGENS.has(origem)) return new Response(null, { status: 403 });
  const h = new Headers({ "Access-Control-Allow-Origin": origem, Vary: "Origin", "Content-Type": "application/json", "Cache-Control": "no-store" });
  if (req.method === "OPTIONS") {
    h.set("Access-Control-Allow-Headers", "Content-Type"); h.set("Access-Control-Allow-Methods", "POST, OPTIONS"); h.set("Access-Control-Max-Age", "600");
    return new Response(null, { status: 204, headers: h });
  }
  const json = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s, headers: h });
  if (req.method !== "POST") return json(405, { mensagem: "Use POST." });
  let corpo: Record<string, unknown>;
  try { const t = await req.text(); if (t.length > 20_000) return json(413, { mensagem: "Pedido grande demais." }); corpo = JSON.parse(t); }
  catch { return json(400, { mensagem: "Pedido inválido." }); }

  try {
    // Página /sair-emails do portal (link do e-mail): não precisa de login.
    if (corpo.acao === "sair_email") {
      return (await sairPorToken(corpo.t)) ? json(200, { mensagem: "Pronto. Você não vai mais receber estes e-mails da Souza Ribeiro." })
        : json(400, { mensagem: "Este link não é válido. Abra o link direto do e-mail." });
    }
    const op = await operador(typeof corpo.token === "string" ? corpo.token : "");
    if (!op) return json(401, { mensagem: "Sua sessão do painel terminou. Entre novamente." });
    if (!(await podeRemarketing(op))) return json(403, { mensagem: "Você não tem acesso ao Remarketing. Peça a um gestor para liberar em Permissões." });
    const d = (corpo.dados ?? {}) as Record<string, unknown>;

    if (corpo.acao === "config_ler") {
      const cfg = await lerConfig();
      const { count } = await admin.from("portal_cadastros").select("id", { count: "exact", head: true }).eq("loja", LOJA).eq("aceita_whatsapp", true);
      return json(200, { dados: { ...cfg, ...catalogo(cfg), provedor_pronto: provedorPronto(), email_pronto: emailPronto(), remetente: REMETENTE, agenda_pronta: true, com_aceite: count ?? 0 } });
    }
    if (corpo.acao === "config_salvar") {
      const val = validarGatilhos(d.gatilhos);
      if (typeof val === "string") return json(400, { mensagem: val });
      if (typeof (val as FalhaGatilho).mensagem === "string") return json(400, val);
      const gatilhos = val as Record<string, Gatilho>;
      const intervalo = Number(d.intervalo_dias);
      if (!Number.isInteger(intervalo) || intervalo < 1 || intervalo > 30) return json(400, { mensagem: "O intervalo entre mensagens vai de 1 a 30 dias." });
      const ligado = d.envio_ligado === true; const emailLigado = d.email_ligado === true;
      if (ligado && !provedorPronto()) return json(400, { mensagem: "Cadastre a chave da Zaper (segredo WHATSAPP_CHAVE) antes de ligar o WhatsApp. Até lá, ele roda em simulação." });
      // WhatsApp de verdade: cada gatilho ligado com WhatsApp precisa de um modelo aprovado (fora das 24 horas a Meta só aceita modelo).
      if (ligado) {
        const semModelo = Object.entries(gatilhos).find(([, g]) => g.ativo && g.canais.whatsapp && !g.modelo);
        if (semModelo) return json(400, { mensagem: `${rotuloDe(semModelo[1])}: escolha o modelo aprovado do WhatsApp (a Meta não entrega texto livre para quem não falou com vocês nas últimas 24 horas).`, gatilho: semModelo[0] });
        try {
          const nomes = new Set((await modelosZaper(true)).map((m) => m.name));
          const errado = Object.entries(gatilhos).find(([, g]) => g.ativo && g.canais.whatsapp && !nomes.has(g.modelo));
          if (errado) return json(400, { mensagem: `${rotuloDe(errado[1])}: o modelo "${errado[1].modelo}" não está aprovado na Zaper.`, gatilho: errado[0] });
        } catch (e) { return json(400, { mensagem: (e as Error).message }); }
      }
      if (emailLigado && !emailPronto()) return json(400, { mensagem: "O envio de e-mail (Resend) não está configurado nos segredos." });
      const { error } = await admin.from("whatsapp_config").upsert({ loja: LOJA, envio_ligado: ligado, email_ligado: emailLigado, intervalo_dias: intervalo, gatilhos, atualizado_em: new Date().toISOString(), atualizado_por: op.nome }, { onConflict: "loja" });
      if (error) throw error;
      const nova = await lerConfig();
      return json(200, { dados: { ...nova, ...catalogo(nova) } });
    }
    if (corpo.acao === "rodar") return json(200, { dados: await rodar(d.simular === true) });
    if (corpo.acao === "modelos_listar") {
      if (!provedorPronto()) return json(200, { dados: { pronto: false, modelos: [] } });
      try { return json(200, { dados: { pronto: true, modelos: await modelosZaper(d.atualizar === true) } }); }
      catch (e) { return json(502, { mensagem: (e as Error).message }); }
    }
    if (corpo.acao === "resultados") {
      const dias = [7, 30, 90].includes(Number(d.dias)) ? Number(d.dias) : 30;
      return json(200, { dados: await resultados(String(corpo.token), dias) });
    }
    if (corpo.acao === "manual_contar" || corpo.acao === "manual_teste" || corpo.acao === "manual_enviar") {
      const camp = lerCampanha(d);
      if (typeof camp === "string") return json(400, { mensagem: camp });
      if (corpo.acao !== "manual_contar" && !canalPronto(camp.canal)) return json(400, { mensagem: camp.canal === "email" ? "O envio de e-mail (Resend) não está configurado nos segredos." : "O WhatsApp ainda não está ligado: falta a chave da Zaper (segredo WHATSAPP_CHAVE)." });
      if (corpo.acao === "manual_enviar" && camp.canal === "whatsapp" && !camp.modelo) return json(400, { mensagem: "Para mandar para várias pessoas pelo WhatsApp, escolha um modelo aprovado pela Meta. Sem modelo, só o teste." });
      const exemplo: Cand = { gatilho: "manual", ref: "teste", empresa: "Sua empresa", nome: primeiroNome(op.nome) || "Equipe", fone: null, email: null, comprador: null,
        itens: [{ produto_id: 197, nome: "Produto de exemplo", quantidade: "2", unidade: "FD" }] };
      if (corpo.acao === "manual_teste") {
        const para = camp.canal === "email" ? emailValido(d.para) : telefone(d.para);
        if (!para) return json(400, { mensagem: camp.canal === "email" ? "Digite o e-mail que vai receber o teste." : "Digite o celular com DDD que vai receber o teste." });
        const r = camp.canal === "email"
          ? await enviarEmail(para, await destinoEmail(para), `[Teste] ${montarTexto(camp.assunto, exemplo)}`.slice(0, 150), montarTexto(camp.corpo, exemplo), null, camp.corpo.includes("{itens}") ? exemplo.itens : [])
          : await enviarParceiro(para, camp.modelo, montarTexto(camp.corpo, exemplo), exemplo);
        return r.ok ? json(200, { mensagem: "Teste enviado. Confira a caixa de entrada (e o spam)." }) : json(502, { mensagem: r.detalhe });
      }
      const id = String(d.campanha ?? "");
      if (!/^[a-z0-9-]{8,40}$/.test(id)) return json(400, { mensagem: "Campanha inválida. Recarregue a página." });
      const { data: feitos } = await admin.from("whatsapp_envios").select("destinatario").eq("loja", LOJA).eq("gatilho", "manual").like("ref", `man:${id}:%`).eq("modo", "enviado").limit(5000);
      const jaFoi = new Set((feitos ?? []).map((x) => x.destinatario));
      const lista = (await destinatariosManual(camp.canal, camp.publico, camp.cidade)).filter((x) => !jaFoi.has(x.dest));
      if (corpo.acao === "manual_contar") return json(200, { dados: { total: lista.length, ja_enviados: jaFoi.size, lote: MAX_MANUAL, pronto: canalPronto(camp.canal) } });
      if (d.confirmar !== true) return json(400, { mensagem: "Confirme o envio." });
      if (!lista.length) return json(400, { mensagem: jaFoi.size ? "Todos desse público já receberam esta mensagem." : "Ninguém para receber com esse público." });
      const res = { enviados: 0, erros: 0, restantes: Math.max(0, lista.length - MAX_MANUAL) };
      for (const { c, contato, dest } of lista.slice(0, MAX_MANUAL)) {
        const envio = await registrarEnvio({
          loja: LOJA, canal: camp.canal, gatilho: "manual", ref: `man:${id}:${dest.slice(0, 16)}:${Date.now().toString(36)}`, empresa: c.empresa || null, destinatario: dest,
          comprador_codigo: c.comprador, modo: "enviado", detalhe: "Enviando…",
          telefone_final: camp.canal === "whatsapp" ? contato.slice(-4) : null, email_mascara: camp.canal === "email" ? mascarar(contato) : null,
        });
        if (envio === null) continue;
        const r = camp.canal === "email"
          ? await enviarEmail(contato, dest, montarTexto(camp.assunto, c).slice(0, 150), montarTexto(camp.corpo, c), envio)
          : await (async () => { const lk = await linkPortal(envio); return enviarParceiro(contato, camp.modelo, montarTexto(camp.corpo, c, lk), c, lk, envio); })();
        await admin.from("whatsapp_envios").update({ modo: r.ok ? "enviado" : "erro", detalhe: `${r.detalhe} Envio manual de ${op.nome}.`.slice(0, 300), provedor_id: (r as { provedor_id?: string }).provedor_id ?? null }).eq("id", envio);
        if (r.ok) res.enviados++; else res.erros++;
        if (camp.canal === "email") await esperar(RITMO_EMAIL_MS);
      }
      res.restantes = Math.max(0, lista.length - res.enviados - res.erros);
      return json(200, { dados: res });
    }
    if (corpo.acao === "envios_listar") {
      const { data, error } = await admin.from("whatsapp_envios").select("id, canal, gatilho, empresa, telefone_final, email_mascara, modo, detalhe, criado_em").eq("loja", LOJA).order("criado_em", { ascending: false }).limit(100);
      if (error) throw error;
      return json(200, { dados: data ?? [] });
    }
    if (corpo.acao === "saida_adicionar") {
      const contato = texto(d.contato ?? d.telefone, 160);
      const email = contato.includes("@") ? emailValido(contato) : null; const fone = email ? null : telefone(contato);
      if (!email && !fone) return json(400, { mensagem: "Digite o celular com DDD ou o e-mail." });
      const linha = email
        ? { loja: LOJA, canal: "email", destinatario: await destinoEmail(email), email_mascara: mascarar(email), telefone_final: null }
        : { loja: LOJA, canal: "whatsapp", destinatario: await destino(fone!), telefone_final: fone!.slice(-4), email_mascara: null };
      const { error } = await admin.from("whatsapp_saidas").upsert({ ...linha, motivo: texto(d.motivo, 120) || `Incluído por ${op.nome}` }, { onConflict: "loja,destinatario" });
      if (error) throw error;
      return json(200, { ok: true });
    }
    if (corpo.acao === "saidas_listar") {
      const { data, error } = await admin.from("whatsapp_saidas").select("canal, telefone_final, email_mascara, motivo, criado_em").eq("loja", LOJA).order("criado_em", { ascending: false }).limit(200);
      if (error) throw error;
      return json(200, { dados: data ?? [] });
    }
    return json(400, { mensagem: "Ação desconhecida." });
  } catch (e) {
    console.warn("whatsapp-g360", String((e as Error)?.message ?? "").slice(0, 120));
    return json(503, { mensagem: "Não foi possível concluir agora. Tente de novo em instantes." });
  }
});
