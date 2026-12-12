/* =====================================================================
   avisos-equipe — e-mail para a equipe quando entra um cadastro novo ou um pedido novo no portal (09/12/2026).

   Disparo: gatilhos do banco (portal_cadastros e portal_eventos tipo "pedido") chamam esta função na hora,
   com o cabeçalho X-Aviso-Chave = chave "avisos_equipe" do Vault (conferida por avisos_equipe_confere).
   Corpo: {acao:"evento", tipo:"cadastro"|"pedido", id}. A função relê a linha com a chave de serviço
   (não confia no corpo), manda um e-mail por destinatário marcado e anota em portal_avisos_log
   (uma vez por cadastro/pedido; limite por cliente e por hora, para ninguém encher a caixa da equipe).

   Painel (POST com Origin do portal e token do operador do G360, permissão "remarketing"):
   - avisos_ler → {destinatarios:[{email, cadastro, pedido}], pronto, ultimos}
   - avisos_salvar {destinatarios} (até 10 e-mails)
   - avisos_teste → manda um e-mail de teste para cada destinatário

   E-mail pelo Resend (segredos EMAIL_ENDPOINT, EMAIL_CHAVE, os mesmos da ponte). Remetente: AVISOS_REMETENTE
   ou "Portal B2B <avisos@domínio do REMARKETING_REMETENTE>". O e-mail não leva senha, token nem pagamento.
   Endereços completos não vão para log. O e-mail da equipe leva o WhatsApp e o e-mail do cliente (pedido de 12/12/2026).
   ===================================================================== */
import { createClient } from "npm:@supabase/supabase-js@2.119.0";

function obrigatoria(nome: string): string {
  const v = Deno.env.get(nome)?.trim();
  if (!v || v === "<preencha>") throw new Error(`Configure ${nome}`);
  return v;
}
const segredo = (n: string) => { const v = Deno.env.get(n)?.trim() ?? ""; return v === "<preencha>" ? "" : v; };
const API = obrigatoria("G360_BASE_URL").replace(/\/$/, "");
const LOJA = obrigatoria("G360_LOJA");
if (!/^[a-f0-9]{16}$/.test(LOJA)) throw new Error("Configure G360_LOJA");
const ORIGENS = new Set(obrigatoria("PORTAL_ORIGENS").split(",").map((o) => o.trim()));
const PORTAL = [...ORIGENS].find((o) => o.startsWith("https://")) ?? "";
const admin = createClient(obrigatoria("SUPABASE_URL"), JSON.parse(obrigatoria("SUPABASE_SECRET_KEYS")).default as string, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});
const EMAIL_ENDPOINT = segredo("EMAIL_ENDPOINT");
const EMAIL_CHAVE = segredo("EMAIL_CHAVE");
const emailPronto = () => /^https:\/\/[^\s]+$/.test(EMAIL_ENDPOINT) && EMAIL_CHAVE.length >= 10;
const dominioMarketing = /@([a-z0-9.-]+\.[a-z]{2,})>?\s*$/i.exec(segredo("REMARKETING_REMETENTE"))?.[1] ?? "souzaribeiro.net";
const REMETENTE = segredo("AVISOS_REMETENTE") || `Portal B2B Souza Ribeiro <avisos@${dominioMarketing}>`;
const MAX_DEST = 10;
const MAX_POR_CLIENTE_HORA = 6; // pedidos avisados por cliente por hora
const MAX_POR_HORA = 60; // avisos no total por hora

const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const emailValido = (v: unknown) => { const e = texto(v, 160).toLowerCase(); return /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(e) ? e : null; };
const esc = (t: unknown) => String(t ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] as string);
const brl = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "—"; };
const quando = (iso: unknown) => { try { return new Date(String(iso)).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }); } catch { return ""; } };
const doc = (v: unknown) => {
  const d = String(v ?? "").replace(/\D/g, "");
  if (d.length === 14) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  if (d.length === 11) return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`; // CPF: só o meio
  return "";
};

/** WhatsApp/telefone do Brasil para mostrar e para o link wa.me (12/12/2026). */
const fone = (v: unknown) => {
  let d = String(v ?? "").replace(/\D/g, "");
  if (d.startsWith("55") && d.length >= 12) d = d.slice(2);
  if (d.length !== 10 && d.length !== 11) return null;
  const txt = d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return { txt, link: `https://wa.me/55${d}` };
};
const botaoWhats = (f: { txt: string; link: string } | null) => f ? `<p style="margin:16px 0 0"><a href="${esc(f.link)}" style="background:#25d366;color:#fff;text-decoration:none;font-weight:700;padding:10px 18px;border-radius:10px;display:inline-block">💬 Chamar no WhatsApp ${esc(f.txt)}</a></p>` : "";

type Dest = { email: string; cadastro: boolean; pedido: boolean };
async function lerDestinatarios(): Promise<Dest[]> {
  const { data, error } = await admin.from("portal_avisos").select("destinatarios").eq("loja", LOJA).maybeSingle();
  if (error) throw error;
  return (Array.isArray(data?.destinatarios) ? data.destinatarios : []).map((d: Record<string, unknown>) => ({ email: emailValido(d?.email) ?? "", cadastro: d?.cadastro === true, pedido: d?.pedido === true })).filter((d: Dest) => d.email);
}

async function anotar(tipo: string, ref: string, comprador: number | null, modo: string, detalhe: string): Promise<boolean> {
  const { error } = await admin.from("portal_avisos_log").insert({ loja: LOJA, tipo, ref, comprador_codigo: comprador, modo, detalhe: detalhe.slice(0, 300) });
  if (error) { if (error.code === "23505") return false; throw error; }
  return true;
}

function moldura(titulo: string, linhas: Array<[string, string]>, extra = "", botao = "Abrir o painel") {
  const tabela = linhas.filter(([, v]) => v).map(([k, v]) => `<tr><td style="padding:6px 12px 6px 0;color:#6b7a72;white-space:nowrap;vertical-align:top">${esc(k)}</td><td style="padding:6px 0"><b>${esc(v)}</b></td></tr>`).join("");
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#17242e">` +
    `<div style="background:#061505;padding:16px 20px;border-radius:14px 14px 0 0"><span style="color:#b2e04a;font-weight:800;font-size:18px">Souza Ribeiro</span><span style="color:#a9c19a;font-size:13px;margin-left:8px">Aviso do Portal B2B</span></div>` +
    `<div style="border:1px solid #e2e6e1;border-top:none;padding:20px;border-radius:0 0 14px 14px;font-size:15px;line-height:1.45">` +
    `<h2 style="margin:0 0 12px;font-size:18px">${esc(titulo)}</h2><table role="presentation" style="border-collapse:collapse;font-size:14px">${tabela}</table>${extra}` +
    (PORTAL ? `<p style="margin:20px 0 4px"><a href="${esc(`${PORTAL}/painel`)}" style="background:#b2e04a;color:#132c09;text-decoration:none;font-weight:700;padding:11px 20px;border-radius:10px;display:inline-block">${esc(botao)}</a></p>` : "") +
    `<p style="font-size:12px;color:#6b7a72;margin-top:18px">Você recebe este aviso porque está na lista "Avisos para a equipe" do painel do portal (aba Remarketing).</p></div></div>`;
  const txt = `${titulo}\n\n${linhas.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${PORTAL ? `Painel: ${PORTAL}/painel` : ""}`;
  return { html, txt };
}

async function enviar(para: string, assunto: string, html: string, txt: string): Promise<{ ok: boolean; detalhe: string }> {
  try {
    const r = await fetch(EMAIL_ENDPOINT, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${EMAIL_CHAVE}` },
      body: JSON.stringify({ from: REMETENTE, to: [para], subject: assunto.slice(0, 150), html, text: txt }), redirect: "error", signal: AbortSignal.timeout(15_000),
    });
    const j = await r.json().catch(() => null);
    const nome = !r.ok && typeof j?.name === "string" && /^[a-z_]{1,60}$/.test(j.name) ? ` ${j.name}` : "";
    return { ok: r.ok, detalhe: r.ok ? "ok" : `Resend recusou (${r.status}${nome})` };
  } catch (e) { return { ok: false, detalhe: `Sem resposta do Resend (${(e as Error)?.name ?? "erro"})` }; }
}

async function mandarParaTodos(lista: string[], assunto: string, html: string, txt: string) {
  let ok = 0; const falhas: string[] = [];
  for (const para of lista) {
    const r = await enviar(para, assunto, html, txt);
    if (r.ok) ok++; else falhas.push(r.detalhe);
    await new Promise((s) => setTimeout(s, 300));
  }
  return { ok, falhas };
}

/* ---------- evento vindo do banco ---------- */
async function evento(tipo: string, id: string) {
  if (!emailPronto()) return "sem e-mail configurado";
  const dest = (await lerDestinatarios()).filter((d) => (tipo === "cadastro" ? d.cadastro : d.pedido)).map((d) => d.email);
  const umaHora = new Date(Date.now() - 3600_000).toISOString();
  const { count: naHora } = await admin.from("portal_avisos_log").select("id", { count: "exact", head: true }).eq("loja", LOJA).gte("criado_em", umaHora);

  if (tipo === "cadastro") {
    if (!/^[0-9a-f-]{36}$/.test(id)) return "id inválido";
    // O cadastro automático leva alguns segundos (ficha no G360, acesso, senha). O aviso espera ele terminar
    // (até 60 s) para não dizer "pendente" de quem já foi aprovado sozinho (12/12/2026).
    const ler = () => admin.from("portal_cadastros").select("id, razao_social, fantasia, documento, responsavel, cidade, uf, segmento, origem, status, criado_por, vendedor, criado_em, auto_status, auto_obs, codigo_g360, whats, telefone, email").eq("loja", LOJA).eq("id", id).maybeSingle();
    let { data: c, error } = await ler();
    if (error) throw error;
    if (!c) return "cadastro não encontrado";
    const ate = Date.now() + 60_000;
    while (c && c.status === "pendente" && c.criado_por !== "equipe" && (!c.auto_status || c.auto_status === "processando") && Date.now() < ate) {
      await new Promise((r) => setTimeout(r, 3000));
      const n = await ler(); if (n.error) break;
      // Apagado no meio do caminho: CNPJ/CPF inválido (a tela pediu para corrigir). Não avisa a equipe.
      if (!n.data) return "cadastro apagado (documento inválido)";
      c = n.data;
    }
    const ref = `cad:${c.id}`;
    if (!dest.length) { await anotar("cadastro", ref, null, "sem_destinatario", "Ninguém marcado para receber."); return "sem destinatário"; }
    if ((naHora ?? 0) >= MAX_POR_HORA) { await anotar("cadastro", ref, null, "limite", "Limite de avisos por hora."); return "limite"; }
    if (!(await anotar("cadastro", ref, null, "enviado", `Para ${dest.length} pessoa(s).`))) return "já avisado";
    const empresa = texto(c.fantasia || c.razao_social, 120) || "Empresa sem nome";
    const situ = c.status === "aprovado" ? (c.auto_status === "criado" ? `Aprovado automaticamente: já pode comprar${c.codigo_g360 ? ` (ficha ${c.codigo_g360} no G360)` : ""}` : "Aprovado")
      : c.status === "pendente" ? `Pendente: precisa aprovar no painel${c.auto_obs ? `. ${texto(c.auto_obs, 220)}` : ""}` : texto(c.status, 30);
    const { html, txt } = moldura(`🆕 Novo cadastro: ${empresa}`, [
      ["Empresa", texto(c.razao_social, 160)], ["Nome fantasia", c.fantasia && c.fantasia !== c.razao_social ? texto(c.fantasia, 120) : ""],
      ["CNPJ/CPF", doc(c.documento)], ["Responsável", texto(c.responsavel, 80)], ["Cidade", [texto(c.cidade, 60), texto(c.uf, 2)].filter(Boolean).join(" - ")],
      ["WhatsApp", fone(c.whats)?.txt ?? texto(c.whats, 30)], ["Telefone", fone(c.telefone) && fone(c.telefone)?.txt !== fone(c.whats)?.txt ? fone(c.telefone)!.txt : ""],
      ["E-mail", emailValido(c.email) ?? ""],
      ["Segmento", texto(c.segmento, 60)], ["Como conheceu", texto(c.origem, 60)], ["Situação", situ],
      ["Feito por", c.criado_por && c.criado_por !== "portal" ? (c.criado_por === "equipe" ? "A equipe, pelo painel" : texto(c.criado_por, 60)) : "O próprio cliente, pelo portal"], ["Quando", quando(c.criado_em)],
    ], botaoWhats(fone(c.whats) ?? fone(c.telefone)), c.status === "pendente" ? "Aprovar no painel" : "Abrir o painel");
    const r = await mandarParaTodos(dest, `🆕 Novo cadastro no portal: ${empresa}`, html, txt);
    if (r.falhas.length) await admin.from("portal_avisos_log").update({ modo: r.ok ? "enviado" : "erro", detalhe: `${r.ok} ok, ${r.falhas.length} com erro: ${r.falhas[0]}`.slice(0, 300) }).eq("loja", LOJA).eq("tipo", "cadastro").eq("ref", ref);
    return `cadastro: ${r.ok} enviado(s)`;
  }

  if (tipo === "pedido") {
    if (!/^[0-9]{1,18}$/.test(id)) return "id inválido";
    const { data: e, error } = await admin.from("portal_eventos").select("id, comprador_codigo, pedido_id, pedido_numero, valor, itens, aparelho, app, criado_em").eq("loja", LOJA).eq("id", id).eq("tipo", "pedido").maybeSingle();
    if (error) throw error;
    if (!e) return "pedido não encontrado";
    const cod = Number(e.comprador_codigo) || null;
    const ref = Number(e.pedido_id) > 0 ? `ped:${e.pedido_id}` : `ev:${e.id}`;
    if (!dest.length) { await anotar("pedido", ref, cod, "sem_destinatario", "Ninguém marcado para receber."); return "sem destinatário"; }
    const { count: doCliente } = cod ? await admin.from("portal_avisos_log").select("id", { count: "exact", head: true }).eq("loja", LOJA).eq("comprador_codigo", cod).gte("criado_em", umaHora) : { count: 0 };
    if ((naHora ?? 0) >= MAX_POR_HORA || (doCliente ?? 0) >= MAX_POR_CLIENTE_HORA) { await anotar("pedido", ref, cod, "limite", "Limite de avisos por hora."); return "limite"; }
    if (!(await anotar("pedido", ref, cod, "enviado", `Para ${dest.length} pessoa(s).`))) return "já avisado";
    let cliente = ""; let cidade = ""; let whats: ReturnType<typeof fone> = null; let email = "";
    if (cod) {
      const { data: c } = await admin.from("portal_cadastros").select("razao_social, fantasia, cidade, uf, whats, telefone, email").eq("loja", LOJA).eq("codigo_g360", cod).order("criado_em", { ascending: false }).limit(1).maybeSingle();
      if (c) { cliente = texto(c.fantasia || c.razao_social, 120); cidade = [texto(c.cidade, 60), texto(c.uf, 2)].filter(Boolean).join(" - "); whats = fone(c.whats) ?? fone(c.telefone); email = emailValido(c.email) ?? ""; }
      if (!cliente) { const { data: a } = await admin.from("portal_acessos").select("nome").eq("loja", LOJA).eq("comprador_codigo", cod).maybeSingle(); cliente = texto(a?.nome, 120); }
    }
    cliente = cliente || (cod ? `Cliente ${cod}` : "Cliente");
    const itens = (Array.isArray(e.itens) ? e.itens : []) as Array<Record<string, unknown>>;
    const lista = itens.slice(0, 15).map((i) => `<tr><td style="padding:5px 10px 5px 0;border-top:1px solid #eef1ed">${esc(texto(String(i.quantidade ?? ""), 12).replace(".", ","))}</td><td style="padding:5px 10px 5px 0;border-top:1px solid #eef1ed">${esc(texto(i.nome, 120))}</td><td style="padding:5px 0;border-top:1px solid #eef1ed;text-align:right;white-space:nowrap">${Number.isFinite(Number(i.total)) ? esc(brl(i.total)) : ""}</td></tr>`).join("");
    const extra = itens.length ? `<h3 style="margin:18px 0 6px;font-size:15px">Itens (${itens.length})</h3><table role="presentation" style="width:100%;border-collapse:collapse;font-size:13px">${lista}</table>${itens.length > 15 ? `<p style="font-size:12px;color:#6b7a72">e mais ${itens.length - 15} item(ns) no painel.</p>` : ""}` : "";
    const { html, txt } = moldura(`🛒 Novo pedido: ${cliente}`, [
      ["Cliente", cliente], ["Código no G360", cod ? String(cod) : ""], ["Cidade", cidade], ["WhatsApp", whats?.txt ?? ""], ["E-mail", email], ["Pedido", e.pedido_numero ? `nº ${texto(e.pedido_numero, 20)}` : ""],
      ["Valor", e.valor != null ? brl(e.valor) : ""], ["Feito pelo", `${texto(e.aparelho, 20) || "portal"}${e.app ? " (app instalado)" : ""}`], ["Quando", quando(e.criado_em)],
    ], botaoWhats(whats) + extra);
    const r = await mandarParaTodos(dest, `🛒 Novo pedido no portal: ${cliente}${e.valor != null ? ` · ${brl(e.valor)}` : ""}`, html, txt);
    if (r.falhas.length) await admin.from("portal_avisos_log").update({ modo: r.ok ? "enviado" : "erro", detalhe: `${r.ok} ok, ${r.falhas.length} com erro: ${r.falhas[0]}`.slice(0, 300) }).eq("loja", LOJA).eq("tipo", "pedido").eq("ref", ref);
    return `pedido: ${r.ok} enviado(s)`;
  }
  return "tipo desconhecido";
}

/* ---------- operador do G360 (mesma regra da função do remarketing) ---------- */
async function resumo(t: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))), (b) => b.toString(16).padStart(2, "0")).join("");
}
const conferidos = new Map<string, { ate: number; nome: string; codigo: number; usuario: string }>();
async function operador(token: string) {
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
async function podeRemarketing(op: { codigo: number; usuario: string; nome: string }) {
  await admin.from("painel_operadores").upsert({ loja: LOJA, codigo: op.codigo, usuario: op.usuario, nome: op.nome, visto_em: new Date().toISOString() }, { onConflict: "loja,codigo" });
  const { data, error } = await admin.rpc("painel_permissoes_efetivas", { p_loja: LOJA, p_codigo: op.codigo });
  if (error) throw error;
  return Array.isArray(data) && data.includes("remarketing");
}
const mascarar = (email: string) => { const [u, d] = email.split("@"); return `${u.slice(0, 2)}***@${d}`; };

Deno.serve(async (req) => {
  // Disparo do banco.
  const chave = req.headers.get("X-Aviso-Chave") ?? "";
  if (chave) {
    if (req.method !== "POST") return new Response(null, { status: 403 });
    const { data: ok } = await admin.rpc("avisos_equipe_confere", { p_chave: chave });
    if (ok !== true) return new Response(null, { status: 403 });
    try {
      const b = JSON.parse((await req.text()).slice(0, 2000));
      if (b?.loja !== LOJA) return Response.json({ dados: "outra loja" });
      // Responde na hora e termina por trás (o cadastro pode levar até 60 s para ficar pronto).
      const tarefa = evento(String(b?.tipo ?? ""), String(b?.id ?? "")).catch((e) => console.warn("avisos-equipe evento", String((e as Error)?.message ?? "").slice(0, 120)));
      const rt = (globalThis as { EdgeRuntime?: { waitUntil: (p: Promise<unknown>) => void } }).EdgeRuntime;
      if (rt?.waitUntil) { rt.waitUntil(tarefa); return Response.json({ dados: "recebido" }, { status: 202 }); }
      return Response.json({ dados: await tarefa });
    } catch (e) {
      console.warn("avisos-equipe evento", String((e as Error)?.message ?? "").slice(0, 120));
      return Response.json({ mensagem: "Falhou." }, { status: 500 });
    }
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
  try { const t = await req.text(); if (t.length > 10_000) return json(413, { mensagem: "Pedido grande demais." }); corpo = JSON.parse(t); }
  catch { return json(400, { mensagem: "Pedido inválido." }); }

  try {
    const op = await operador(typeof corpo.token === "string" ? corpo.token : "");
    if (!op) return json(401, { mensagem: "Sua sessão do painel terminou. Entre novamente." });
    if (!(await podeRemarketing(op))) return json(403, { mensagem: "Você não tem acesso a esta área. Peça a um gestor para liberar o Remarketing em Permissões." });
    const d = (corpo.dados ?? {}) as Record<string, unknown>;

    if (corpo.acao === "avisos_ler") {
      const destinatarios = await lerDestinatarios();
      const { data: ult } = await admin.from("portal_avisos_log").select("tipo, modo, detalhe, criado_em").eq("loja", LOJA).order("criado_em", { ascending: false }).limit(15);
      return json(200, { dados: { destinatarios, pronto: emailPronto(), remetente: REMETENTE, ultimos: ult ?? [] } });
    }
    if (corpo.acao === "avisos_salvar") {
      const ent = Array.isArray(d.destinatarios) ? d.destinatarios as Array<Record<string, unknown>> : null;
      if (!ent) return json(400, { mensagem: "Lista inválida. Recarregue a página." });
      if (ent.length > MAX_DEST) return json(400, { mensagem: `No máximo ${MAX_DEST} e-mails.` });
      const lista: Dest[] = []; const vistos = new Set<string>();
      for (const [i, x] of ent.entries()) {
        const email = emailValido(x?.email);
        if (!email) return json(400, { mensagem: `O e-mail da linha ${i + 1} não é válido.`, linha: i });
        if (vistos.has(email)) return json(400, { mensagem: `O e-mail da linha ${i + 1} está repetido.`, linha: i });
        vistos.add(email);
        lista.push({ email, cadastro: x?.cadastro === true, pedido: x?.pedido === true });
      }
      const { error } = await admin.from("portal_avisos").upsert({ loja: LOJA, destinatarios: lista, atualizado_em: new Date().toISOString(), atualizado_por: op.nome }, { onConflict: "loja" });
      if (error) throw error;
      return json(200, { dados: { destinatarios: lista } });
    }
    if (corpo.acao === "avisos_teste") {
      if (!emailPronto()) return json(400, { mensagem: "O envio de e-mail (Resend) não está configurado nos segredos." });
      const dest = (await lerDestinatarios()).map((x) => x.email);
      if (!dest.length) return json(400, { mensagem: "Adicione um e-mail e salve antes de mandar o teste." });
      const { count } = await admin.from("portal_avisos_log").select("id", { count: "exact", head: true }).eq("loja", LOJA).eq("tipo", "teste").gte("criado_em", new Date(Date.now() - 3600_000).toISOString());
      if ((count ?? 0) >= 5) return json(429, { mensagem: "Muitos testes nesta hora. Tente mais tarde." });
      const { html, txt } = moldura("✅ Teste dos avisos do portal", [["Pedido por", op.nome], ["Quando", quando(new Date().toISOString())]],
        `<p style="margin-top:14px">Se este e-mail chegou, os avisos de cadastro novo e pedido novo vão chegar aqui também. Se caiu no spam, marque como "não é spam".</p>`);
      const r = await mandarParaTodos(dest, "✅ Teste: avisos do Portal B2B", html, txt);
      await anotar("teste", `t:${Date.now()}`, null, r.ok ? "enviado" : "erro", `${r.ok} ok${r.falhas.length ? `, ${r.falhas.length} com erro: ${r.falhas[0]}` : ""}. Pedido por ${op.nome}.`);
      if (!r.ok) return json(502, { mensagem: `Não saiu: ${r.falhas[0] ?? "erro"}.` });
      return json(200, { mensagem: `Teste enviado para ${dest.map(mascarar).join(", ")}. Confira a caixa de entrada (e o spam).` });
    }
    return json(400, { mensagem: "Ação desconhecida." });
  } catch (e) {
    console.warn("avisos-equipe", String((e as Error)?.message ?? "").slice(0, 120));
    return json(503, { mensagem: "Não foi possível concluir agora. Tente de novo em instantes." });
  }
});
