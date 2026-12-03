/* Souzinha — conversa de verdade via endpoint seguro; sem pesquisa automática */
(function(){
'use strict';
if(document.getElementById('souzinha-widget'))return;
const root=document.createElement('div');root.id='souzinha-widget';
root.innerHTML=[
 '<button type="button" class="sz-fab" aria-label="Conversar com a Souzinha" aria-expanded="false" aria-controls="sz-panel">',
 '<span class="sz-tip">Posso ajudar com suas compras?</span>',
 '<img src="/assets/souzinha-sac.svg" alt="" loading="lazy"><span class="sz-online" aria-hidden="true"></span></button>',
 '<section id="sz-panel" class="sz-panel" role="dialog" aria-label="Conversa com a Souzinha" aria-modal="false">',
 '<div class="sz-head"><span class="sz-avatar"><img src="/assets/souzinha-sac.svg" alt=""></span><div class="sz-head-txt"><strong>Souzinha</strong><small>Assistente virtual · Souza Ribeiro</small></div><button type="button" class="sz-close" aria-label="Fechar conversa">×</button></div>',
 '<div class="sz-messages" role="log" aria-live="polite" aria-relevant="additions text"></div>',
 '<div class="sz-actions" aria-label="Acessos rápidos"><button type="button" class="sz-chip sz-chip-human" data-sz="humano">🟢 WhatsApp humano</button><button type="button" class="sz-chip" data-sz="buscar">🔎 Buscar produto</button><button type="button" class="sz-chip" data-sz="lista">🔁 Produtos recorrentes</button><button type="button" class="sz-chip" data-sz="pedidos">🧾 Meus pedidos</button><button type="button" class="sz-chip" data-sz="ajuda">💬 Como comprar</button></div>',
 '<form class="sz-form"><input class="sz-input" type="text" maxlength="600" autocomplete="off" placeholder="Converse com a Souzinha..." aria-label="Escreva para a Souzinha"><button class="sz-send" type="submit" aria-label="Enviar mensagem">➤</button></form>',
 '<div class="sz-footnote">A Souzinha orienta sua compra. Preços e estoque são confirmados no portal.</div>',
 '</section>'
].join('');
document.body.appendChild(root);
const fab=root.querySelector('.sz-fab'),panel=root.querySelector('.sz-panel'),closeBtn=root.querySelector('.sz-close'),messages=root.querySelector('.sz-messages');
const form=root.querySelector('.sz-form'),input=root.querySelector('.sz-input'),sendBtn=root.querySelector('.sz-send');
const history=[];
let opened=false,busy=false,formerFocus=null;

let relRecente=false;
function say(text,me){
 const el=document.createElement('div');
 el.className='sz-msg'+(me?' sz-me':'');
 el.textContent=text;
 messages.appendChild(el);
 scroll();
 return el;
}
function scroll(){requestAnimationFrame(()=>{messages.scrollTop=messages.scrollHeight})}
function open(){
 formerFocus=document.activeElement;
 root.classList.add('sz-open');
 document.body.classList.add('sz-chat-open');
 fab.setAttribute('aria-expanded','true');
 panel.setAttribute('aria-modal',matchMedia('(max-width:700px)').matches?'true':'false');
 if(!opened){
  say('Olá! 😊 Sou o Souzinha, seu assistente de compras da Souza Ribeiro. Posso ajudar a montar uma lista de produtos para sua empresa. O que você precisa?');
  opened=true;
 }
 // No celular, não levantar o teclado antes de o comprador pedir.
 if(!matchMedia('(max-width:700px)').matches)input.focus({preventScroll:true});
 encaixar();
 scroll();
}
// No celular, a janela acompanha a parte visível da tela: quando o teclado sobe, ela encolhe
// em vez de a página de trás rolar.
const vv=window.visualViewport;
function encaixar(){
 if(!vv||!root.classList.contains('sz-open')||!matchMedia('(max-width:700px)').matches){panel.style.top=panel.style.height='';return;}
 panel.style.top=vv.offsetTop+'px';panel.style.height=vv.height+'px';
 scroll();
}
if(vv){vv.addEventListener('resize',encaixar);vv.addEventListener('scroll',encaixar);}
function close(){
 root.classList.remove('sz-open');
 panel.style.top=panel.style.height='';
 document.body.classList.remove('sz-chat-open');
 fab.setAttribute('aria-expanded','false');
 (formerFocus&&formerFocus.isConnected?formerFocus:fab).focus({preventScroll:true});
}
// Sem login não há relatório, pedidos nem Minha Lista: o Souzinha pede para entrar (o portal informa com logado()).
const logado=()=>window.SouzinhaPortal?.logado?window.SouzinhaPortal.logado():true;
const PRIVADAS=/^(rel|ped|lista)/;
// Relatório de compras oculto (decisão da Souza Ribeiro em 03/12/2026): só volta para clientes que pedirem.
const RELATORIO_LIBERADO=false;
function navigate(section){
 close();
 if(window.SouzinhaPortal?.navigate)window.SouzinhaPortal.navigate(section);
 else document.querySelector('[data-v="'+section+'"]')?.click();
}
function search(q){
 close();
 if(window.SouzinhaPortal?.search)window.SouzinhaPortal.search(q);
 else{
  const inputSearch=document.getElementById('q');
  document.querySelector('[data-v="cat"]')?.click();
  if(inputSearch){inputSearch.value=q;inputSearch.dispatchEvent(new Event('input',{bubbles:true}));}
 }
}
function suggest(query){
 if(!query||typeof query!=='string')return;
 const b=document.createElement('button');
 b.type='button';b.className='sz-suggestion';b.textContent='🔎 Ver no catálogo: '+query.slice(0,65);
 b.addEventListener('click',()=>search(query));
 messages.appendChild(b);scroll();
}


// Canal oficial informado pela Souza Ribeiro. Este link não repassa dados do comprador.
const SOUZINHA_WHATSAPP='https://wa.me/553425895323';
function humanRequested(message){
 const s=String(message||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 return /\b(whats(?:app)?|telefone|atendimento humano|pessoa de verdade|atendente|falar com (?:um |uma |o |a )?(?:humano|pessoa|vendedor|gerente|gerencia|equipe)|contato da empresa|contato do vendedor|suporte humano)\b/.test(s);
}
function showWhatsApp(){
 const a=document.createElement('a');
 a.className='sz-whatsapp-link';
 a.href=SOUZINHA_WHATSAPP;
 a.target='_blank';
 a.rel='noopener noreferrer';
 a.innerHTML='<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="currentColor" focusable="false"><path d="M20.52 3.48A11.89 11.89 0 0 0 12.04 0C5.43 0 .05 5.38.05 12c0 2.11.55 4.18 1.6 6L0 24l6.16-1.62A11.94 11.94 0 0 0 12.04 24C18.65 24 24 18.62 24 12a11.9 11.9 0 0 0-3.48-8.52ZM12.04 21.97c-1.83 0-3.62-.5-5.18-1.45l-.37-.22-3.64.96.97-3.54-.24-.38A9.93 9.93 0 0 1 2.08 12c0-5.5 4.47-9.97 9.96-9.97a9.9 9.9 0 0 1 7.05 2.92A9.89 9.89 0 0 1 21.97 12c0 5.5-4.46 9.97-9.93 9.97Zm5.47-7.46c-.3-.15-1.78-.87-2.06-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.95 1.17-.17.2-.35.23-.65.08-.3-.15-1.27-.47-2.42-1.49-.9-.8-1.5-1.78-1.67-2.08-.18-.3-.02-.46.13-.61.14-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.38-.03-.53-.07-.15-.67-1.63-.93-2.23-.24-.58-.49-.5-.67-.51l-.57-.01c-.2 0-.53.08-.8.38-.28.3-1.05 1.02-1.05 2.5 0 1.48 1.08 2.91 1.23 3.11.15.2 2.13 3.24 5.15 4.55.72.31 1.28.5 1.72.64.72.23 1.38.2 1.9.12.58-.09 1.78-.73 2.03-1.43.25-.7.25-1.3.18-1.43-.08-.12-.28-.2-.58-.35Z"/></svg><span>Falar com um atendente no WhatsApp</span>';
 a.setAttribute('aria-label','Abrir WhatsApp da Souza Ribeiro em nova aba');
 messages.appendChild(a);scroll();
}
function helpHuman(){
 say('Claro! Você pode falar diretamente com a equipe da Souza Ribeiro pelo WhatsApp oficial (34) 2589-5323. Clique abaixo para abrir a conversa.');
 showWhatsApp();
}

function productCards(codes){
 const api=window.SouzinhaPortal;
 if(!api||!Array.isArray(codes))return;
 const products=[...new Set(codes)].slice(0,6).map(c=>api.product(c)).filter(Boolean);
 if(!products.length)return;
 const wrapper=document.createElement('section');
 wrapper.className='sz-products';
 const top=document.createElement('div');top.className='sz-products-title';top.textContent='Produtos que podem te atender';wrapper.appendChild(top);
 const list=document.createElement('div');list.className='sz-products-list';wrapper.appendChild(list);
 function makeButton(label,action,klass){
  const b=document.createElement('button');b.type='button';b.textContent=label;b.className=klass||'';
  b.addEventListener('click',action);return b;
 }
 function makeCard(p,index){
  const row=document.createElement('div');row.className='sz-product-card';
  if(index>=3)row.hidden=true;
  const image=document.createElement('img');image.className='sz-product-img';image.loading='lazy';image.alt=p.name;image.referrerPolicy='no-referrer';
  image.src=p.image;
  image.onerror=function(){this.onerror=null;this.style.display='none'};
  row.appendChild(image);
  const details=document.createElement('div');details.className='sz-product-details';
  const name=document.createElement('div');name.className='sz-product-name';name.textContent=p.name;details.appendChild(name);
  const code=document.createElement('small');code.textContent='Cód. '+p.code+' · '+p.unit;details.appendChild(code);
  if(p.price){const price=document.createElement('b');price.className='sz-product-price';price.textContent=p.price;details.appendChild(price)}
  const actions=document.createElement('div');actions.className='sz-product-actions';
  actions.appendChild(makeButton('+ Carrinho',()=>{close();api.addCart(p.code)},'sz-product-buy'));
  actions.appendChild(makeButton('🔁 Produtos recorrentes',()=>{close();api.addList(p.code)},'sz-product-save'));
  actions.appendChild(makeButton('Ver',()=>{close();api.view(p.code)},'sz-product-view'));
  details.appendChild(actions);row.appendChild(details);list.appendChild(row);
 }
 products.forEach(makeCard);
 if(products.length>3){
  const expand=makeButton('Ver mais '+(products.length-3)+' produtos',()=>{
   list.querySelectorAll('.sz-product-card[hidden]').forEach(x=>x.hidden=false);
   expand.remove();scroll();
  },'sz-products-expand');
  wrapper.appendChild(expand);
 }
 const saveAll=makeButton('🔁 Adicionar opções aos Produtos recorrentes',()=>{close();api.addMany(products.map(x=>x.code))},'sz-products-all');
 wrapper.appendChild(saveAll);
 messages.appendChild(wrapper);scroll();
}

function setBusy(v){
 busy=v;sendBtn.disabled=v;input.disabled=v;
 root.classList.toggle('sz-busy',v);
}
async function chat(text){
 if(busy)return;
 const message=text.trim().slice(0,600);
 if(!message)return;
 say(message,true);
 input.value='';
 if(humanRequested(message)){helpHuman();return;}
 // Relatório de compras: os números saem dos pedidos, pela API, nunca da IA.
 const nomesMes=['janeiro','fevereiro','mar[cç]o','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
 const pedeRel=/relat[oó]rio|o que (eu )?(j[aá] )?comprei|quanto (eu )?(j[aá] )?gastei|minhas compras|hist[oó]rico de compras/i.test(message);
 const falaMes=/\bm[eê]s\b/i.test(message)||nomesMes.some(n=>new RegExp('\\b'+n+'\\b','i').test(message));
 // Relatório oculto por enquanto (decisão da Souza Ribeiro em 03/12/2026): só para quem pedir.
 if(RELATORIO_LIBERADO&&(pedeRel||(relRecente&&falaMes))){
  let mes=null; nomesMes.forEach((n,i)=>{if(new RegExp('\\b'+n+'\\b','i').test(message))mes=i+1;});
  if(!mes&&/\b(deste|desse|este|esse|do|s[oó] do|m[eê]s atual)\s*m[eê]s\b|\bm[eê]s\b/i.test(message))mes=new Date().getMonth()+1;
  const nome=mes?['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'][mes-1]:null;
  if(!logado()){
   const m=say('Para ver o relatório das suas compras, primeiro entre no portal com o seu CPF ou CNPJ e a senha. Assim que entrar, eu abro o relatório para você. Ainda não compra com a gente? Toque em Quero ser cliente.');
   const b=document.createElement('button');b.type='button';b.className='sz-chip';b.textContent='🔐 Entrar e ver o relatório';b.addEventListener('click',()=>navigate(mes?'rel:'+mes:'rel'));
   const c=document.createElement('button');c.type='button';c.className='sz-chip';c.textContent='📝 Quero ser cliente';c.addEventListener('click',()=>navigate('cadastro'));
   m.appendChild(document.createElement('br'));m.appendChild(b);m.appendChild(c);relRecente=true;history.push({role:'user',content:message},{role:'assistant',content:m.firstChild?.textContent||''});scroll();return;
  }
  const m=say(mes?`Claro! Aqui está o relatório de ${nome}, com o que você comprou pelo portal no mês, separado por departamento. Dá para imprimir ou salvar em PDF.`:'Claro! Montei o relatório com tudo o que você comprou pelo portal no ano, mês a mês e por departamento (limpeza, descartáveis, copa…). Dá para imprimir ou salvar em PDF.');
  const b=document.createElement('button');b.type='button';b.className='sz-chip';b.textContent=mes?`📊 Abrir relatório de ${nome}`:'📊 Abrir meu relatório';b.addEventListener('click',()=>navigate(mes?'rel:'+mes:'rel'));
  m.appendChild(document.createElement('br'));m.appendChild(b);relRecente=true;history.push({role:'user',content:message},{role:'assistant',content:m.firstChild?.textContent||''});scroll();return;
 }
 relRecente=false;
 const oldHistory=history.slice(-12);
 const typing=say('O Souzinha está escrevendo…');
 typing.classList.add('sz-typing');
 setBusy(true);
 try{
  const context=oldHistory.filter(x=>x.role==='user').slice(-3).map(x=>x.content).join(' ');
  const candidates=window.SouzinhaPortal?.candidates?.(context+' '+message)||[];
  const ctrl=new AbortController();
  const timer=setTimeout(()=>ctrl.abort(),19000);
  // Assistente pela camada de serviços (na demonstração, resposta simulada sem IA externa).
  let data={};
  try{data=await window.Servicos.assistentePerguntar({message,history:oldHistory,candidates})||{}}
  catch(e){data={error:e.message}}
  finally{clearTimeout(timer)}
  const response={ok:!!data.reply};
  typing.classList.remove('sz-typing');
  if(!response.ok||!data.reply){
   typing.textContent=data.error||'Não consegui responder agora. Tente novamente em instantes.';
   typing.classList.add('sz-error');
   return;
  }
  typing.textContent=data.reply;
  history.push({role:'user',content:message},{role:'assistant',content:data.reply});
  if(history.length>16)history.splice(0,history.length-16);
  // A IA nem sempre marca contact_support: também reconhecemos quando a própria
  // resposta oferece o WhatsApp para garantir um botão de verdade, não só texto.
  if(data.contact_support || /\b(whats(?:app)?|wa\.me\/553425895323|2589[-\s]?5323)\b/i.test(data.reply) || humanRequested(data.reply))showWhatsApp();
  if(data.action&&!(!RELATORIO_LIBERADO&&String(data.action).startsWith('relatorio'))){
   const mesN=Number(String(data.action).split(':')[1])||null;
   const nomes=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
   const alvo={relatorio:['📊 Abrir meu relatório','rel'],pedidos:['🧾 Abrir Meus pedidos','ped'],lista:['🔁 Abrir Produtos recorrentes','lista'],carrinho:['🛒 Abrir o carrinho','carrinho'],cadastro:['📝 Quero ser cliente','cadastro']}[data.action]||(mesN?[`📊 Abrir relatório de ${nomes[mesN-1]}`,'rel:'+mesN]:null);
   if(alvo&&!logado()&&PRIVADAS.test(alvo[1]))alvo[0]='🔐 Entrar para ver';
   if(alvo){const b=document.createElement('button');b.type='button';b.className='sz-chip';b.textContent=alvo[0];b.addEventListener('click',()=>navigate(alvo[1]));typing.appendChild(document.createElement('br'));typing.appendChild(b);}
   relRecente=String(data.action).startsWith('relatorio');
  }
  if(data.product_codes?.length)productCards(data.product_codes);
  else if(data.search_query)suggest(data.search_query);
 }catch(e){
  typing.classList.remove('sz-typing');
  typing.classList.add('sz-error');
  typing.textContent=e?.name==='AbortError'?'A resposta demorou mais que o esperado. Pode tentar de novo?':'Não consegui conectar com a IA agora. Pode tentar novamente?';
 }finally{setBusy(false);scroll()}
}
fab.addEventListener('click',open);
closeBtn.addEventListener('click',close);
form.addEventListener('submit',e=>{e.preventDefault();chat(input.value)});
root.querySelectorAll('[data-sz]').forEach(b=>b.addEventListener('click',()=>{
 const a=b.dataset.sz;
 if(a==='lista')return navigate('lista');
 if(a==='pedidos')return navigate('ped');
 if(a==='relatorio'&&RELATORIO_LIBERADO)return navigate('rel');
 if(a==='humano')return helpHuman();
 if(a==='buscar'){input.focus({preventScroll:true});return chat('Você pode me ajudar a encontrar um produto?');}
 if(a==='ajuda')return chat('Como faço para comprar pelo portal?');
}));
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&root.classList.contains('sz-open'))close()});
document.addEventListener('focusin',e=>{
 if(!root.classList.contains('sz-open')||!matchMedia('(max-width:700px)').matches)return;
 if(!panel.contains(e.target))closeBtn.focus({preventScroll:true});
});
})();
