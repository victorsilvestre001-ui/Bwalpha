// Páginas de venda por ramo (/contabilidade-para-caminhoneiro, -comercio, -prestador-de-servico).
// Montadas no servidor (boas para o Google) com os preços de precos.json. Cada promessa da página
// corresponde a algo que o app ou o plano já fazem de verdade.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (v) => (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: Number(v) % 1 ? 2 : 0, maximumFractionDigits: 2 });

const PAGINAS = {
  'contabilidade-para-caminhoneiro': {
    ramo: 'transporte', icone: 'caminhao', chip: 'Contabilidade para caminhoneiro',
    titulo: 'Contabilidade para caminhoneiro e MEI Caminhoneiro',
    descricao: 'Contabilidade online para caminhoneiro: MEI Caminhoneiro, nota do frete pelo celular, guia do mês no WhatsApp e controle do limite de faturamento.',
    h1: 'Você roda a estrada. <em>A papelada roda com a gente.</em>',
    texto: 'Peça a nota do frete pelo celular, receba a guia do mês no WhatsApp e acompanhe o limite do MEI Caminhoneiro sem susto. Tudo sem sair do caminhão.',
    dores: [
      ['Tenho medo de passar do limite do MEI e levar multa.', 'O app soma suas notas e mostra quanto ainda dá para faturar no ano. Se for passar, a gente prepara a mudança antes.'],
      ['Perco tempo parado para conseguir nota do frete.', 'Você manda origem, destino, contratante e valor pelo app. A equipe emite e a nota volta para você.'],
      ['Sempre esqueço guia e declaração.', 'A guia do mês chega no seu WhatsApp e a declaração anual do MEI já está inclusa no plano.'],
    ],
    passos: [['Fecha o plano pelo celular', 'Em 2 minutos. Depois manda CNH, comprovante de residência e os dados da atividade.'], ['A gente regulariza', 'Abre ou ajusta seu MEI Caminhoneiro (ou empresa no Simples) e cuida dos registros.'], ['Você só roda', 'Pede nota, paga a guia e fala com o contador pelo app.']],
    planos: [['mensal_mei', 'MEI Caminhoneiro', 'Para o autônomo com um caminhão, faturando até R$ 251.600 por ano.'], ['mensal_simples', 'Transportadora no Simples', 'Para quem passou do limite do MEI ou tem mais caminhões e motoristas.']],
    faq: [
      ['Caminhoneiro pode ser MEI?', 'Pode. Existe o MEI Caminhoneiro (Transportador Autônomo de Cargas), com limite de R$ 251.600 por ano, bem maior que o do MEI comum.'],
      ['E se eu passar do limite?', 'O app acompanha o faturamento pelas suas notas. Se for passar, a gente prepara a mudança para microempresa no Simples antes de virar problema.'],
      ['Como eu peço a nota do frete?', 'No app, toque em "Pedir nota do frete", preencha saída, destino, quem contratou e o valor. O pedido chega pronto para a equipe, que emite e devolve a nota.'],
      ['Preciso ir ao escritório?', 'Não. Contratação, documentos, notas e conversa com o contador são pelo celular.'],
    ],
    mini: ['Pedir nota do frete', [['Saindo de', 'Sorocaba/SP'], ['Indo para', 'Curitiba/PR'], ['Contratante', 'Transportes Exemplo Ltda'], ['Valor do frete', 'R$ 4.800,00']], 'Enviar para a equipe emitir'],
  },
  'contabilidade-para-comercio': {
    ramo: 'comercio', icone: 'loja', chip: 'Contabilidade para comércio',
    titulo: 'Contabilidade para comércio e loja',
    descricao: 'Contabilidade online para comércio: cupom e nota pelo app, notas de compra baixadas sozinhas, imposto do mês calculado e aviso de mudança de faixa do Simples.',
    h1: 'Você cuida do balcão. <em>A gente cuida do imposto.</em>',
    texto: 'Cupom e nota pelo celular, notas dos fornecedores chegando sozinhas e o imposto do mês calculado. E um aviso antes de você mudar de faixa e pagar mais.',
    dores: [
      ['Todo mês o imposto vem diferente e eu não entendo.', 'O app mostra o faturamento dos últimos 12 meses, a faixa do Simples em que você está e quanto falta para a próxima.'],
      ['Fornecedor manda nota e eu perco.', 'Com o certificado digital conectado, as notas de compra no seu CNPJ chegam sozinhas e ficam guardadas.'],
      ['Emitir cupom é complicado e caro.', 'Você vende e emite o cupom ou a nota pelo próprio app, no celular ou no computador do balcão.'],
    ],
    passos: [['Fecha o plano pelo celular', 'Em 2 minutos. Depois manda os dados da loja e os documentos por foto.'], ['A gente organiza', 'Abre ou assume sua empresa e liga a emissão de cupom e o certificado.'], ['Você acompanha', 'Vendas, compras, imposto e folha no app, com contador pelo WhatsApp.']],
    planos: [['mensal_simples', 'Comércio no Simples Nacional', 'Para loja, mercado, distribuidora e comércio em geral.'], ['mensal_mei', 'Comércio MEI', 'Para quem está começando e fatura até R$ 81 mil por ano.']],
    faq: [
      ['Consigo emitir cupom fiscal pelo app?', 'Sim. O app emite cupom (NFC-e) e nota (NF-e) depois que a equipe configura sua empresa e o certificado.'],
      ['Tenho funcionários, como fica?', 'A folha, as férias e o holerite são feitos por nós, por R$ 39 por funcionário ao mês.'],
      ['O que é mudar de faixa?', 'No Simples, o imposto sobe conforme o faturamento dos últimos 12 meses. O app avisa quando você está chegando perto da próxima faixa.'],
      ['Posso trocar de contador no meio do ano?', 'Pode. A gente pede os arquivos ao contador atual e cuida da transição.'],
    ],
    mini: ['Resumo do mês', [['Vendas do mês', 'R$ 21.340,00'], ['Compras de fornecedores', 'R$ 13.900,00'], ['Faixa do Simples', 'Faixa 1 · Anexo I'], ['Para a próxima faixa', 'faltam R$ 11.600']], 'Vender e emitir cupom'],
  },
  'contabilidade-para-prestador-de-servico': {
    ramo: 'servico', icone: 'maleta', chip: 'Contabilidade para prestador de serviço',
    titulo: 'Contabilidade para prestador de serviço',
    descricao: 'Contabilidade online para prestador de serviço: nota fiscal de serviço em 2 cliques, Fator R calculado para pagar menos imposto e orçamentos com link.',
    h1: 'Nota de serviço em 2 cliques e <em>o menor imposto possível.</em>',
    texto: 'Para TI, consultoria, design, marketing, saúde, manutenção e quem vive de serviço. A gente acompanha o Fator R para seus serviços pagarem a menor alíquota do Simples.',
    dores: [
      ['Pago 15,5% de imposto e acho muito.', 'Em muitos serviços, com o pró-labore no ponto certo (Fator R), a alíquota inicial cai para 6%. O app mostra o seu Fator R.'],
      ['Emitir nota na prefeitura é um sofrimento.', 'No app você escolhe o cliente, o valor e a descrição. Os clientes frequentes ficam salvos.'],
      ['Perco cliente por demorar a mandar orçamento.', 'Monte o orçamento no app e mande o link pelo WhatsApp. O cliente aprova com um toque.'],
    ],
    passos: [['Fecha o plano pelo celular', 'Em 2 minutos. Depois conta o que você faz e manda os documentos por foto.'], ['A gente enquadra', 'Escolhemos a atividade e o pró-labore que deixam o imposto mais baixo.'], ['Você emite e recebe', 'Nota e orçamento pelo app, imposto pronto e contador pelo WhatsApp.']],
    planos: [['mensal_simples', 'Serviços no Simples Nacional', 'Para quem fatura acima do MEI ou tem atividade que não pode ser MEI.'], ['mensal_mei', 'Serviços MEI', 'Para quem está começando, com atividade permitida no MEI.']],
    faq: [
      ['O que é Fator R?', 'É uma conta do Simples: quando o pró-labore e a folha somam 28% ou mais do faturamento, muitos serviços saem do Anexo V (a partir de 15,5%) e vão para o Anexo III (a partir de 6%).'],
      ['Sou MEI, serve para mim?', 'Se a sua atividade é permitida no MEI, temos o plano MEI. Se faturar mais ou a atividade não puder ser MEI, o plano do Simples é o ideal.'],
      ['Preciso de certificado digital?', 'Para emitir nota pelo app, sim. A gente ajuda a fazer o seu.'],
      ['Posso mandar orçamento pelo app?', 'Pode. Você monta o orçamento, manda o link e acompanha quem aprovou.'],
    ],
    mini: ['Nova nota de serviço', [['Cliente', 'Cliente Exemplo Ltda'], ['Serviço', 'Suporte de sistemas'], ['Valor', 'R$ 6.500,00'], ['Fator R', '31% · Anexo III']], 'Emitir nota'],
  },
};

const ICONES = `<svg width="0" height="0" style="position:absolute" aria-hidden="true">
  <symbol id="i-caminhao" viewBox="0 0 24 24"><path d="M3 6h11v10H3zM14 9h4l3 3v4h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/></symbol>
  <symbol id="i-loja" viewBox="0 0 24 24"><path d="M4 9l1.5-5h13L20 9M4 9h16v11H4zM10 20v-5h4v5"/></symbol>
  <symbol id="i-maleta" viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5h6v2M3 13h18"/></symbol>
  <symbol id="i-check" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></symbol>
  <symbol id="i-x" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></symbol>
  <symbol id="i-zap" viewBox="0 0 24 24"><path d="M3 21l1.7-5A9 9 0 1 1 8 19.3z"/></symbol>
</svg>`;
const LOGO = '<svg class="kv-logo" viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="kv-corpo" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#22a0b0"/><stop offset=".5" stop-color="#0f5562"/><stop offset="1" stop-color="#072830"/></linearGradient><linearGradient id="kv-lado" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0a3a43"/><stop offset="1" stop-color="#03161a"/></linearGradient><linearGradient id="kv-verde" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8dffd2"/><stop offset="1" stop-color="#18b47e"/></linearGradient><linearGradient id="kv-luz" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><clipPath id="kv-recorte"><path d="M24 4c11.6 0 20 7.6 20 18s-8.4 18-20 18c-2.8 0-5.2-.4-7.6-1.2L6.4 43.2l2.8-8.8C5.6 31.2 4 26.8 4 22 4 11.6 12.4 4 24 4z"/></clipPath></defs><g class="kv-flutua"><path d="M24 4c11.6 0 20 7.6 20 18s-8.4 18-20 18c-2.8 0-5.2-.4-7.6-1.2L6.4 43.2l2.8-8.8C5.6 31.2 4 26.8 4 22 4 11.6 12.4 4 24 4z" fill="url(#kv-lado)" transform="translate(1.6 2.2)"/><path class="kv-corpo" d="M24 4c11.6 0 20 7.6 20 18s-8.4 18-20 18c-2.8 0-5.2-.4-7.6-1.2L6.4 43.2l2.8-8.8C5.6 31.2 4 26.8 4 22 4 11.6 12.4 4 24 4z" fill="url(#kv-corpo)"/><g clip-path="url(#kv-recorte)"><ellipse cx="19" cy="9" rx="17" ry="8" fill="url(#kv-luz)"/><g transform="rotate(22)"><rect class="kv-reflexo" x="-30" y="-12" width="7" height="72" fill="#fff" opacity=".22"/></g></g><path d="M24 4c11.6 0 20 7.6 20 18s-8.4 18-20 18c-2.8 0-5.2-.4-7.6-1.2L6.4 43.2l2.8-8.8C5.6 31.2 4 26.8 4 22 4 11.6 12.4 4 24 4z" fill="none" stroke="#fff" stroke-opacity=".18" stroke-width=".8"/><path d="M15.2 22.4l6 6 12.4-12.4" stroke="#032920" stroke-opacity=".55" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round" transform="translate(.9 1.3)"/><path class="kv-check" d="M15.2 22.4l6 6 12.4-12.4" stroke="url(#kv-verde)" stroke-width="4.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g><style>.kv-flutua{transform-box:fill-box;transform-origin:center;animation:kvFlutua 4.5s ease-in-out infinite}.kv-check{stroke-dasharray:27;stroke-dashoffset:0;animation:kvCheck 1.1s cubic-bezier(.6,0,.2,1) both}.kv-reflexo{animation:kvReflexo 6s 1.4s ease-in-out infinite}@keyframes kvFlutua{0%,100%{transform:translateY(0) rotate(0)}50%{transform:translateY(-1.3px) rotate(-2deg)}}@keyframes kvCheck{0%,30%{stroke-dashoffset:27}100%{stroke-dashoffset:0}}@keyframes kvReflexo{0%{transform:translateX(0)}30%,100%{transform:translateX(78px)}}@media (prefers-reduced-motion:reduce){.kv-flutua,.kv-reflexo{animation:none}.kv-check{animation:none;stroke-dashoffset:0}}</style></svg>';
const ic = (n) => `<svg class="i"><use href="#i-${n}"/></svg>`;

function render(slug, tabela, site = '') {
  const p = PAGINAS[slug];
  if (!p) return null;
  const { escritorio = {}, servicos = {} } = tabela;
  const zap = (t) => `https://wa.me/${esc(escritorio.whatsapp || '')}?text=${encodeURIComponent(t)}`;
  const planos = p.planos.map(([id, nome, para]) => ({ id, nome, para, s: servicos[id] })).filter((x) => x.s);
  const principal = planos[0];
  const abertura = servicos.abertura_empresa && servicos.abertura_empresa.valor;
  const carencia = escritorio.carenciaMeses || 12;
  const url = `${site}/${slug}`;
  const cardPlano = (x, i) => `
    <div class="lp-plano ${i === 0 ? 'principal' : ''}">
      ${i === 0 ? '<span class="lp-selo">Mais escolhido no seu ramo</span>' : ''}
      <div class="lp-pnome">${esc(x.nome)}</div><p class="lp-ppara">${esc(x.para)}</p>
      <div class="lp-valor">R$ ${brl(x.s.valor)}<small>/mês</small></div>
      ${x.s.aberturaGratis && abertura ? `<div class="lp-brinde">${ic('check')} Abertura do CNPJ grátis (R$ ${brl(abertura)}) com contrato de ${carencia} meses</div>` : ''}
      <ul>${(x.s.itens || []).map((t) => `<li>${ic('check')}<span>${esc(t)}</span></li>`).join('')}</ul>
      <a class="lp-cta ${i === 0 ? '' : 'sec-claro'}" href="/contratar?plano=${esc(x.id)}&amp;ramo=${p.ramo}">Contratar ${esc(x.nome)}</a>
    </div>`;
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(p.titulo)} · ${esc(escritorio.nome || 'Kontavy')}</title>
<meta name="description" content="${esc(p.descricao)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:title" content="${esc(p.titulo)}">
<meta property="og:description" content="${esc(p.descricao)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${esc(url)}">
<meta name="theme-color" content="#0d3b44">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/ramo.css">
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: p.faq.map(([q, r]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: r } })) }).replace(/</g, '\\u003c')}</script>
</head>
<body>
${ICONES}
<header class="lp-topo"><div class="lp-wrap">
  <nav class="lp-nav"><a class="lp-marca" href="/">${LOGO}<b>konta<i>vy</i></b></a><a class="lp-zap" href="${zap(`Olá! Vi a página de ${p.chip.toLowerCase()} e quero tirar uma dúvida.`)}" target="_blank" rel="noopener">${ic('zap')} Falar no WhatsApp</a></nav>
  <div class="lp-hero"><div>
    <span class="lp-chip">${ic(p.icone)} ${esc(p.chip)}</span>
    <h1>${p.h1}</h1>
    <p>${esc(p.texto)}</p>
    ${principal ? `<div class="lp-ctas"><a class="lp-cta" href="/contratar?plano=${esc(principal.id)}&amp;ramo=${p.ramo}">Contratar a partir de R$ ${brl(Math.min(...planos.map((x) => x.s.valor)))}/mês</a><a class="lp-cta sec" href="#planos">Ver planos</a></div>` : ''}
    <div class="lp-prova"><span>${ic('check')} 100% pelo celular</span><span>${ic('check')} Contador de verdade</span><span>${ic('check')} Sem papelada</span></div>
  </div>
  <div class="lp-mini" aria-label="Exemplo da tela do app"><div class="lp-mcab"><b>${esc(p.mini[0])}</b><span>exemplo no app</span></div>
    <ul>${p.mini[1].map(([k, v]) => `<li><small>${esc(k)}</small>${esc(v)}</li>`).join('')}</ul>
    <span class="lp-mbtn">${esc(p.mini[2])}</span></div>
  </div>
</div></header>
<main>
  <section class="lp-sec lp-wrap"><h2>A gente conhece o seu dia a dia</h2><p class="lp-sub">As dúvidas que mais ouvimos de quem é do seu ramo</p>
    <div class="lp-g3">${p.dores.map(([q, r]) => `<div class="lp-dor"><div class="q">${ic('x')}<span>"${esc(q)}"</span></div><div class="r">${ic('check')}<span>${esc(r)}</span></div></div>`).join('')}</div></section>
  <section class="lp-sec lp-wrap"><h2>Como funciona</h2><p class="lp-sub">Do primeiro contato até a primeira nota, sem sair de casa</p>
    <div class="lp-g3">${p.passos.map(([t, d], i) => `<div class="lp-passo"><span class="n">${i + 1}</span><b>${esc(t)}</b><p>${esc(d)}</p></div>`).join('')}</div></section>
  <section class="lp-sec lp-wrap" id="planos"><h2>Planos para o seu ramo</h2><p class="lp-sub">Sem taxa escondida. O valor já inclui o app.</p>
    <div class="lp-planos">${planos.map(cardPlano).join('')}</div></section>
  <section class="lp-sec lp-wrap lp-faq"><h2>Perguntas de quem é do ramo</h2>
    ${p.faq.map(([q, r]) => `<details><summary>${esc(q)}</summary><p>${esc(r)}</p></details>`).join('')}</section>
  <section class="lp-final"><div class="lp-wrap"><h2>Pronto para tirar a papelada da sua frente?</h2>
    ${principal ? `<a class="lp-cta" href="/contratar?plano=${esc(principal.id)}&amp;ramo=${p.ramo}">Contratar agora</a>` : ''}<a class="lp-cta sec" href="${zap(`Olá! Vi a página de ${p.chip.toLowerCase()} e quero tirar uma dúvida.`)}" target="_blank" rel="noopener">Tirar dúvidas no WhatsApp</a></div></section>
</main>
<footer class="lp-rod"><div class="lp-wrap">${esc(escritorio.razaoSocial || escritorio.nome || '')}${escritorio.cnpj ? ` · CNPJ ${esc(escritorio.cnpj)}` : ''} · <a href="/">Página inicial</a> · <a href="/privacidade">Privacidade</a>
  <div class="lp-outros">Também atendemos: ${Object.entries(PAGINAS).filter(([s]) => s !== slug).map(([s, o]) => `<a href="/${s}">${esc(o.chip.replace('Contabilidade para ', ''))}</a>`).join(' · ')}</div></div></footer>
</body>
</html>`;
}

module.exports = { PAGINAS, render };
