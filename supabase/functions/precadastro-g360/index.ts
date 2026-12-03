/* =====================================================================
   Função precadastro-g360: pré-cadastro em lote do portal (decisão da Souza Ribeiro em 27/11/2026),
   para a aba Clientes → Carteira do portal do painel, com o MESMO login do G360.

   O navegador manda o token do operador (op_...); a função confere o operador na própria API do G360
   (GET operadores/me), confere as permissões do painel dele (painel_permissoes_efetivas) e só então
   lê/grava com a chave secreta, sempre recortada pela loja. Vendedor só vê os clientes da carteira dele. Os preços NÃO são gravados aqui: o painel grava cada
   um no G360 com o login do operador e esta função só guarda o andamento.

   Tabelas: portal_pre_cadastro, portal_pre_congelados, minha_lista, view portal_pre_resumo e
   portal_config.pre_conferir_contato. Segredos: os mesmos da painel-g360.
   Nada do token é registrado em log.
   ===================================================================== */
import { createClient } from "npm:@supabase/supabase-js@2.119.0";

function obrigatoria(nome: string): string {
  const v = Deno.env.get(nome)?.trim();
  if (!v || v === "<preencha>") throw new Error(`Configure ${nome}`);
  return v;
}
const api = new URL(obrigatoria("G360_BASE_URL"));
const loja = obrigatoria("G360_LOJA");
if (!/^[a-f0-9]{16}$/.test(loja)) throw new Error("Configure G360_LOJA");
const origens = new Set(obrigatoria("PORTAL_ORIGENS").split(",").map((o) => o.trim()));
const chave = JSON.parse(obrigatoria("SUPABASE_SECRET_KEYS")).default as string;
const admin = createClient(obrigatoria("SUPABASE_URL"), chave, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});

const tokenOperador = /^op_[A-Za-z0-9_-]{43}$/;
const CONFERENCIA_MS = 60_000;

async function resumo(t: string): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))), (b) => b.toString(16).padStart(2, "0")).join("");
}

type Operador = { ate: number; codigo: number; vendedores: string[]; codigos: number[]; carteira: { codigo: number; nome: string }[] };
const operadores = new Map<string, Operador>();
const normal = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
/** Operador do token (GET operadores/me): o código e os vendedores da carteira dele no G360.
 *  null = sessão encerrada; lança se a API não respondeu. O código vem sempre desta resposta, nunca do navegador. */
async function operador(token: string): Promise<Operador | null> {
  const h = await resumo(token);
  const c = operadores.get(h);
  if (c && c.ate > Date.now()) return c;
  const r = await fetch(`${api.href.replace(/\/$/, "")}/b2b/v1/lojas/${loja}/operadores/me`, {
    headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(10_000),
  });
  if (r.status === 401) { operadores.delete(h); await r.body?.cancel(); return null; }
  if (!r.ok) { await r.body?.cancel(); throw new Error(`api ${r.status}`); }
  const d = (await r.json())?.dados;
  if (!Number.isSafeInteger(d?.operador?.codigo)) throw new Error("me sem operador");
  let carteira = (Array.isArray(d?.carteira?.vendedores) ? d.carteira.vendedores : [])
    .map((x: { codigo?: unknown; nome?: unknown }) => ({ codigo: Number(x?.codigo), nome: String(x?.nome ?? "").trim().slice(0, 80) }))
    .filter((x: { codigo: number }) => Number.isSafeInteger(x.codigo) && x.codigo > 0) as { codigo: number; nome: string }[];
  // "Vendedores que vê" do painel (03/12/2026): só restringe. Carteira restrita no G360 → os dois; sem restrição → a lista.
  const { data: perm, error: ep } = await admin.rpc("painel_vendedores_permitidos", { p_loja: loja, p_codigo: d.operador.codigo });
  if (ep) throw ep;
  if (Array.isArray(perm) && perm.length) {
    const ok = new Set(perm.map(Number));
    if (d?.carteira?.restrita === true) carteira = carteira.filter((x) => ok.has(x.codigo));
    else {
      const { data: nomes } = await admin.from("portal_cliente_vendedor").select("vendedor_codigo, vendedor_nome").eq("loja", loja).in("vendedor_codigo", [...ok]).limit(2000);
      carteira = [...ok].map((cod) => ({ codigo: cod, nome: String(carteira.find((x) => x.codigo === cod)?.nome || (nomes ?? []).find((x) => Number(x.vendedor_codigo) === cod)?.vendedor_nome || `Vendedor ${cod}`).trim().slice(0, 80) }));
    }
  }
  const vendedores = carteira.map((x) => normal(x.nome)).filter(Boolean);
  const codigos = carteira.map((x) => x.codigo);
  const v = { ate: Date.now() + CONFERENCIA_MS, codigo: d.operador.codigo as number, vendedores, codigos, carteira };
  operadores.set(h, v);
  if (operadores.size > 500) for (const [k, x] of operadores) if (x.ate < Date.now()) operadores.delete(k);
  return v;
}

/* Quem pode o quê (permissões do painel, conferidas aqui e não só escondendo abas):
   - ver a carteira e os preços de um cliente: aba Clientes ("cli"); quem não é administrador do painel
     ("permissoes") só vê os clientes cujo vendedor do cadastro no G360 é um dos vendedores ligados a ele
     (GET operadores/me -> carteira.vendedores; vendedor do cliente em portal_cliente_vendedor);
   - "Sou o vendedor deste cliente": o vendedor se marca nos clientes SEM vendedor (pre_assumir); trocar o
     vendedor de um cliente que já tem um é só do administrador (pre_vendedor_definir). Fica no histórico;
   - importar o lote, mudar a configuração e congelar o lote no G360: só o administrador do painel;
   - atualizar um congelado: Preços congelados ("cong"); margem dos congelados: Margens ("mrg") ou "cong". */
const SO_ADMIN = new Set(["pre_ficha_certa", "pre_limite_definir", "pre_vencido_liberar", "pre_vendedor_definir", "pre_config_salvar", "pre_importar_clientes", "pre_importar_itens", "pre_congelados_pendentes", "pre_congelados_produtos", "pre_congelados_marcar"]);
const PRECISA: Record<string, string[]> = {
  pre_config_ler: ["cli"], pre_listar: ["cli"], pre_assumir: ["cli", "visita"], pre_preparar: ["cli", "visita"], pre_congelados_cliente: ["cli", "cong"],
  pre_congelado_atualizar: ["cong", "visita"], pre_congelados_gravados: ["mrg", "cong"],
};

/** Vendedor de cada cliente no portal (portal_cliente_vendedor): começou com o do cadastro no G360 e o
 *  vendedor se marca nos que estão sem. Cliente fora da tabela (ou com 0) = sem vendedor. */
async function vendedoresDosClientes(codigos: number[]): Promise<Map<number, { codigo: number; nome: string | null }>> {
  const m = new Map<number, { codigo: number; nome: string | null }>();
  const cods = [...new Set(codigos.filter((c) => Number.isSafeInteger(c) && c > 0))];
  for (let i = 0; i < cods.length; i += 300) {
    const { data, error } = await admin.from("portal_cliente_vendedor").select("comprador_codigo, vendedor_codigo, vendedor_nome").eq("loja", loja).in("comprador_codigo", cods.slice(i, i + 300));
    if (error) throw error;
    for (const r of data ?? []) m.set(Number(r.comprador_codigo), { codigo: Number(r.vendedor_codigo), nome: r.vendedor_nome ?? null });
  }
  return m;
}
async function vendedorNoG360(codigos: number[]): Promise<Map<number, number>> {
  const m = await vendedoresDosClientes(codigos);
  return new Map([...m].map(([k, v]) => [k, v.codigo]));
}


const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

async function executar(acao: string, d: Record<string, unknown>, op: Operador, admin_: boolean, token: string): Promise<[number, unknown]> {
  if (acao === "pre_config_ler") {
    const { data, error } = await admin.from("portal_config").select("pre_conferir_contato").eq("loja", loja).maybeSingle();
    if (error) throw error;
    return [200, { dados: { pre_conferir_contato: data?.pre_conferir_contato === true } }];
  }
  if (acao === "pre_config_salvar") {
    const { data, error } = await admin.from("portal_config").upsert({ loja, pre_conferir_contato: d.pre_conferir_contato === true, atualizado_em: new Date().toISOString() }, { onConflict: "loja" }).select("pre_conferir_contato");
    if (error) throw error;
    return [200, { dados: { pre_conferir_contato: data?.[0]?.pre_conferir_contato === true } }];
  }
  /* ---------- Pré-cadastro em lote (27/11/2026) ----------
     A equipe importa no painel os arquivos do lote (clientes + Minha Lista e preços a congelar).
     Os preços são gravados no G360 pelo próprio painel (login do operador), item por item; aqui só fica o andamento. */
  if (acao === "pre_importar_clientes") {
    const lote = texto(d.lote, 60);
    const lista = Array.isArray(d.clientes) ? d.clientes.slice(0, 1000) as Array<Record<string, unknown>> : [];
    if (!lote || !lista.length) return [400, { mensagem: "Nada para importar." }];
    const linhas = [];
    for (const c of lista) {
      const codigo = Number(c.codigo); const documento = texto(c.documento, 20).toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (!Number.isSafeInteger(codigo) || codigo <= 0 || !/^[A-Z0-9]{11,14}$/.test(documento)) return [400, { mensagem: `Cliente inválido no arquivo (código ${texto(c.codigo, 12) || "?"}).` }];
      const ultima = texto(c.ultima_compra, 10);
      linhas.push({ loja, comprador_codigo: codigo, documento, nome: texto(c.nome, 120) || `Cliente ${codigo}`, cidade: texto(c.cidade, 60) || null, bairro: texto(c.bairro, 60) || null,
        vendedores: texto(c.vendedores, 120) || null, ultima_compra: /^\d{4}-\d{2}-\d{2}$/.test(ultima) ? ultima : null,
        itens_lista: Math.max(0, Math.trunc(Number(c.itens_lista) || 0)), itens_congelados: Math.max(0, Math.trunc(Number(c.itens_congelados) || 0)), lote,
        curva: ["A", "B", "C"].includes(texto(c.curva, 1).toUpperCase()) ? texto(c.curva, 1).toUpperCase() : null,
        faturamento: Number.isFinite(Number(c.faturamento)) && Number(c.faturamento) >= 0 ? Math.round(Number(c.faturamento) * 100) / 100 : null });
    }
    // Exportação de clientes do G360 (03/12/2026): só entram os novos; quem já está na carteira não muda.
    if (d.so_novos === true) {
      // Documento que já está na carteira com OUTRO código fica de fora: senão o cliente que hoje entra direto
      // passaria a ter duas fichas na carteira e cairia para a equipe no cadastro.
      const docs = [...new Set(linhas.map((l) => l.documento))];
      const jaTem = new Map<string, number>();
      for (let i = 0; i < docs.length; i += 300) {
        const { data, error } = await admin.from("portal_pre_cadastro").select("documento, comprador_codigo").eq("loja", loja).in("documento", docs.slice(i, i + 300));
        if (error) throw error;
        for (const r of data ?? []) jaTem.set(String(r.documento), Number(r.comprador_codigo));
      }
      const entram = linhas.filter((l) => !jaTem.has(l.documento) || jaTem.get(l.documento) === l.comprador_codigo);
      const outraFicha = linhas.length - entram.length;
      if (!entram.length) return [200, { gravados: linhas.length, novos: 0, outra_ficha: outraFicha }];
      const { data: novos, error } = await admin.from("portal_pre_cadastro").upsert(entram, { onConflict: "loja,comprador_codigo", ignoreDuplicates: true }).select("comprador_codigo");
      if (error) throw error;
      return [200, { gravados: linhas.length, novos: novos?.length ?? 0, outra_ficha: outraFicha }];
    }
    // Reimportar o mesmo cliente atualiza os dados, mas não apaga o andamento (acesso e senha).
    const { error } = await admin.from("portal_pre_cadastro").upsert(linhas, { onConflict: "loja,comprador_codigo" });
    if (error) throw error;
    return [200, { gravados: linhas.length }];
  }
  if (acao === "pre_importar_itens") {
    const inicio = texto(d.inicio, 10); const fim = texto(d.fim, 10);
    const lista = Array.isArray(d.itens) ? d.itens.slice(0, 1500) as Array<Record<string, unknown>> : [];
    if (!lista.length) return [400, { mensagem: "Nada para importar." }];
    const data = /^\d{4}-\d{2}-\d{2}$/;
    const valorOk = /^(?:0|[1-9][0-9]{0,10})(?:\.[0-9]{1,7})?$/;
    const naLista = new Map<string, { loja: string; comprador_codigo: number; produto_id: number }>();
    const congelar = new Map<string, Record<string, unknown>>();
    for (const i of lista) {
      const comprador = Number(i.codigo); const produto = Number(i.produto_id);
      if (!Number.isSafeInteger(comprador) || comprador <= 0 || !Number.isSafeInteger(produto) || produto <= 0) continue;
      const k = `${comprador}|${produto}`;
      naLista.set(k, { loja, comprador_codigo: comprador, produto_id: produto });
      if (i.congelar === true) {
        const valor = texto(i.valor, 20);
        if (!valorOk.test(valor) || /^0(?:\.0+)?$/.test(valor) || !data.test(inicio) || !data.test(fim) || fim < inicio) continue;
        const dv = texto(i.data, 10);
        congelar.set(k, { loja, comprador_codigo: comprador, produto_id: produto, sku: texto(i.sku, 30) || String(produto), unidade_venda: texto(i.unidade, 6).toUpperCase() || "UN",
          valor, inicio, fim, nf_origem: texto(i.nf, 20) || null, data_venda: data.test(dv) ? dv : null });
      }
    }
    if (naLista.size) {
      const { error } = await admin.from("minha_lista").upsert([...naLista.values()], { onConflict: "loja,comprador_codigo,produto_id", ignoreDuplicates: true });
      if (error) throw error;
    }
    if (congelar.size) {
      // ignoreDuplicates: reimportar não volta para "pendente" o que já foi gravado no G360.
      const { error } = await admin.from("portal_pre_congelados").upsert([...congelar.values()], { onConflict: "loja,comprador_codigo,produto_id", ignoreDuplicates: true });
      if (error) throw error;
    }
    return [200, { lista: naLista.size, congelados: congelar.size }];
  }
  if (acao === "pre_listar") {
    const linhas: Record<string, unknown>[] = [];
    for (let de = 0; de < 20000; de += 1000) {
      const { data, error } = await admin.from("portal_pre_resumo").select("*").eq("loja", loja).order("nome").range(de, de + 999);
      if (error) throw error;
      linhas.push(...(data ?? []));
      if ((data ?? []).length < 1000) break;
    }
    const { data: peds } = await admin.from("portal_eventos").select("comprador_codigo, valor").eq("loja", loja).eq("tipo", "pedido").limit(20000);
    const porCod = new Map<number, { pedidos: number; valor: number }>();
    for (const p of peds ?? []) { const c = Number(p.comprador_codigo); const r = porCod.get(c) ?? { pedidos: 0, valor: 0 }; r.pedidos++; r.valor = Math.round((r.valor + Number(p.valor || 0)) * 100) / 100; porCod.set(c, r); }
    const vend = await vendedoresDosClientes(linhas.map((l) => Number(l.comprador_codigo)));
    const vendDe = (l: Record<string, unknown>) => vend.get(Number(l.comprador_codigo)) ?? { codigo: 0, nome: null };
    const comVendedor = (l: Record<string, unknown>) => { const v = vendDe(l); return { ...l, vendedor_codigo: v.codigo || null, vendedor_nome: v.codigo ? v.nome : null }; };
    // Crédito do portal: limite (próprio ou o padrão) e o em aberto copiado do Contas a Receber do G360.
    const cods = linhas.map((l) => Number(l.comprador_codigo));
    const lim = new Map<number, number>(); const abe = new Map<number, { em_aberto: number; vencido: number }>(); const lib = new Set<number>();
    for (let i = 0; i < cods.length; i += 300) {
      const parte = cods.slice(i, i + 300);
      const [{ data: ls, error: e1 }, { data: as, error: e2 }, { data: lbs, error: e3 }] = await Promise.all([
        admin.from("portal_credito_limite").select("comprador_codigo, limite").eq("loja", loja).in("comprador_codigo", parte),
        admin.from("portal_credito_aberto").select("comprador_codigo, em_aberto, vencido").eq("loja", loja).in("comprador_codigo", parte),
        admin.from("portal_credito_liberacao").select("comprador_codigo").eq("loja", loja).in("comprador_codigo", parte),
      ]);
      if (e1) throw e1; if (e2) throw e2; if (e3) throw e3;
      for (const x of lbs ?? []) lib.add(Number(x.comprador_codigo));
      for (const x of ls ?? []) lim.set(Number(x.comprador_codigo), Number(x.limite));
      for (const x of as ?? []) abe.set(Number(x.comprador_codigo), { em_aberto: Number(x.em_aberto), vencido: Number(x.vencido) });
    }
    const { data: cfgC } = await admin.from("portal_config").select("credito_limite_padrao, credito_sinc_em").eq("loja", loja).maybeSingle();
    const padrao = Number(cfgC?.credito_limite_padrao ?? 2500);
    const credito = (c: number) => ({ credito_limite: lim.get(c) ?? padrao, credito_limite_padrao: !lim.has(c), credito_em_aberto: abe.get(c)?.em_aberto ?? 0, credito_vencido: abe.get(c)?.vencido ?? 0, credito_vencido_liberado: lib.has(c) });
    const completa = (l: Record<string, unknown>) => ({ ...comVendedor(l), ...credito(Number(l.comprador_codigo)), tipo: String(l.documento ?? "").length === 11 ? "CPF" : "CNPJ", ...(porCod.get(Number(l.comprador_codigo)) ?? { pedidos: 0, valor: 0 }) });
    const credInfo = { padrao, sinc_em: cfgC?.credito_sinc_em ?? null };
    if (admin_) return [200, { dados: linhas.map(completa), recorte: null, credito: credInfo }];
    // Vendedor: os clientes dele, completos; os sem vendedor só com o que precisa para achar e assumir.
    const meus = linhas.filter((l) => op.codigos.includes(vendDe(l).codigo));
    const sem = linhas.filter((l) => !vendDe(l).codigo).map((l) => ({ comprador_codigo: l.comprador_codigo, nome: l.nome, cidade: l.cidade ?? null, documento: l.documento, curva: l.curva ?? null }));
    return [200, { dados: meus.map(completa), sem_vendedor: sem, recorte: { vendedores: op.vendedores, carteira: op.carteira, total: linhas.length }, credito: credInfo }];
  }
  if (acao === "pre_assumir") {
    // "Sou o vendedor deste cliente": só cliente da carteira do portal que ainda está sem vendedor.
    const comprador = Number(d.comprador);
    if (!Number.isSafeInteger(comprador) || comprador <= 0) return [400, { mensagem: "Cliente inválido." }];
    if (!op.carteira.length) return [409, { mensagem: "Seu usuário não está ligado a nenhum vendedor no G360. Peça ao administrador para ligar o seu usuário ao seu vendedor no G360." }];
    const escolhido = d.vendedor === undefined || d.vendedor === null ? (op.carteira.length === 1 ? op.carteira[0].codigo : 0) : Number(d.vendedor);
    const v = op.carteira.find((x) => x.codigo === escolhido);
    if (!v) return [400, { mensagem: "Escolha qual dos seus vendedores fica com o cliente." }];
    const { data: cli, error: e0 } = await admin.from("portal_pre_cadastro").select("comprador_codigo").eq("loja", loja).eq("comprador_codigo", comprador).maybeSingle();
    if (e0) throw e0;
    if (!cli) return [404, { mensagem: "Este cliente não está na carteira do portal." }];
    const { data: r, error } = await admin.rpc("portal_assumir_cliente", { p_loja: loja, p_comprador: comprador, p_vendedor: v.codigo, p_nome: v.nome, p_por: op.codigo, p_como: "assumiu" });
    if (error) throw error;
    if (r === "outro") return [409, { mensagem: "Este cliente já tem vendedor. Para trocar, fale com o administrador do painel." }];
    return [200, { ok: true, vendedor: v }];
  }
  if (acao === "pre_limite_definir") {
    // Administrador define o limite de crédito do portal do cliente (null = volta para o padrão).
    const comprador = Number(d.comprador);
    if (!Number.isSafeInteger(comprador) || comprador <= 0) return [400, { mensagem: "Cliente inválido." }];
    if (d.limite === null || d.limite === "") {
      const { error } = await admin.from("portal_credito_limite").delete().eq("loja", loja).eq("comprador_codigo", comprador);
      if (error) throw error;
      return [200, { ok: true, limite: null }];
    }
    const limite = Number(String(d.limite).replace(",", "."));
    if (!(Number.isFinite(limite) && limite >= 0 && limite <= 10_000_000)) return [400, { mensagem: "Digite o limite em reais (por exemplo, 2500)." }];
    const { error } = await admin.from("portal_credito_limite").upsert({ loja, comprador_codigo: comprador, limite: Math.round(limite * 100) / 100, definido_por: op.codigo, atualizado_em: new Date().toISOString() }, { onConflict: "loja,comprador_codigo" });
    if (error) throw error;
    return [200, { ok: true, limite }];
  }
  if (acao === "pre_ficha_certa") {
    // CPF/CNPJ com mais de uma ficha na carteira (03/12/2026): o administrador marca a certa e as outras saem da
    // carteira do portal (com os preços delas ainda não gravados no G360). O G360 não muda: lá a equipe inativa as outras.
    const comprador = Number(d.comprador); const documento = texto(d.documento, 20).toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!Number.isSafeInteger(comprador) || comprador <= 0 || !/^[A-Z0-9]{11,14}$/.test(documento)) return [400, { mensagem: "Dados inválidos." }];
    const { data: fichas, error: e0 } = await admin.from("portal_pre_cadastro").select("comprador_codigo").eq("loja", loja).eq("documento", documento);
    if (e0) throw e0;
    const cods = (fichas ?? []).map((f) => Number(f.comprador_codigo));
    if (!cods.includes(comprador)) return [409, { mensagem: "Esta ficha não está mais na carteira com este documento. Atualize a tela." }];
    const outras = cods.filter((c) => c !== comprador);
    if (!outras.length) return [200, { ok: true, removidas: 0 }];
    const { error: e1 } = await admin.from("portal_pre_congelados").delete().eq("loja", loja).eq("situacao", "pendente").in("comprador_codigo", outras);
    if (e1) throw e1;
    const { error: e2 } = await admin.from("portal_pre_cadastro").delete().eq("loja", loja).eq("documento", documento).in("comprador_codigo", outras);
    if (e2) throw e2;
    return [200, { ok: true, removidas: outras.length }];
  }
  if (acao === "pre_vencido_liberar") {
    // Administrador libera (ou volta a travar) a compra a prazo mesmo com título vencido (03/12/2026). O limite continua.
    const comprador = Number(d.comprador);
    if (!Number.isSafeInteger(comprador) || comprador <= 0) return [400, { mensagem: "Cliente inválido." }];
    if (d.liberar === true) {
      const { error } = await admin.from("portal_credito_liberacao").upsert({ loja, comprador_codigo: comprador, liberado_por: op.codigo, liberado_em: new Date().toISOString() }, { onConflict: "loja,comprador_codigo" });
      if (error) throw error;
    } else {
      const { error } = await admin.from("portal_credito_liberacao").delete().eq("loja", loja).eq("comprador_codigo", comprador);
      if (error) throw error;
    }
    return [200, { ok: true, liberado: d.liberar === true }];
  }
  if (acao === "pre_vendedor_definir") {
    // Administrador escolhe, troca ou tira o vendedor de um cliente (vendedor 0 = sem vendedor).
    const comprador = Number(d.comprador); const vendedor = Number(d.vendedor);
    if (!Number.isSafeInteger(comprador) || comprador <= 0 || !Number.isSafeInteger(vendedor) || vendedor < 0) return [400, { mensagem: "Dados inválidos." }];
    const nome = vendedor ? texto(d.vendedor_nome, 80) || null : null;
    const { data: antes } = await admin.from("portal_cliente_vendedor").select("vendedor_codigo").eq("loja", loja).eq("comprador_codigo", comprador).maybeSingle();
    const { error } = await admin.from("portal_cliente_vendedor").upsert({ loja, comprador_codigo: comprador, vendedor_codigo: vendedor, vendedor_nome: nome, origem: "portal", marcado_por: op.codigo, atualizado_em: new Date().toISOString() }, { onConflict: "loja,comprador_codigo" });
    if (error) throw error;
    await admin.from("portal_cliente_vendedor_hist").insert({ loja, comprador_codigo: comprador, de_vendedor: antes?.vendedor_codigo ?? null, para_vendedor: vendedor, por_operador: op.codigo, como: "administrador" });
    return [200, { ok: true }];
  }
  if (acao === "pre_preparar") {
    // Preparar cliente: põe o cliente na carteira do portal (ele cria a senha sozinho em "Ainda não tenho senha")
    // e, se ainda não tem vendedor, fica com o vendedor que preparou. A ficha vem do G360 com o token do operador.
    const comprador = Number(d.comprador);
    if (!Number.isSafeInteger(comprador) || comprador <= 0) return [400, { mensagem: "Cliente inválido." }];
    const r = await fetch(`${api.href.replace(/\/$/, "")}/b2b/v1/lojas/${loja}/operadores/clientes/${comprador}`, {
      headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(15_000),
    });
    if (r.status === 401) return [401, { mensagem: "Sua sessão do painel terminou. Entre novamente." }];
    if (!r.ok) { await r.body?.cancel(); return [409, { mensagem: "Não foi possível abrir a ficha deste cliente no G360. Tente de novo." }]; }
    const f = (await r.json())?.dados ?? {};
    const documento = String(f.documento ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!/^[A-Z0-9]{11,14}$/.test(documento)) return [409, { mensagem: "A ficha do G360 está sem CNPJ/CPF válido." }];
    const { data: ja, error: e0 } = await admin.from("portal_pre_cadastro").select("comprador_codigo").eq("loja", loja).eq("comprador_codigo", comprador).maybeSingle();
    if (e0) throw e0;
    if (!ja) {
      const { error } = await admin.from("portal_pre_cadastro").insert({ loja, comprador_codigo: comprador, documento, lote: "preparar_cliente",
        nome: texto(String(f.fantasia || f.nome || ""), 120) || `Cliente ${comprador}`, cidade: texto(String(f.endereco?.cidade?.nome ?? ""), 60) || null,
        bairro: texto(String(f.endereco?.bairro?.nome ?? ""), 60) || null, itens_lista: 0, itens_congelados: 0 });
      if (error) throw error;
    }
    let vendedor = null;
    if (!admin_ && op.carteira.length === 1) {
      const res = (await admin.rpc("portal_assumir_cliente", { p_loja: loja, p_comprador: comprador, p_vendedor: op.carteira[0].codigo, p_nome: op.carteira[0].nome, p_por: op.codigo, p_como: "preparar" })).data;
      if (res === "ok" || res === "ja_era") vendedor = op.carteira[0];
    }
    return [200, { ok: true, na_carteira: true, novo_na_carteira: !ja, vendedor }];
  }
  if (acao === "pre_congelados_pendentes") {
    const limite = Math.min(500, Math.max(1, Math.trunc(Number(d.limite) || 200)));
    const comprador = Number(d.comprador);
    let q = admin.from("portal_pre_congelados").select("comprador_codigo, produto_id, sku, unidade_venda, valor, inicio, fim").eq("loja", loja).eq("situacao", "pendente");
    if (Number.isSafeInteger(comprador) && comprador > 0) q = q.eq("comprador_codigo", comprador);
    const de = Math.max(0, Math.trunc(Number(d.de) || 0));
    const { data, error } = await q.order("comprador_codigo").order("produto_id").range(de, de + limite - 1);
    if (error) throw error;
    const { count } = await admin.from("portal_pre_congelados").select("produto_id", { count: "exact", head: true }).eq("loja", loja).eq("situacao", "pendente");
    return [200, { dados: data ?? [], restantes: count ?? 0 }];
  }
  if (acao === "pre_congelados_produtos") {
    // Produtos distintos ainda pendentes (para conferir unidade e margem antes de gravar).
    const ids = new Set<number>();
    for (let de = 0; de < 50000; de += 1000) {
      const { data, error } = await admin.from("portal_pre_congelados").select("produto_id").eq("loja", loja).eq("situacao", "pendente").order("produto_id").range(de, de + 999);
      if (error) throw error;
      (data ?? []).forEach((r) => ids.add(Number(r.produto_id)));
      if ((data ?? []).length < 1000) break;
    }
    return [200, { dados: [...ids] }];
  }
  if (acao === "pre_congelados_marcar") {
    const lista = Array.isArray(d.itens) ? d.itens.slice(0, 200) as Array<Record<string, unknown>> : [];
    const sits = new Set(["gravado", "recusado", "ignorado", "pendente"]);
    let n = 0;
    for (const i of lista) {
      const comprador = Number(i.comprador); const produto = Number(i.produto_id); const situacao = texto(i.situacao, 12);
      if (!Number.isSafeInteger(comprador) || !Number.isSafeInteger(produto) || !sits.has(situacao)) continue;
      const precoId = Number(i.preco_id);
      const { error } = await admin.from("portal_pre_congelados").update({ situacao, preco_id: Number.isSafeInteger(precoId) && precoId > 0 ? precoId : null, obs: texto(i.obs, 300) || null, atualizado_em: new Date().toISOString() })
        .eq("loja", loja).eq("comprador_codigo", comprador).eq("produto_id", produto);
      if (error) throw error;
      n++;
    }
    return [200, { marcados: n }];
  }
  if (acao === "pre_congelados_gravados") {
    // Todos os preços do lote já congelados no G360 (para o painel de margem dos congelados).
    const linhas: Record<string, unknown>[] = [];
    for (let de = 0; de < 50000; de += 1000) {
      const { data, error } = await admin.from("portal_pre_congelados").select("comprador_codigo, produto_id, sku, valor, inicio, fim, preco_id")
        .eq("loja", loja).eq("situacao", "gravado").order("comprador_codigo").order("produto_id").range(de, de + 999);
      if (error) throw error;
      linhas.push(...(data ?? []));
      if ((data ?? []).length < 1000) break;
    }
    return [200, { dados: linhas }];
  }
  if (acao === "pre_congelado_atualizar") {
    // O painel alterou ou encerrou o preço no G360: guarda o novo valor/validade (ou tira do controle).
    const comprador = Number(d.comprador); const produto = Number(d.produto_id);
    if (!Number.isSafeInteger(comprador) || comprador <= 0 || !Number.isSafeInteger(produto) || produto <= 0) return [400, { mensagem: "Dados inválidos." }];
    const datas = /^\d{4}-\d{2}-\d{2}$/;
    const mud: Record<string, unknown> = { atualizado_em: new Date().toISOString() };
    if (d.encerrado === true) { mud.situacao = "ignorado"; mud.obs = "Preço congelado encerrado pelo painel."; }
    else {
      const valor = texto(d.valor, 20);
      if (!/^(?:0|[1-9][0-9]{0,10})(?:\.[0-9]{1,7})?$/.test(valor)) return [400, { mensagem: "Valor inválido." }];
      mud.valor = valor; mud.situacao = "gravado"; mud.obs = null;
      if (datas.test(texto(d.inicio, 10))) mud.inicio = texto(d.inicio, 10);
      if (datas.test(texto(d.fim, 10))) mud.fim = texto(d.fim, 10);
      const pid = Number(d.preco_id); if (Number.isSafeInteger(pid) && pid > 0) mud.preco_id = pid;
    }
    const { data: feitos, error } = await admin.from("portal_pre_congelados").update(mud).eq("loja", loja).eq("comprador_codigo", comprador).eq("produto_id", produto).select("produto_id");
    if (error) throw error;
    // Congelado novo (fora do lote) de um cliente da carteira: entra no controle de margem também.
    if (!feitos?.length && d.encerrado !== true && mud.inicio && mud.fim) {
      const { data: cli } = await admin.from("portal_pre_cadastro").select("comprador_codigo").eq("loja", loja).eq("comprador_codigo", comprador).maybeSingle();
      if (cli) {
        const { error: e2 } = await admin.from("portal_pre_congelados").insert({ loja, comprador_codigo: comprador, produto_id: produto, sku: texto(d.sku, 30) || String(produto), unidade_venda: texto(d.unidade, 6).toUpperCase() || "UN",
          valor: mud.valor, inicio: mud.inicio, fim: mud.fim, situacao: "gravado", preco_id: mud.preco_id ?? null, obs: "Congelado pelo painel." });
        if (e2) throw e2;
      }
    }
    return [200, { ok: true }];
  }
  if (acao === "pre_congelados_cliente") {
    const comprador = Number(d.comprador);
    if (!Number.isSafeInteger(comprador) || comprador <= 0) return [400, { mensagem: "Cliente inválido." }];
    if (!admin_) {
      const vend = await vendedorNoG360([comprador]);
      if (!op.codigos.includes(vend.get(comprador) ?? 0)) return [403, { mensagem: "Este cliente não é da sua carteira." }];
    }
    const { data, error } = await admin.from("portal_pre_congelados").select("produto_id, sku, unidade_venda, valor, inicio, fim, data_venda, nf_origem, situacao, obs").eq("loja", loja).eq("comprador_codigo", comprador).order("sku").limit(2000);
    if (error) throw error;
    return [200, { dados: data ?? [] }];
  }
  return [400, { mensagem: "Ação desconhecida." }];
}

Deno.serve(async (req) => {
  const origem = req.headers.get("Origin") ?? "";
  if (!origens.has(origem)) return new Response(null, { status: 403 });
  const h = new Headers({ "Access-Control-Allow-Origin": origem, Vary: "Origin", "Content-Type": "application/json", "Cache-Control": "no-store" });
  if (req.method === "OPTIONS") {
    h.set("Access-Control-Allow-Headers", "Content-Type");
    h.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    h.set("Access-Control-Max-Age", "600");
    return new Response(null, { status: 204, headers: h });
  }
  const json = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s, headers: h });
  if (req.method !== "POST") return json(405, { mensagem: "Método não permitido." });
  let corpo: Record<string, unknown>;
  try {
    const t = await req.text();
    if (t.length > 400_000) return json(413, { mensagem: "Pedido grande demais." });
    corpo = JSON.parse(t);
  } catch { return json(400, { mensagem: "Pedido inválido." }); }
  const token = typeof corpo.token === "string" ? corpo.token : "";
  if (!tokenOperador.test(token)) return json(401, { mensagem: "Sua sessão do painel terminou. Entre novamente." });
  let op: Operador | null;
  try {
    op = await operador(token);
    if (!op) return json(401, { mensagem: "Sua sessão do painel terminou. Entre novamente." });
  } catch (e) {
    console.warn("precadastro-g360: conferência falhou:", String((e as Error)?.message ?? e).slice(0, 120));
    return json(503, { mensagem: "Não foi possível conferir o acesso agora. Tente de novo em instantes." });
  }
  try {
    const acao = String(corpo.acao || "");
    const { data: perms, error: ep } = await admin.rpc("painel_permissoes_efetivas", { p_loja: loja, p_codigo: op.codigo });
    if (ep) throw ep;
    const lista: string[] = Array.isArray(perms) ? perms.map(String) : [];
    const ehAdmin = lista.includes("permissoes");
    if (SO_ADMIN.has(acao) && !ehAdmin) return json(403, { mensagem: "Só o administrador do painel pode fazer isso." });
    if (PRECISA[acao] && !ehAdmin && !PRECISA[acao].some((p) => lista.includes(p))) return json(403, { mensagem: "Seu usuário não tem acesso a esta área do painel." });
    const [s, b] = await executar(acao, (corpo.dados ?? {}) as Record<string, unknown>, op, ehAdmin, token);
    return json(s, b);
  } catch (e) {
    console.warn("precadastro-g360: falha no banco", String(corpo.acao || ""), String((e as { code?: string })?.code ?? ""), String((e as Error)?.message ?? "").slice(0, 160));
    return json(500, { mensagem: "Não foi possível concluir agora. Tente de novo em instantes." });
  }
});
