// node testes/documento_digitos.mjs — CPF/CNPJ com dígito errado é barrado no formulário (12/12/2026). Números fictícios.
globalThis.window = globalThis; globalThis.document = { querySelector: () => null };
const ok = (c, m) => { if (!c) { console.error('FALHOU:', m); process.exit(1); } };
const src = (await import('node:fs')).readFileSync(new URL('../src/portal/cadastro.js', import.meta.url), 'utf8');
const corpo = src.slice(src.indexOf('export function digitosConferem'), src.indexOf('/** Situação do documento no portal:'));
const digitosConferem = new Function(`${corpo.replace('export ', '')}; return digitosConferem;`)();
ok(digitosConferem('11.222.333/0001-81'), 'CNPJ válido passa');
ok(digitosConferem('529.982.247-25'), 'CPF válido passa');
ok(digitosConferem('12ABC34501DE35'), 'CNPJ com letras (formato novo) passa');
// Tem que falhar:
ok(!digitosConferem('11.222.333/0001-55'), 'CNPJ com dígito errado barra');
ok(!digitosConferem('529.982.247-24'), 'CPF com dígito errado barra');
ok(!digitosConferem('00000000000000'), 'tudo igual barra');
console.log('ok');
