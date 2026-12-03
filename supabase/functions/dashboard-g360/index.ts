/* dashboard-g360 — números de vendas do portal para o painel dos GESTORES.
   POST {"token": <operador do G360>, "dias": 1|7|30|90} (só Content-Type; origens de PORTAL_ORIGENS).
   - Confere o operador com GET operadores/me e exige a permissão 'vendas' do painel.
   - Quem não é administrador do painel ('permissoes') vê só os clientes dele: os que têm no G360 um
     vendedor do cadastro ligado a ele (portal_cliente_vendedor x carteira.vendedores do operadores/me),
     os que ele cadastrou pelo painel e, quando o G360 restringe a carteira, os que a ficha do G360
     abre com o token dele (GET operadores/clientes/{cliente}).
   - Vendas: pedidos feitos pelo portal (portal_eventos, tipo 'pedido'), período atual e o anterior
     (para a comparação), por dia, por produto e por cliente. Pedido cancelado (situação "cancelado" no G360
     ou "Cancelado" no SR Expedição, conferido pela função portal-pedidos do SR Central) não entra, e só entra
     pedido com nota fiscal válida (faturado no G360 ou NF ligada no SR Expedição); os outros aparecem à parte.
   - Margem bruta: (venda − custo) ÷ venda, com o CUSTO ATUAL do G360 (operadores/produtos/busca com o
     token do próprio gestor; só vem com o acesso 01110). Itens vendidos em caixa/pacote (unidade
     alternativa) entram nas vendas mas ficam fora da margem, porque a API não informa a conversão.
   Nada do token é registrado. */
import { createClient } from "npm:@supabase/supabase-js@2.119.0";

function obrigatoria(nome: string): string {
  const v = Deno.env.get(nome)?.trim();
  if (!v || v === "<preencha>") throw new Error(`Configure ${nome}`);
  return v;
}
const API = obrigatoria("G360_BASE_URL").replace(/\/$/, "");
const LOJA = obrigatoria("G360_LOJA");
const ORIGENS = new Set(obrigatoria("PORTAL_ORIGENS").split(",").map((o) => o.trim()));
const chave = JSON.parse(obrigatoria("SUPABASE_SECRET_KEYS")).default as string;
const admin = createClient(obrigatoria("SUPABASE_URL"), chave, { auth: { persistSession: false, autoRefreshToken: false } });
const base = `${API}/b2b/v1/lojas/${LOJA}/`;
// Pedidos cancelados ficam no SR Central (SR Expedição); a função de lá confere o token do operador no G360.
const SR_PEDIDOS = "https://cvhcgihumdvytjvbkxvt.supabase.co/functions/v1/portal-pedidos";
const diaBR = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }); // AAAA-MM-DD em Brasília
const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

type Item = { produto_id?: number; codigo?: string; nome?: string; quantidade?: string; total?: string; unidade_id?: string | null };
// Cliente que a ficha do G360 abriu (ou não) para o operador: guardado 10 min, pelo código do operador.
const fichaG360 = new Map<string, { ate: number; ok: boolean }>();

type Ev = { pedido_id: number | null; comprador_codigo: number; valor: string | null; itens: Item[] | null; criado_em: string; pedido_numero: string | null };

Deno.serve(async (req) => {
  const origem = req.headers.get("Origin");
  const headers = new Headers({ "Content-Type": "application/json", "Vary": "Origin", "Cache-Control": "no-store" });
  if (!origem || !ORIGENS.has(origem)) return new Response(JSON.stringify({ mensagem: "Origem não permitida." }), { status: 403, headers });
  headers.set("Access-Control-Allow-Origin", origem);
  if (req.method === "OPTIONS") {
    headers.set("Access-Control-Allow-Headers", "Content-Type"); headers.set("Access-Control-Allow-Methods", "POST, OPTIONS"); headers.set("Access-Control-Max-Age", "600");
    return new Response(null, { status: 204, headers });
  }
  const res = (s: number, c: unknown) => new Response(JSON.stringify(c), { status: s, headers });
  if (req.method !== "POST") return res(405, { mensagem: "Use POST." });
  let corpo: Record<string, unknown>;
  try { corpo = await req.json(); } catch { return res(400, { mensagem: "Pedido inválido." }); }
  const token = typeof corpo.token === "string" ? corpo.token : "";
  if (!/^op_[A-Za-z0-9_-]{20,80}$/.test(token)) return res(401, { mensagem: "Sua sessão do painel terminou. Entre novamente." });
  const dias = [1, 7, 30, 90].includes(Number(corpo.dias)) ? Number(corpo.dias) : 30;

  try {
    // Operador e gestor
    const me = await fetch(base + "operadores/me", { headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(8000) });
    if (me.status === 401) return res(401, { mensagem: "Sua sessão do painel terminou. Entre novamente." });
    if (me.status !== 200) return res(503, { mensagem: "Não foi possível conferir a sessão. Tente de novo." });
    const dm = (await me.json())?.dados;
    const codigoOp = dm?.operador?.codigo;
    if (!Number.isSafeInteger(codigoOp)) return res(503, { mensagem: "Não foi possível conferir a sessão. Tente de novo." });
    const { data: perms, error: ep } = await admin.rpc("painel_permissoes_efetivas", { p_loja: LOJA, p_codigo: codigoOp });
    if (ep) throw ep;
    if (!(perms || []).includes("vendas")) return res(403, { mensagem: "Você não tem acesso ao painel de vendas." });
    const ehAdmin = (perms || []).includes("permissoes");
    let restrita = dm?.carteira?.restrita === true;
    let meusCod: number[] = (Array.isArray(dm?.carteira?.vendedores) ? dm.carteira.vendedores : []).map((v: { codigo?: unknown }) => Number(v?.codigo)).filter((n: number) => Number.isSafeInteger(n) && n > 0);
    let meusNomes: string[] = (Array.isArray(dm?.carteira?.vendedores) ? dm.carteira.vendedores : []).map((v: { nome?: unknown }) => String(v?.nome ?? "")).filter(Boolean);
    // "Vendedores que vê" do painel (03/12/2026): só restringe. Com a lista, a ficha do G360 não amplia o recorte.
    const { data: permV, error: epv } = await admin.rpc("painel_vendedores_permitidos", { p_loja: LOJA, p_codigo: codigoOp });
    if (epv) throw epv;
    if (Array.isArray(permV) && permV.length) {
      const ok = new Set(permV.map(Number));
      const { data: nomesV } = await admin.from("portal_cliente_vendedor").select("vendedor_codigo, vendedor_nome").eq("loja", LOJA).in("vendedor_codigo", [...ok]).limit(2000);
      meusCod = restrita ? meusCod.filter((c) => ok.has(c)) : [...ok];
      meusNomes = meusCod.map((c) => String((nomesV ?? []).find((x) => Number(x.vendedor_codigo) === c)?.vendedor_nome ?? `Vendedor ${c}`));
      restrita = false;
    }

    // Períodos (dias corridos, horário de Brasília): atual e o anterior de mesmo tamanho
    const agora = new Date();
    const hojeBR = diaBR(agora);
    const inicio = new Date(`${hojeBR}T00:00:00-03:00`); inicio.setDate(inicio.getDate() - (dias - 1));
    const inicioAnt = new Date(inicio); inicioAnt.setDate(inicioAnt.getDate() - dias);
    const { data: ev, error } = await admin.from("portal_eventos").select("pedido_id, comprador_codigo, valor, itens, criado_em, pedido_numero")
      .eq("loja", LOJA).eq("tipo", "pedido").gte("criado_em", inicioAnt.toISOString()).order("criado_em", { ascending: false }).limit(20000);
    if (error) throw error;
    const { data: acessos } = await admin.from("portal_acessos").select("comprador_codigo, nome, ultimo_em").eq("loja", LOJA);
    let todos = (ev as Ev[] || []);
    let acessosMeus = acessos ?? [];
    if (!ehAdmin) {
      const meus = await clientesDoOperador([...new Set([...todos.map((e) => Number(e.comprador_codigo)), ...acessosMeus.filter((a) => a.ultimo_em >= inicio.toISOString()).map((a) => Number(a.comprador_codigo))])]);
      if (meus === null) return res(401, { mensagem: "Sua sessão do painel terminou. Entre novamente." });
      todos = todos.filter((e) => meus.has(Number(e.comprador_codigo)));
      acessosMeus = acessosMeus.filter((a) => meus.has(Number(a.comprador_codigo)));
    }
    // Faturamento do vendedor: só pedido com nota fiscal válida (decisão da Souza Ribeiro em 30/11/2026).
    // O SR Central diz quais estão cancelados e quais já têm nota; o resto fica à parte como "aguardando nota".
    // Se o SR Central não responder, mostra tudo e avisa na tela.
    let canceladosOk = true; const cancelAtual = { pedidos: 0, valor: 0 }; const semNota = { pedidos: 0, valor: 0 };
    const idsPed = [...new Set(todos.map((e) => Number(e.pedido_id)).filter((n) => Number.isSafeInteger(n) && n > 0))];
    if (idsPed.length) {
      try {
        const rc = await fetch(SR_PEDIDOS, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "cancelados", token, pedido_ids: idsPed }), signal: AbortSignal.timeout(8000) });
        if (!rc.ok) throw new Error(`sr ${rc.status}`);
        const jc = await rc.json();
        if (!Array.isArray(jc?.faturados)) throw new Error("sr sem faturados");
        const canc = new Set((jc?.cancelados ?? []).map(Number));
        const fat = new Set((jc.faturados as unknown[]).map(Number));
        for (const e of todos) {
          if (new Date(e.criado_em) < inicio) continue;
          if (canc.has(Number(e.pedido_id))) { cancelAtual.pedidos++; cancelAtual.valor += num(e.valor); }
          else if (!fat.has(Number(e.pedido_id))) { semNota.pedidos++; semNota.valor += num(e.valor); }
        }
        todos = todos.filter((e) => fat.has(Number(e.pedido_id)));
      } catch (e) { canceladosOk = false; console.warn("dashboard-g360: faturamento", (e as Error)?.message ?? ""); }
    }
    const atual = todos.filter((e) => new Date(e.criado_em) >= inicio);
    const anterior = todos.filter((e) => new Date(e.criado_em) < inicio);

    /** Dos códigos de cliente, os que são do operador. null = sessão encerrada no meio. */
    async function clientesDoOperador(codigos: number[]): Promise<Set<number> | null> {
      const meus = new Set<number>();
      const cods = codigos.filter((c) => Number.isSafeInteger(c) && c > 0);
      if (!cods.length) return meus;
      // Vendedor do cadastro no G360 (portal_cliente_vendedor, copiado do relatório Carteira do G360).
      for (let i = 0; i < cods.length; i += 300) {
        const { data: vs, error: e1 } = await admin.from("portal_cliente_vendedor").select("comprador_codigo, vendedor_codigo").eq("loja", LOJA).in("comprador_codigo", cods.slice(i, i + 300));
        if (e1) throw e1;
        for (const v of vs ?? []) if (meusCod.includes(Number(v.vendedor_codigo))) meus.add(Number(v.comprador_codigo));
      }
      // Clientes que ele mesmo cadastrou pelo painel.
      const { data: fichas, error: e2 } = await admin.from("portal_cadastros").select("codigo_g360, criado_por_operador").eq("loja", LOJA).in("codigo_g360", cods);
      if (e2) throw e2;
      for (const f of fichas ?? []) if (Number(f.criado_por_operador) === codigoOp) meus.add(Number(f.codigo_g360));
      // Carteira restrita no G360: a própria ficha diz se o cliente está no recorte dele (200) ou não (404).
      if (restrita) {
        const faltam = cods.filter((c) => !meus.has(c)).slice(0, 150);
        let fim = false;
        for (let i = 0; i < faltam.length && !fim; i += 4) {
          await Promise.all(faltam.slice(i, i + 4).map(async (c) => {
            const k = `${codigoOp}:${c}`; const g = fichaG360.get(k);
            if (g && g.ate > Date.now()) { if (g.ok) meus.add(c); return; }
            const r = await fetch(base + `operadores/clientes/${c}`, { headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(8000) });
            await r.body?.cancel();
            if (r.status === 401) { fim = true; return; }
            if (r.status === 200 || r.status === 404) {
              fichaG360.set(k, { ate: Date.now() + 600_000, ok: r.status === 200 });
              if (r.status === 200) meus.add(c);
            }
          }));
        }
        if (fim) return null;
        if (fichaG360.size > 5000) for (const [k, v] of fichaG360) if (v.ate < Date.now()) fichaG360.delete(k);
      }
      return meus;
    }

    // Custos atuais do G360 para os produtos vendidos no período
    const ids = [...new Set(atual.flatMap((p) => (p.itens || []).map((i) => Number(i.produto_id)).filter((n) => Number.isSafeInteger(n) && n > 0)))].slice(0, 500);
    const custo = new Map<number, { custo: number | null; preco: number }>();
    let custoVisivel = true;
    for (let pagina = 1; ids.length && pagina <= 10; pagina++) {
      const r = await fetch(base + "operadores/produtos/busca", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ids, pagina, limite: 50 }), redirect: "error", signal: AbortSignal.timeout(10000),
      });
      if (r.status === 401) return res(401, { mensagem: "Sua sessão do painel terminou. Entre novamente." });
      if (!r.ok) { custoVisivel = false; break; }
      const j = await r.json();
      for (const p of j?.dados || []) {
        if (p.custo_visivel !== true) custoVisivel = false;
        custo.set(Number(p.id), { custo: p.custo === null || p.custo === undefined ? null : num(p.custo), preco: num(p.preco) });
      }
      const total = num(j?.paginacao?.total);
      if (pagina * 50 >= total) break;
    }

    const nomes = new Map<number, string | null>((acessos ?? []).map((a) => [Number(a.comprador_codigo), (a.nome as string) ?? null]));

    // Agregações
    let valor = 0, custoTot = 0, vendaComCusto = 0;
    const porDia = new Map<string, { valor: number; pedidos: number }>();
    const prod = new Map<string, { codigo: string; nome: string; quantidade: number; pedidos: number; total: number; custo: number; venda_custo: number }>();
    const cli = new Map<number, { codigo: number; nome: string | null; pedidos: number; total: number; ultima: string }>();
    for (const p of atual) {
      const v = num(p.valor); valor += v;
      const dia = diaBR(new Date(p.criado_em));
      const d = porDia.get(dia) ?? { valor: 0, pedidos: 0 }; d.valor += v; d.pedidos += 1; porDia.set(dia, d);
      const c = cli.get(p.comprador_codigo) ?? { codigo: p.comprador_codigo, nome: nomes.get(p.comprador_codigo) ?? null, pedidos: 0, total: 0, ultima: p.criado_em };
      c.pedidos += 1; c.total += v; if (p.criado_em > c.ultima) c.ultima = p.criado_em; cli.set(p.comprador_codigo, c);
      for (const i of p.itens || []) {
        const k = String(i.codigo ?? i.produto_id); const t = num(i.total); const q = num(i.quantidade);
        const r = prod.get(k) ?? { codigo: k, nome: String(i.nome ?? ""), quantidade: 0, pedidos: 0, total: 0, custo: 0, venda_custo: 0 };
        r.pedidos += 1; r.total += t; r.quantidade += q;
        const cu = custo.get(Number(i.produto_id));
        // Só itens na unidade principal: com a unidade gravada (pedidos novos) ou, nos antigos, preço pago perto do de tabela.
        const unitPago = q > 0 ? t / q : 0;
        const basePrincipal = i.unidade_id === undefined ? (cu && cu.preco > 0 ? unitPago <= cu.preco * 2.2 : false) : !i.unidade_id;
        if (cu && cu.custo !== null && q > 0 && basePrincipal) { r.custo += cu.custo * q; r.venda_custo += t; custoTot += cu.custo * q; vendaComCusto += t; }
        prod.set(k, r);
      }
    }
    const valorAnt = anterior.reduce((s, p) => s + num(p.valor), 0);
    const clientesAnt = new Set(anterior.map((p) => p.comprador_codigo)).size;

    // Série diária completa (dias sem venda = 0)
    const serie: { dia: string; valor: number; pedidos: number }[] = [];
    for (let i = 0; i < dias; i++) {
      const k = diaBR(new Date(inicio.getTime() + i * 86400_000 + 12 * 3600_000));
      const d = porDia.get(k) ?? { valor: 0, pedidos: 0 };
      serie.push({ dia: k, valor: r2(d.valor), pedidos: d.pedidos });
    }

    return res(200, { dados: {
      dias, inicio: inicio.toISOString(),
      recorte: ehAdmin ? null : { vendedores: meusNomes },
      valor: r2(valor), pedidos: atual.length, ticket: atual.length ? r2(valor / atual.length) : 0,
      clientes: cli.size,
      clientes_entraram: acessosMeus.filter((a) => a.ultimo_em >= inicio.toISOString()).length,
      anterior: { valor: r2(valorAnt), pedidos: anterior.length, clientes: clientesAnt },
      cancelados: canceladosOk ? { pedidos: cancelAtual.pedidos, valor: r2(cancelAtual.valor) } : null,
      aguardando_nota: canceladosOk ? { pedidos: semNota.pedidos, valor: r2(semNota.valor) } : null,
      margem: custoVisivel && vendaComCusto > 0 ? { percentual: r2((1 - custoTot / vendaComCusto) * 100), valor: r2(vendaComCusto - custoTot), cobertura: valor > 0 ? r2((vendaComCusto / valor) * 100) : 0 } : null,
      custo_visivel: custoVisivel,
      por_dia: serie,
      produtos: [...prod.values()].sort((a, b) => b.total - a.total).slice(0, 10).map((p) => ({
        codigo: p.codigo, nome: p.nome, quantidade: r2(p.quantidade), pedidos: p.pedidos, total: r2(p.total),
        margem: custoVisivel && p.venda_custo > 0 ? r2((1 - p.custo / p.venda_custo) * 100) : null,
      })),
      clientes_lista: [...cli.values()].sort((a, b) => b.total - a.total).slice(0, 10).map((c) => ({ ...c, total: r2(c.total), ticket: r2(c.total / c.pedidos) })),
      ultimos: atual.slice(0, 8).map((p) => ({ quando: p.criado_em, cliente: nomes.get(p.comprador_codigo) ?? `Cliente ${p.comprador_codigo}`, numero: p.pedido_numero, valor: r2(num(p.valor)) })),
    } });
  } catch (e) {
    console.error("dashboard-g360", (e as Error)?.message ?? "erro");
    return res(503, { mensagem: "Não foi possível montar o painel de vendas agora. Tente de novo." });
  }
});
