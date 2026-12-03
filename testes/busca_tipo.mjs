// Primeira palavra = tipo do produto: "cabo vassoura" mostra os cabos antes das vassouras com cabo (03/12/2026).
import { indexar, buscarLocal } from '../src/catalogo/busca.js';
const L=[['106353','Vassoura Lava Onibus Plus com Cabo 1,80 Andrade','Limpeza'],['106420','Vassoura Lava Piso(Limpa Azulejo) com Cabo','Limpeza'],['0000934','Vassoura Meu Lar 40cm (Sem Cabo) Sanches','Limpeza'],
['710','Cabo Madeira Plastificado (1,50MT) Sanches','Limpeza'],['23155','Cabo Metálico Azul 1,40 Perfect','Limpeza'],['103153','Cabo Alumínio 1,50MT com Rosca/Pend 7/8 Estriado','Limpeza'],
['0670','Cabo Hdmi Hdmi x Hdmi 2.0 4K','Eletrônicos & Informática'],['972337','Cabo para Mop Giratorio 1,60m Perfect','Limpeza'],['96754','Vassoura Multiuso Verde (Com Cabo) Bettanin','Limpeza'],
['1','Papel Toalha Interfolhado 1000 fls','Descartáveis'],['2','Papel Higiênico Rolão 300m','Descartáveis'],['3','Papel Toalha Bobina 200m','Descartáveis'],['4','Papel Toalha Interfolhado 2000','Descartáveis'],['5','Toalha de Papel Cozinha','Descartáveis']];
indexar(L.map(([codigo,nome,categoria],i)=>({codigo,nome,categoria,produto_id:i})));
const r=buscarLocal('cabo vassoura').map(x=>x.nome);
const i=r.findIndex(n=>n.startsWith('Vassoura'));
const ok=r.slice(0,4).every(n=>n.startsWith('Cabo'))&&i===4&&!r.some(n=>n.includes('Hdmi'));
console.log(ok?'busca pelo tipo: todos os testes passaram.':'FALHOU: '+r.join(' | '));if(!ok)process.exit(1);
const s1=buscarLocal('cabo').map(x=>x.nome); const j=s1.findIndex(n=>n.startsWith('Vassoura'));
if(!(j>0&&s1.slice(0,j).every(n=>n.startsWith('Cabo'))&&s1.slice(j).every(n=>!n.startsWith('Cabo')))){console.log('FALHOU cabo: '+s1.join(' | '));process.exit(1);}
console.log('cabo sozinho: ok');
