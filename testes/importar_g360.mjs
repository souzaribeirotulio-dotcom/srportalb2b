// Exportação de clientes do G360 (Windows-1252, cabeçalho com acentos) vira o arquivo 1 do lote (03/12/2026). Dados fictícios.
// Rodar: npx esbuild testes/importar_g360.mjs --bundle --platform=node --format=esm --define:import.meta.env='{}' --outfile=/tmp/t.mjs && node /tmp/t.mjs
import { lerCsv, clientesDoG360, clienteValido } from '../src/portal/precadastro.js';
const cab = 'Código;CPF/CNPJ;Nome;Telefone;Endereço;Número do endereço;Bairro;Cidade;UF;CEP;E-mail principal;Vendedor;Região;Inscrição Estadual;Tabela de preço;Nome fantasia;Vendedor 2;Data do cadastro';
const txt = cab + '\r\n9001;12.ABC.345/01DE-35;EMPRESA FICTICIA LTDA;;;;CENTRO;UBERLANDIA;MG;;x@example.invalid;LOJA;;;;Fictícia;;\n9002;123.456.789-09;PESSOA FICTICIA;;;;;ARAGUARI;MG;;;;;;;;;\n9003;;SEM DOC;;;;;UBERABA;MG;;;;;;;;;\n';
const t = new TextDecoder('windows-1252').decode(Buffer.from(txt, 'latin1'));
const g = clientesDoG360(lerCsv(t));
const ok = g.filter(clienteValido);
const falhas = [];
if (g.length !== 3) falhas.push('linhas');
if (ok.length !== 2) falhas.push('válidos');
if (ok[0].cliente !== 'Fictícia' || ok[1].cliente !== 'PESSOA FICTICIA') falhas.push('nome');
if (ok[1].cidade !== 'ARAGUARI') falhas.push('cidade');
if (clientesDoG360(lerCsv('cod_cliente;cliente;cnpj_cpf;cidade;ultima_compra\n1;a;12345678901;x;\n')) !== null) falhas.push('lote não é G360');
console.log(falhas.length ? 'FALHOU: ' + falhas.join(', ') : 'ok');
process.exit(falhas.length ? 1 : 0);
