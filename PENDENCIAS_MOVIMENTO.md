# Pendências para a Movimento Sistemas

Arquivo mantido pelo projeto durante a integração com a **API dos sistemas externos 2026.11.16**.
Cada item diz o que falta e por quê. Nenhum segredo ou dado de cliente é registrado aqui.

## Integração G360 (em andamento)

| # | Data | Assunto | O que precisamos | Situação |
|---|---|---|---|---|
| 1 | 16/11/2026 | Origem fixa de homologação | Cadastrar a origem `https://sr-portal-b2b-homologacao.vercel.app` na loja de homologação `96da1e99a3f327f0` (CORS). `http://localhost:5173` já está cadastrada. | Resolvido em 16/11/2026 (GET loja respondeu no endereço de homologação) |
| 2 | 16/11/2026 | Catálogo antes do login | No contrato, `GET produtos`, `GET grupos` e `GET marcas` exigem a sessão do comprador. A Souza Ribeiro quer que o visitante veja os produtos (nome, foto, marca, categoria), com o preço trocado por "Entre para ver os preços". Pedimos uma operação pública de catálogo sem preço, estoque nem dados de cliente (por exemplo `GET catalogo-publico`, paginada como `GET produtos`, com `grupos`/`marcas`). O portal não usa conta de comprador nem servidor intermediário para contornar. | Pedido à Movimento em 17/11 |
| 3 | 16/11/2026 | Teste do kit (`ponte_test.ts`) | Com Deno 2.9.8, `deno test` acusa erro de tipo na linha 86 do `ponte_test.ts` (TS2322: `Timeout` não é atribuível a `number`). Os 9 testes passam com `--no-check`. O arquivo do kit não foi alterado; sugerimos ajustar o tipo na próxima versão do kit. | Informativo — sem bloqueio |
| 4 | 16/11/2026 | Cadastro de cliente novo pelo portal | O contrato não tem operação para criar cliente no G360. O portal antigo tinha o "Quero ser cliente" (pedido de cadastro aprovado pela equipe). Por ora o pedido ficará guardado no Supabase da Souza Ribeiro e a equipe cadastra o cliente no G360; depois o cliente faz o primeiro acesso. Se a Movimento puder oferecer uma operação de pré-cadastro, o portal passa a usá-la. | Informativo — sem bloqueio |
| 5 | 16/11/2026 | Dados de homologação das etapas 4 a 11 | Recebidos da Movimento em 16/11: e-mail de teste, compradores 1165 e 1919, pedidos liberados (usar retirada), operadores do próprio G360 e cenário de pendência do fornecedor. | Resolvido em 16/11/2026 |
| 6 | 16/11/2026 | Data prevista de entrega | A natureza 12 dos pedidos da API não exige data prevista; o portal não calcula previsão por enquanto. Se a Souza Ribeiro mudar isso no G360, o tema volta. | Resolvido em 16/11/2026 |
| 7 | 16/11/2026 | Tabela de frete na homologação | Em 17/11 a Movimento carregou uma tabela de teste: Uberlândia sem frete; Uberaba R$ 25,00 (grátis a partir de R$ 1.500,00); Araguari R$ 35,00 (grátis a partir de R$ 2.000,00); demais cidades com "frete a combinar" (cliente 1919, de Indianópolis, para testar). Valores de Uberaba e Araguari são de teste. A Movimento vai levar a tabela para dentro do G360, para a Souza Ribeiro manter os valores por cidade. Falta a Souza Ribeiro responder como cobra pelo valor do pedido. | Tabela de teste carregada · aguardando regra definitiva |
| 8 | 16/11/2026 | Login de operador | A Movimento ainda não entrou com operador real nessa base. Se aparecer `LICENCA_OPERADOR_INDISPONIVEL`, mandar o código para o suporte. Gravação de fotos só confere na implantação. | Aguardando teste da etapa 10 |
| 9 | 16/11/2026 | Fotos enviadas pelo painel | Teste de 16/11 às 19:12: `POST operadores/produtos/{id}/fotos` respondeu 422 `DADOS_INVALIDOS` (request_id `9f213dac01197ff1`) por causa da pasta de rede do G360. Em 17/11 a Movimento liberou o envio na homologação com o operador Tulio nos produtos sem foto (7632, 3528, 55, 7345, 9138, 9139, 10498, 10499). Fotos que já existiam no G360 continuam sem abrir na homologação, porque os arquivos ficam no servidor da Souza Ribeiro. Sugestão mantida: classificar o erro de pasta de rede como `fornecedor`. | Liberado para teste em 17/11 |
| 10 | 16/11/2026 | Conferência no ar das etapas 5 a 11 | Portal construído e testado com a API simulada (dados fictícios). Falta a conferência na homologação real com os clientes 1165 e 1919 e os operadores do G360. Diferenças entre a API real e o contrato serão anotadas aqui com operação, horário e request_id. | Em conferência |
| 11 | 17/11/2026 | Unidades alternativas para teste | A Movimento liberou caixa/pacote nos produtos 7632 (caixa com 12), 3528 (caixas de 40 e de 50), 55 (DP e CX de 27), 7345, 9138, 9139, 10498 e 10499. | Liberado para teste em 17/11 |
| 12 | 17/11/2026 | Pedido mínimo pela API | A Movimento está criando o pedido mínimo (R$ 150,00) como regra da própria API, com parâmetro no G360: a revisão vai trazer a pendência "O pedido mínimo é de R$ 150,00." e não vai deixar enviar, e `GET loja` vai trazer o valor do mínimo para o portal avisar no carrinho. O portal só vai mostrar esse aviso quando o campo estiver no contrato OpenAPI (nome e formato); até lá o bloqueio aparece pela pendência da revisão, que o portal já mostra. Pedimos o contrato atualizado quando sair. Também precisamos saber se o mínimo pode variar por cidade (a regra comercial é R$ 150,00 em Uberlândia e Araguari e R$ 200,00 em Uberaba). | Em desenvolvimento pela Movimento |

---

## Histórico: pendências da fase de protótipo (antes do escopo revisão 2)


Pontos em que o frontend precisa de uma definição da Movimento.

Enquanto a definição não chega, o adaptador mock (`servicos/adaptador-mock.js`) devolve uma resposta simulada e a tela segue funcionando.
Nada aqui é contrato oficial. Os nomes de operação são os da interface do frontend (`servicos/contrato.js`).

## Autenticação e sessão
1. Como o cliente B2B se autentica (CNPJ + senha? usuário por comprador?). Qual o formato do token e como a sessão é renovada ou expirada? *(mock: sessão no navegador)*
2. Como funciona o login do administrador do portal, e se ele usa usuários do G360 ou um cadastro próprio. *(mock: usuário `demo`)*
3. Como é feita a recuperação de senha e quem envia o e-mail. *(mock: mensagem "nenhum e-mail foi enviado")*
4. Situações de cadastro (pendente, aprovado, reprovado, bloqueado): quais existem no G360, e se o cadastro feito no portal entra como pré-cadastro para aprovação.

## Cadastro
5. Consulta de CNPJ, dados da Receita e inscrição estadual: se é feita pelo G360 ou por outro serviço. Formato do retorno e tratamento de empresa isenta. *(mock: só o CNPJ 11.222.333/0001-81)*
6. Consulta de CEP: se fica a cargo do serviço da Movimento. *(mock: 3 CEPs fictícios)*
7. Endereços de entrega adicionais: se o G360 guarda vários endereços por cliente, e qual é o identificador usado no pedido (`endereco_id`).

## Catálogo, preço e estoque
8. O serviço deve devolver o preço **já calculado para o cliente logado** (tabela, preço especial ou negociado). A tela não recalcula preços.
9. O catálogo deve vir sem preço para visitantes não logados? *(mock: devolve preço; a tela esconde até o login)*
10. Unidades alternativas (caixa, fardo): fator e preço próprio por unidade. Qual é o identificador da unidade (`unidade`) a enviar no pedido?
11. Estoque: qual saldo mostrar (disponível, reservado), com que frequência é atualizado e se o envio deve ser bloqueado acima do estoque. *(mock: bloqueia e explica em `aviso`)*
12. Fotos, descrição e palavras de busca dos produtos: se vêm do G360 ou de outro repositório.
13. Visibilidade (produto ativo/inativo no portal) e "mostrar só com estoque": quem controla.

## Revisão e envio do pedido
14. O G360 oferece uma etapa de **revisão/cotação** antes do pedido (preços, impostos, frete, totais, condições)? Por quanto tempo a revisão vale? *(mock: `revisarPedido` → `revisao_id` válido por 15 min)*
15. Quais totais devem aparecer (subtotal, impostos/ST, frete, descontos) e com quais rótulos? *(mock: subtotal e frete simulado R$ 0,00)*
16. Condições de pagamento por cliente: lista, descrição, parcelas e regras de disponibilidade.
17. **Previsão de entrega.** O frontend não calcula mais o prazo. Regra informada pela Souza Ribeiro para **Uberlândia**:
    - pedido em dia útil até 10h: entrega no mesmo dia até 18h;
    - após 10h: entrega no próximo dia útil até 18h;
    - fim de semana ou feriado: entrega no próximo dia útil até 18h.

    Feriados considerados: nacionais + 04/06 (Corpus Christi), 15/08 (N. Sra. da Abadia) e 31/08 (aniversário de Uberlândia). As regras das demais cidades ainda serão definidas pela Souza Ribeiro.

    Pergunta: o serviço devolve o texto da previsão pronto? *(mock: "Previsão fictícia: amanhã até 18h")*
18. Retorno do envio:
    - número do pedido;
    - situação inicial;
    - quais erros podem ocorrer (estoque, crédito, bloqueio financeiro, preço alterado);
    - se o envio pode ser repetido com segurança (idempotência), para o botão "Tentar novamente" não duplicar o pedido.
19. Observação do pedido: limite de caracteres e campo de destino no G360. *(tela: até 500)*

## Histórico
20. Formato do histórico: situações possíveis (recebido, faturado, entregue, cancelado), número da nota fiscal, rastreio e paginação.
21. "Minha Lista" (itens que o cliente costuma comprar, com última quantidade e média): se é calculada pelo G360 a partir das vendas.

## Recursos administrativos e extras
22. Cadastro de clientes pelo admin do portal: se grava no G360 e qual é o campo do "código do cliente no G360".
23. Preços especiais (congelados) por cliente e negociações de preço: se o G360 tem tabela de preço por cliente ou se fica em cadastro próprio do portal.
24. Configurações do portal (sinônimos de busca, formas de pagamento, vendedores, feriados, margem mínima): onde ficam guardadas.
25. Custo do produto (para o alerta de margem do admin): se pode ser exposto ao painel administrativo e com que permissão.
26. Clips (vídeos) e fotos enviados pelo admin: armazenamento e URLs. *(mock: ficam só no navegador)*
27. Painel de inteligência comercial (buscas, carrinhos parados): se a Movimento recebe esses eventos. *(mock: "depende de integração")*
28. Assistente Souzinha (IA): serviço e chave ficam fora do escopo da Movimento? *(mock: resposta simulada sem IA)*
29. Edição de produto e de preço de tabela pelo painel (nome, descrição, preço, unidades alternativas, mostrar/ocultar no catálogo): o contrato 2026-11-16 só tem, para o operador, consulta de produtos/preços, preço congelado por cliente e fotos. A equipe informou em 17/11 que a API aceita editar produtos e preços: pedir à Movimento a versão do contrato OpenAPI com essas operações (rota, campos, permissões e erros) para o painel usar.
30. Lista de clientes com acesso ao portal: o painel só sabe quem já entrou pelo menos uma vez. Pedir uma operação do operador que liste os clientes com "Acesso à API dos sistemas externos" marcado (código, nome, CNPJ, situação), paginada.

31. Pedido mínimo: resolvido pelo contrato atual — `pedido_minimo` vem na condição de pagamento e a revisão devolve a pendência PEDIDO_MINIMO (o portal já mostra e bloqueia o envio). Não precisa de campo novo em GET loja.

## Atualização 17/11 (contrato 2026-11-17)
- Item 2 (catálogo para visitantes): RESOLVIDO pela vitrine (`GET vitrine/produtos`, `vitrine/grupos`, `vitrine/marcas`, fotos sem Bearer). Implantado no portal. Confirmar com a Movimento que o "Catálogo aberto para visitantes" está ligado na loja de homologação e que a origem https://sr-portal-b2b-homologacao.vercel.app está cadastrada também para a vitrine.
- Itens 12/31 (pedido mínimo): `GET loja` agora traz `pedido_minimo` e a revisão devolve `PEDIDO_MINIMO_LOJA`. O carrinho mostra o mínimo; o envio é decidido pela revisão.

## Pedidos novos (17/11, tarde)
32. Incluir e alterar cliente pelo painel do operador (item 22): o contrato 2026-11-17 só tem `POST operadores/clientes/consulta` (por CNPJ, devolve código, nome, acesso_portal e segmento). Pedir operações para incluir cliente e alterar cadastro (dados principais, contato, endereço, liberação de "Acesso à API"), com as permissões do G360 (00501/00502). Hoje o painel guarda uma ficha própria no Supabase e liga ao cliente pelo código do G360, sem alterar o G360.
33. Consulta do cadastro completo do cliente pelo operador (endereço, contato, e-mail, inscrição estadual), por CNPJ ou por código, para a ficha do painel vir preenchida do G360 em vez da Receita.
34. Esconder produtos com estoque baixo: a equipe quer mostrar no portal só produtos com saldo acima de 5 unidades. O catálogo não traz a quantidade em estoque, só `disponibilidade`/`compravel` e a `faixa_disponibilidade` (informativa, sem o limite documentado). Pedir: (a) um parâmetro da loja no G360 com o saldo mínimo para o produto aparecer/vender no portal, aplicado pela própria API; ou (b) o limite usado para "ultimas_unidades" e se ele pode ser configurado em 5.
35. Travar quantidade acima do saldo ao adicionar ao carrinho: o catálogo não informa a quantidade disponível. Pedir um campo com o saldo disponível para venda (ou um máximo por item) em `GET produtos`/`POST produtos/busca`, e confirmar se `POST revisoes` devolve pendência no item quando a quantidade pedida passa do saldo (qual código e mensagem), com a loja bloqueando venda sem estoque.
36. Negociações (implantado 17/11): ao aprovar, o painel grava o preço com `POST operadores/clientes/{cliente}/precos-congelados` (permissão 500110). Confirmar com a Movimento que um preço congelado vigente aparece para o comprador em `seu_preco` no catálogo e na revisão logo após a gravação.

## Atualização 17/11 noite (pacote "arquivos-para-o-claude-2026-11-17-noite")
- Item 33 (ficha completa do cliente) e item 32 (alterar cliente): RESOLVIDOS por `GET/PUT operadores/clientes/{cliente}` e `PUT .../acesso`. Implantado no painel ("📋 Ficha G360"). Continua pendente só a INCLUSÃO de cliente novo pelo painel (a Movimento informou que vem numa próxima etapa).
- Itens 34 e 35 (quantidade em estoque): RESOLVIDOS por `quantidade_disponivel` no produto, nas embalagens e na revisão, e `loja.bloqueia_sem_estoque`. Implantado: "Disponível: N", trava no somar/adicionar, filtro "só com mais de N unidades" nas Configurações.
- Endereço pelo CEP: `GET enderecos/cep/{cep}` (comprador) e `GET operadores/enderecos/cep/{cep}` (painel) implantados; o ViaCEP saiu do endereço de entrega e da ficha do painel. O "Quero ser cliente" (visitante, sem sessão) continua usando o ViaCEP, porque a consulta de CEP da API exige sessão — pedir à Movimento uma consulta de CEP para visitantes, se quiserem tirar o ViaCEP também dali.
- Decisão a passar à Movimento antes da produção: política de venda sem estoque (liberar, avisar ou bloquear). Na homologação está "bloquear".

## Atualização 17/11 (noite) — importação de fotos em massa
- O painel passou a incluir fotos em lote (`POST operadores/produtos/{id}/fotos`, `PUT .../fotos/capa`, `DELETE .../fotos/{item}`), achando os produtos por `codigos` em `POST operadores/produtos/busca`. Para 2.500 produtos são cerca de 7.500 inclusões. Confirmar com a Movimento se esse volume em poucos dias (respeitando 240 chamadas/min) é aceitável na homologação e na produção, e se o operador TULIO tem 01101 (incluir e definir capa) e 01102.

## Atualização 18/11 (manhã) — novo cliente pelo painel e sessão do comprador
- Novo cliente implementado (`GET operadores/cadastro/cliente`, `GET operadores/referencias`, `POST operadores/cadastro/cnpj`, `POST operadores/clientes` com `Idempotency-Key`). Falta confirmar: **quais nomes podem vir em `editaveis`, `obrigatorios` e `obrigatorios_pessoa_fisica`**. O contrato não lista os valores. O portal entende os nomes dos campos do corpo (`email`, `contato`, `categoria_id` ou `categoria` etc.) mais `telefone` e `rg_se_nao_contribuinte`; outro nome aparece na tela como "o G360 exige também: …".
- Sessão do comprador: a equipe pede que o portal **não deslogue tão rápido**. Hoje `loja.sessao_minutos` volta 8 minutos na homologação. Pedimos para aumentar esse parâmetro (sugestão: 120 minutos) e dizer se existe ou se está previsto um jeito de "manter conectado" (renovar o token sem pedir a senha de novo). Pelas regras do kit, o token não pode ser guardado no navegador, então recarregar a página pede login de novo.
- Política de venda sem estoque para produção: a equipe decide entre liberar, avisar ou bloquear (resposta pendente da Souza Ribeiro).
- Painel → Produtos: a equipe quer filtrar "aparecendo no portal" e "fora do portal". Hoje `POST operadores/produtos/busca` não traz `quantidade_disponivel`, então o painel não sabe quais produtos o portal esconde por estoque baixo (5 unidades ou menos). Pedimos incluir `quantidade_disponivel` (e, se possível, `disponibilidade`) na busca do operador.

## Atualização 18/11 (tarde)
- Resolvido: `quantidade_disponivel` na busca e no preço por cliente do operador. O painel mostra "Disponível: N" e usa o número no filtro "Aparecendo no portal".
- Resolvido: sessão de 60 minutos na homologação e F5 sem perder o login (token no sessionStorage da aba, comprador e painel com chaves separadas; ao recarregar, `GET me` e `abrir_sessao`).
- A responder pela Souza Ribeiro antes da produção: tempo de inatividade desejado na produção e a política de venda sem estoque (liberar, avisar ou bloquear).

## Produção (loja 5149dad76848a732) — vitrine com só 5 produtos (18/11/2026, 20:15)

- Operação: `GET vitrine/produtos` (sem sessão) na URL-base `https://api-bh13.g360web.com.br/APIMOBILE`.
- Resposta: `paginacao.total = 5` (códigos 002558, 105833, 2K300BI100, 8776, 22760) e 2 grupos em `GET vitrine/grupos`.
- Na homologação, a mesma vitrine devolvia o catálogo todo (milhares de produtos).
- Pergunta: qual configuração do G360 de produção define os produtos liberados para a loja (vitrine e catálogo do comprador)? O portal não filtra nada além de estoque e dos produtos tirados pela equipe.
- Origem cadastrada e funcionando: `https://portal.souzaribeiro.net`.

## Produção — painel do operador recusado pela origem (18/11/2026, 20:18)

- Operação: `POST operadores/sessoes` no painel em `https://portal.souzaribeiro.net/painel`.
- Resposta: 403 `ORIGEM_OPERADOR_NAO_PERMITIDA`, `request_id` b0cc4a6015d66c89.
- As chamadas do comprador da mesma origem funcionam (CORS e preflight ok).
- Pedido: liberar também para o painel do operador a origem `https://portal.souzaribeiro.net`.

## Kit cujos componentes não podem ser vendidos separados (19/11)
A Souza Ribeiro vai vender alguns produtos só como kit (ex.: base marmitex 3414 + tampa 4315). O contrato só informa `kit: true` no produto; não há como o portal saber os componentes nem um parâmetro para "componente só dentro do kit".
Pergunta: se os componentes ficarem sem **Publicar no e-commerce** (ou outro ajuste do G360), o kit continua vendendo pela API e os componentes deixam de ser aceitos em `POST revisoes` / `POST pedidos` sozinhos? Qual é a configuração certa no G360 para isso?

## Vendedor do pedido e do cliente (19/11)
O G360 grava o vendedor do cadastro do comprador (ou o Vendedor padrão do pedido), mas nenhuma resposta do contrato traz essa informação: `Pedido` / `PedidoResumo` (`GET pedidos`, `GET pedidos/{id}`) e `FichaClienteOperador` (`GET operadores/clientes/{cliente}`) não têm vendedor.
Pedido: incluir o vendedor (id e nome) no pedido e na ficha do cliente do operador, para a equipe ver no painel para qual vendedor cada pedido do portal foi.

## Quem é o operador logado (19/11)
O painel vai ter perfis (gerente e vendedor) e o vendedor só pode ver os clientes dele nas partes que ficam no Supabase do portal (fichas do portal, negociações, Minha Lista, vendas). `POST operadores/sessoes` devolve só `token`, `tipo` e `expira_em`, e não há rota que diga quem é o operador do token.
Pedido: uma rota como `GET operadores/sessao` (ou campos no 201 do login) com o id, o apelido e o vendedor vinculado ao operador, e a lista de acessos dele (ex.: 01110, 00502). Hoje o portal precisa conferir cliente por cliente com `GET operadores/clientes/{cliente}` para saber se está no recorte do vendedor.

## Histórico de compras do cliente para o operador, com último preço (19/11)
`GET historico-compras` só funciona com a sessão do próprio comprador e não traz o preço pago (só data, quantidade e unidades da última compra). O painel do operador não tem rota de histórico.
Pedido: uma rota como `GET operadores/clientes/{cliente}/historico-compras?meses=3` (com o recorte de vendedor) que traga, por produto, a data, a quantidade, a unidade vendida (`unidade_id`) e o valor unitário efetivo da última compra. Com ela, o vendedor monta a Minha Lista do cliente e congela os preços em um passo, sem depender de PDF.

## Continuar conectado para o operador do painel (22/11)
A equipe da Souza Ribeiro vai usar o painel como app no celular (SR Equipe) e recebe avisos de venda, negociação e cadastro. Hoje a sessão do operador dura até 12 horas e, com a licença compartilhada, a vaga vence após 180 segundos sem uso, então o gestor precisa entrar de novo quase toda vez que abre o app.
Pedido: um "continuar conectado" para o operador (como o do comprador, com prazo renovado pelo uso), ou que o painel do portal não consuma a vaga da licença compartilhada, se isso for possível.
## Saber, sem login, se um CNPJ/CPF já é cliente da loja (20/11)
No "Quero ser cliente", a Souza Ribeiro quer avisar na hora que o documento já é cliente e mandar a pessoa para Entrar ou Primeiro acesso. Hoje o portal só sabe dos pedidos feitos pelo próprio portal (tabela do Supabase). O contrato não tem rota pública para isso; `POST operadores/cadastro/cnpj` exige operador, gasta cota e não serve para CPF, e o pedido de link responde a mesma mensagem de propósito.
Pergunta/pedido: uma rota pública, com limite por IP, que diga só se o documento tem cadastro ativo na loja (sem nome nem contato), ou a orientação da Movimento para não abrir essa informação.

## Continuar conectado na homologação (22/11)
O portal já mostra a caixa **Continuar conectado** no login quando `GET loja` traz `continuar_conectado_dias` maior que zero (e envia `continuar_conectado: true` no `POST sessoes` quando o cliente marca). Na loja de homologação a caixa não apareceu, então o valor deve estar em zero.
Pedido: configurar `continuar_conectado_dias` na loja de homologação (sugestão: 30 dias) para testarmos, e depois na de produção.

## Promoções do G360 no portal B2B (23/11)
Recebemos o guia "Prompt: consumir as promoções do G360 pela API de sistemas externos" (versão de 23/11/2026), mas não o contrato `openapi-integracoes-promocoes.yaml` que ele cita. Sem o contrato não implementamos nada: o guia manda não usar rota, campo nem código de erro fora dele.
Pedidos e perguntas:
1. O arquivo `openapi-integracoes-promocoes.yaml`, e a URL (`G360_API_URL`), o código da empresa (`G360_EMPRESA`) e uma chave com `produtos:ler` e `precos:ler` para homologação e produção (a chave vai direto nos segredos do Supabase, não por e-mail nem chat).
2. No pedido pela API B2B (`POST revisoes` e `POST pedidos`), a promoção vigente do cliente já entra no `preco_unitario` sozinha? Se não entrar, o portal mostraria um preço de oferta e o pedido sairia pelo preço normal. Precisamos que a revisão B2B devolva o preço da promoção (ou outra orientação).
3. O `produto` da API de integrações é o mesmo `id` (`produto_id`) da API B2B? E o `unidade_id` da promoção é o mesmo `unidades[].id` do catálogo B2B?
4. O `cliente` da API de integrações é o mesmo `comprador.codigo` que o B2B devolve em `GET me`?
5. A API de integrações aceita chamadas do Supabase (servidor, sem cabeçalho Origin) da Souza Ribeiro? Há limite por minuto específico dela?

## Continuar conectado marcado por padrão (24/11)
A Souza Ribeiro decidiu que a caixa **Continuar conectado** venha **marcada** no login e na página de senha nova (link do e-mail), com o aviso "Desmarque em computador compartilhado". O kit da Movimento pedia a caixa desmarcada. O portal continua mandando `continuar_conectado` como booleano e seguindo o valor efetivo da resposta; a sessão longa segue as regras da API (uso a cada N dias e novo login com senha após 90 dias).
Pergunta: a Movimento tem alguma objeção ou exigência para a caixa vir marcada? Confirmar antes de levar para produção.

## Cupom de desconto no pedido (24/11)
A Souza Ribeiro quer um cupom de boas-vindas (exemplo: R$ 50 de desconto em pedidos acima de R$ 200, só na primeira compra). O contrato B2B (`api-sistemas-externos-2026-11-19.yaml`) não tem cupom nem desconto em `POST revisoes` ou `POST pedidos`, e o portal não pode calcular desconto nem total no navegador (a API não aceita valor vindo da tela).
Pedidos e perguntas:
1. Existe ou está previsto um campo de cupom (código) na revisão e no pedido, com o desconto devolvido pela revisão (no total e na `assinatura`) e gravado no pedido do G360?
2. Onde a equipe cadastraria o cupom (valor fixo ou percentual, valor mínimo do pedido, validade, uso único por cliente, só primeira compra)?
3. Quais pendências/códigos de erro a revisão devolveria (cupom inválido, vencido, já usado, pedido abaixo do mínimo)?

## Senha criada no próprio cadastro, sem e-mail (26/11/2026)

- **Decisão da Souza Ribeiro:** no "Quero ser cliente", a pessoa já cria a senha no formulário e entra logada, sem link por e-mail.
- **Como o portal faz:** só para a ficha que a função `cadastro-g360` acabou de criar na mesma chamada, ela chama `POST acessos/links` (com `X-Chave-Sistema`, pelo servidor) e usa o token na hora em `POST acessos/senha`. O token nunca vai ao navegador nem a log; ficha que já existia continua recebendo o link por e-mail.
- **Diferença do contrato:** a descrição de `POST acessos/links` diz que o servidor parceiro envia o e-mail. Pedimos à Movimento que confirme se esse uso no servidor está ok, ou que ofereça uma operação própria (por exemplo, senha inicial no `POST operadores/clientes`).
- **Ponto de atenção:** `POST acessos/senha` tem limite de 10 pedidos por IP em 15 minutos, e as funções do Supabase podem sair pelo mesmo IP. Se estourar, o portal cai no link por e-mail.

## Pré-cadastro em lote de clientes ativos (27/11/2026)

- **Decisão da Souza Ribeiro:** os clientes ativos do G360 (lista importada pela equipe no painel, tabela `portal_pre_cadastro`) criam a senha no próprio "Quero ser cliente" / "Pedir acesso" e entram na hora. A função `cadastro-g360` confere a ficha (`GET operadores/clientes/{cliente}`), libera o acesso (`PUT operadores/clientes/{cliente}/acesso`) e grava a senha pelo mesmo caminho do item acima (`POST acessos/links` + `POST acessos/senha`, só no servidor). Quem já entrou no portal nunca recebe senha nova por aqui.
- **Ponto de atenção:** o limite de 10 `POST acessos/senha` por IP em 15 minutos vale aqui também. No lançamento, se muitos clientes entrarem juntos, os que passarem do limite ficam para a equipe gerar o link pela ficha. Pedimos à Movimento um limite maior para a chave de sistema, ou uma operação de senha inicial pelo operador.
- **Preço congelado em lote:** o painel grava cada preço com `POST operadores/clientes/{cliente}/precos-congelados` (cerca de 7 mil chamadas, no ritmo de ~150 por minuto). Seria bem mais leve uma operação que aceite vários produtos de uma vez. E a busca do operador (`POST operadores/produtos/busca`) não devolve `unidades[]`, então o lote só congela a unidade base; o que foi vendido em caixa fica para a aba Preços congelados.

## Vendedor do cliente e limite de crédito no portal (30/11/2026)

- **Vendedor do cliente:** a ficha do operador (`GET operadores/clientes/{cliente}`) não traz o vendedor do cadastro e o `PUT operadores/clientes/{cliente}` não aceita trocá-lo. O portal guarda uma cópia própria (`portal_cliente_vendedor`), começou com a carteira do G360 e o vendedor se marca nos clientes sem vendedor. Pedido: o campo `vendedor` (id e nome) na ficha e, se possível, aceito no `PUT`.
- **Limite de crédito e títulos em aberto:** a revisão já devolve `credito.situacao`, mas o contrato não informa o limite do cliente nem o total em aberto/vencido. Decisão da Souza Ribeiro: compra a prazo no portal só dentro de um limite do portal (padrão R$ 2.500, ajustado por cliente no painel) e sem título vencido. O em aberto é copiado do Contas a Receber do G360 de hora em hora, fora da API do portal. Pedido: uma rota do comprador (ou do operador) com limite, em aberto e vencido do cliente, para o portal deixar de depender da cópia.

## Preço congelado só para o portal (01/12/2026)

- **Situação:** o preço congelado gravado por `POST operadores/clientes/{cliente}/precos-congelados` vale para toda venda do G360, não só para o portal. O lote do pré-cadastro congelou o preço da última venda de 715 clientes até 27/01/2027, e os vendedores ficaram sem poder subir preço desses clientes no G360.
- **Decisão da Souza Ribeiro (01/12):** ficam congelados só os preços acima da tabela; o painel tira do G360 os do lote iguais ou abaixo da tabela, conferindo a tabela na hora (`POST operadores/produtos/precos`) e tirando com `DELETE .../precos-congelados/{preco}`.
- **Pedido:** uma opção de preço congelado que valha só para os pedidos dos sistemas externos (portal B2B), sem afetar a venda pelo G360. Por exemplo, um campo de canal no preço congelado.
- **Pergunta:** o acesso 500110 dado a um vendedor também libera mexer no preço congelado dentro do próprio G360?

## Preço congelado e kit (01/12/2026)

- `POST operadores/clientes/{cliente}/precos-congelados` com um produto kit (ex.: KIT3DULTRA) responde 422 `DADOS_INVALIDOS` "Use um produto que não seja kit e uma unidade disponível para venda." (`request_id` 1a3db8c090b8dcb5).
- **Pergunta 1:** o preço do kit no catálogo, na revisão e no pedido usa o preço congelado das peças do cliente (soma das peças)? Ex.: cliente com a base e a tampa congeladas a R$ 79,99 cada: o kit sai por R$ 159,98?
- **Pergunta 2:** dá para aceitar preço congelado direto no kit?

## Link de senha recusado para cliente antigo achado pelo CNPJ (03/12/2026)

- **Situação (02/12/2026, por volta das 16h10, horário de Brasília):** um cliente antigo preencheu o "Quero ser cliente". `POST operadores/cadastro/cnpj` respondeu `ja_existe: true` com `cliente_id` 5625, e `GET operadores/clientes/5625` abriu a ficha com o mesmo documento. O `PUT .../acesso` liberou o acesso. Em seguida, `POST acessos/links` com o mesmo CNPJ respondeu 404 `CADASTRO_NAO_LOCALIZADO` ("o documento não identifica um cadastro ativo único"). Sem o link, o portal não grava a senha, e o cliente fica esperando a equipe.
- **Decisão da Souza Ribeiro (03/12/2026):** cliente antigo achado pelo CNPJ tem de entrar direto, sem passar pela equipe.
- **Pergunta 1:** o que faz o mesmo CNPJ ser "único" em `operadores/cadastro/cnpj` (devolve `cliente_id`) e "não único ou inativo" em `acessos/links`? A ficha 5625 está inativa, ou há outro cadastro com esse CNPJ fora do recorte do usuário técnico?
- **Pedido:** uma forma de emitir o link (ou gravar a senha) pela ficha que o operador já identificou, por exemplo `POST operadores/clientes/{cliente}/acesso/link`. Outra opção é a ficha do operador trazer a situação do cadastro (ativo ou inativo) e o `PUT` aceitar reativar com a permissão certa, para o portal resolver sem a equipe.

## Bairro na criação da ficha pelo operador (03/12/2026)

- **Situação (03/12/2026, 09h49, horário de Brasília):** `POST operadores/clientes` de um "Quero ser cliente" respondeu 422 `DADOS_INVALIDOS` em `bairro_id` (`request_id` f86d1e0427516ab2). O corpo levava só o CEP, como o contrato permite ("se omitir cidade_id, a API resolve o endereço pelo CEP").
- **O que o portal faz agora:** tenta de novo com a cidade do CEP e o `bairro_id` de `GET operadores/enderecos/referencias`, mas só quando já existe no G360 um bairro com o mesmo nome. Se o bairro não está cadastrado, o pedido fica para a equipe.
- **Pedido:** que `POST operadores/clientes` cadastre o bairro quando o serviço postal informar o nome, como `POST enderecos` já faz para o comprador. Assim o cliente novo não para por causa do bairro.

## Senha criada no cadastro: link recusado logo depois de liberar o acesso (03/12/2026)

O portal grava a senha que o cliente digita no "Quero ser cliente" assim: libera o acesso da ficha (`PUT operadores/clientes/{cliente}/acesso`, resposta 200), espera 4 segundos e chama `POST acessos/links` seguido de `POST acessos/senha`, tudo no servidor.

- Ficha 1885, às 16:35:58 UTC: `POST acessos/links` respondeu `CADASTRO_SEM_ACESSO` uns 4 segundos depois da liberação com 200.
- Na tentativa seguinte, às 17:22:43 UTC, respondeu `MUITAS_TENTATIVAS`.

Perguntas:
1. Quanto tempo depois da liberação o `acessos/links` passa a aceitar o documento?
2. As chamadas recusadas (`CADASTRO_SEM_ACESSO`) também contam no limite de 3 links por documento a cada 15 minutos?
3. É possível ter uma operação do operador ou do sistema que grave a senha inicial de uma ficha sem emitir link (o token é só um passo interno do portal), ou um limite separado para o link usado na hora do cadastro?

### Continuação (03/12/2026, 18:04 UTC)

- Ficha 1885: depois da recusa `MUITAS_TENTATIVAS` às 17:22:43 UTC, nenhuma chamada a `POST acessos/links` foi feita para esse documento. Às 18:04:28 UTC, 41 minutos depois, a chamada voltou a responder `MUITAS_TENTATIVAS`. O guia diz "3 emissões por documento em 15 minutos". Por quanto tempo o documento fica bloqueado depois de estourar o limite? Há como liberar pelo G360?
- O guia também diz "10 tentativas de gravar senha por IP em 15 minutos". Todo cadastro com senha do portal grava a senha pelo servidor (função do Supabase), então todos os clientes dividem o mesmo IP. Em campanha, mais de 10 cadastros em 15 minutos travam. Dá para aumentar esse limite para a loja, ou contar por chave de sistema em vez de IP?

## Restrição financeira e reenvio (04/12/2026) — resolvido pela Movimento
A Movimento informou a mudança da API (contrato 2026.12.03): cliente com restrição financeira entra e compra só à vista (`comprador.somente_a_vista`), `compra_bloqueada` vem sempre false, `GET opcoes` já filtra as condições, e `POST acessos/links` não recusa mais por situação financeira. Era a causa do caso da ficha 1885.
Ajustado no portal: sem trava por `compra_bloqueada`; aviso neutro "pagamento à vista"; `CONDICAO_INVALIDA` busca as opções de novo; `SEM_CONDICAO_DE_PAGAMENTO` trava o envio com a mensagem da loja; o cadastro não repete recusa definitiva, guarda e mostra o `Retry-After` do 429 e faz no máximo uma nova tentativa em 503.
Decisão da Souza Ribeiro: o portal continua tirando da lista as condições a prazo pelo limite de crédito/vencido e as escondidas pelo painel (só tira, nunca acrescenta; o G360 confere no servidor).
**Pendente:** mandar o arquivo do contrato `api-sistemas-externos-2026-12-03.yaml` para ficar na pasta `docs/g360/` (hoje temos o de 19/11).

## Pedido lançado pelo operador em nome do cliente (04/12/2026)
A Souza Ribeiro recebe muitos pedidos por WhatsApp (texto e áudio). O painel agora tem a aba **Pedidos do WhatsApp** (em teste): a IA lê a mensagem e monta a lista com os produtos e o preço do cliente (`POST operadores/produtos/precos`). Falta o último passo: hoje só a sessão do comprador faz `POST revisoes` e `POST pedidos`, e o login do operador não serve para comprar. Por isso a tela só entrega a lista para a equipe lançar no G360 à mão.
Pedido: uma operação do operador para revisar e gravar o pedido de um cliente da carteira dele (mesmo corpo de `revisoes`/`pedidos`, com `cliente`, `Idempotency-Key`, vendedor do operador e as mesmas pendências), respeitando os acessos do G360. Assim o pedido do WhatsApp cai no G360 sem redigitar.

## Coluna "Volume" = 1,00 em todos os itens do pedido do portal (07/12/2026)

- Operação: `POST pedidos`. Pedido de 06/12/2026 por volta de 23:30 (pedido_id 143826).
- O portal manda em cada item só o que o contrato prevê em `ItemEntrada`: `produto_id`, `quantidade` e `unidade` (null = unidade base). Não existe campo de volume no contrato.
- No G360, a aba Produtos do pedido mostra Volume 1,00 em todos os itens, qualquer que seja o produto ou a quantidade.
- Pergunta: quem preenche o Volume nos pedidos que entram pela API, e com qual regra? Deveria vir do cadastro do produto ou da embalagem escolhida? Se o portal tiver de informar algo, qual campo do contrato usar?

## Aba Ofertas: chave da API das integrações (07/12/2026)

- A aba Ofertas do portal está pronta e usa a rota `GET integracoes/v1/empresas/{empresa}/promocoes` (contrato `openapi-integracoes-promocoes.yaml`), sempre pela função `promocoes-g360` do Supabase, com o `cliente` tirado do `GET me` do comprador logado.
- Falta, para homologação e produção: a URL da API das integrações, o código da empresa e uma credencial com `produtos:ler` e `precos:ler`. A Souza Ribeiro cadastra direto nos segredos da função (`G360_INTEGRACOES_URL`, `G360_EMPRESA`, `G360_INTEGRACOES_CHAVE`), não por e-mail nem chat.
- Continuam valendo as perguntas 2 a 5 de "Promoções do G360 no portal B2B (23/11)": o `produto` e o `unidade_id` da rota são os mesmos `id` e `unidades[].id` do catálogo B2B? O `cliente` é o mesmo `comprador.codigo`? A rota aceita chamadas do servidor (sem Origin) e tem limite próprio por minuto?

## E-mail da ficha com mais de um endereço (11/12/2026)

- **Decisão da Souza Ribeiro:** quando um cliente antigo faz o cadastro no portal e a ficha já tem e-mail, o e-mail digitado no portal entra junto, no mesmo campo: `antigo@empresa.com; novo@empresa.com` (`PUT operadores/clientes/{cliente}` com `email`). O link de senha vai para o e-mail do portal; a nota e o boleto devem continuar chegando no e-mail antigo.
- **Pergunta 1:** o campo `email` da ficha aceita mais de um endereço separado por `;` pela API? (Já existem fichas assim, gravadas pelo Desktop.)
- **Pergunta 2:** a NF-e e o boleto do G360 vão para todos os endereços do campo, ou só para o primeiro?
- **Pergunta 3:** `POST acessos/links` devolve em `dados.email` o campo inteiro ("a; b")? Hoje a ponte escolhe o e-mail do cadastro do portal quando ele está na lista, senão o primeiro válido.
