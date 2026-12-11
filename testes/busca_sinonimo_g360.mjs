// node testes/busca_sinonimo_g360.mjs — Sinônimo do painel também vai para a busca do G360 (11/12/2026):
// "marmita" = "marmitex" acha o kit que só existe no G360 (sem nome no portal). Nomes fictícios.
import { indexar, definirSinonimos, variacoesSinonimo, nomeBate } from '../src/catalogo/busca.js';
indexar([{ codigo: '1', produto_id: 1, nome: 'Detergente Neutro Exemplo', categoria: 'X' }]);
definirSinonimos([{ termo: 'marmita', equivalentes: ['marmitex'] }, { termo: 'quentinha', equivalentes: ['marmitex'] }]);
const ok = (c, m) => { if (!c) { console.error('FALHOU:', m); process.exit(1); } };
ok(variacoesSinonimo('marmita').includes('marmitex'), `marmita → marmitex: ${variacoesSinonimo('marmita')}`);
ok(variacoesSinonimo('Marmitas isopor').includes('marmitex isopor'), `plural e outra palavra: ${variacoesSinonimo('Marmitas isopor')}`);
ok(variacoesSinonimo('marmitex').includes('marmita'), 'vale nos dois sentidos');
ok(nomeBate('quentinha', 'KIT MARMITEX 3 DIVISOES BASE + TAMPA EXEMPLO'), 'o kit do G360 passa no filtro do nome');
// Tem que falhar: palavra sem sinônimo não inventa variação, e o detergente não vira marmitex.
ok(variacoesSinonimo('detergente').length === 0, 'detergente sem variação');
ok(!nomeBate('marmita', 'Detergente Neutro Exemplo'), 'marmita não acha detergente');
console.log('ok');
