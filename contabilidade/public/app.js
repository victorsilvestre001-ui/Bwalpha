const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);
const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const data = (d) => d ? String(d).slice(0, 10).split('-').reverse().join('/') : '—';
const ROTULO = { urgente: 'Urgente', atencao: 'Verificar', rotina: 'Rotina', ok: 'Em dia' };
const icone = (id) => `<svg class="i"><use href="#i-${id}"/></svg>`;
let atual = null;
let config = { escritorio: {}, servicos: {}, ia: false };
let conversa = [];

// Serviços mostrados na grade (o preço vem de precos.json pelo id).
const SERVICOS = [
  { id: 'mensal_simples', icone: 'grafico', titulo: 'Contabilidade mensal', texto: 'Impostos, folha, declarações e balanço em dia, com um contador acompanhando sua empresa.', mensal: true },
  { id: 'mensal_mei', icone: 'usuario', titulo: 'MEI', texto: 'Guias mensais, declaração anual, controle do limite e migração para ME quando chegar a hora.', mensal: true },
  { id: 'regularizar_inapto', icone: 'escudo', titulo: 'Regularização de CNPJ', texto: 'CNPJ inapto, suspenso ou com declarações atrasadas volta a funcionar e emitir nota.' },
  { id: null, icone: 'pessoas', titulo: 'Departamento pessoal', texto: 'Admissões, folha, férias, 13º, rescisões, eSocial e FGTS Digital sem erro.', obs: 'Incluso no plano Simples' },
  { id: 'transacao_pgfn', icone: 'moeda', titulo: 'Dívidas e parcelamentos', texto: 'Negociação na PGFN com desconto de juros e multa e parcelamento na Receita e no Simples.' },
  { id: 'certidoes', icone: 'certidao', titulo: 'Certidões negativas', texto: 'Federal, FGTS, trabalhista, estadual e municipal para licitações, bancos e contratos.' },
];
const PLANOS = [
  { id: 'mensal_mei', titulo: 'MEI', desc: 'Para o microempreendedor individual' },
  { id: 'mensal_simples', titulo: 'Simples Nacional', desc: 'Para micro e pequenas empresas' },
  { id: 'mensal_presumido', titulo: 'Lucro Presumido', desc: 'Para empresas que faturam mais' },
];

// Logo Kontavy: balão de conversa com um ✓ verde (atendimento pelo WhatsApp, empresa em dia).
const LOGO_SVG = '<svg class="monograma" viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="kv-corpo" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#22a0b0"/><stop offset=".5" stop-color="#0f5562"/><stop offset="1" stop-color="#072830"/></linearGradient><linearGradient id="kv-lado" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0a3a43"/><stop offset="1" stop-color="#03161a"/></linearGradient><linearGradient id="kv-verde" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8dffd2"/><stop offset="1" stop-color="#18b47e"/></linearGradient><linearGradient id="kv-luz" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><clipPath id="kv-recorte"><path d="M24 4c11.6 0 20 7.6 20 18s-8.4 18-20 18c-2.8 0-5.2-.4-7.6-1.2L6.4 43.2l2.8-8.8C5.6 31.2 4 26.8 4 22 4 11.6 12.4 4 24 4z"/></clipPath></defs><g class="kv-flutua"><path d="M24 4c11.6 0 20 7.6 20 18s-8.4 18-20 18c-2.8 0-5.2-.4-7.6-1.2L6.4 43.2l2.8-8.8C5.6 31.2 4 26.8 4 22 4 11.6 12.4 4 24 4z" fill="url(#kv-lado)" transform="translate(1.6 2.2)"/><path class="kv-corpo" d="M24 4c11.6 0 20 7.6 20 18s-8.4 18-20 18c-2.8 0-5.2-.4-7.6-1.2L6.4 43.2l2.8-8.8C5.6 31.2 4 26.8 4 22 4 11.6 12.4 4 24 4z" fill="url(#kv-corpo)"/><g clip-path="url(#kv-recorte)"><ellipse cx="19" cy="9" rx="17" ry="8" fill="url(#kv-luz)"/><g transform="rotate(22)"><rect class="kv-reflexo" x="-30" y="-12" width="7" height="72" fill="#fff" opacity=".22"/></g></g><path d="M24 4c11.6 0 20 7.6 20 18s-8.4 18-20 18c-2.8 0-5.2-.4-7.6-1.2L6.4 43.2l2.8-8.8C5.6 31.2 4 26.8 4 22 4 11.6 12.4 4 24 4z" fill="none" stroke="#fff" stroke-opacity=".18" stroke-width=".8"/><path d="M15.2 22.4l6 6 12.4-12.4" stroke="#032920" stroke-opacity=".55" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round" transform="translate(.9 1.3)"/><path class="kv-check" d="M15.2 22.4l6 6 12.4-12.4" stroke="url(#kv-verde)" stroke-width="4.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g><style>.kv-flutua{transform-box:fill-box;transform-origin:center;animation:kvFlutua 4.5s ease-in-out infinite}.kv-check{stroke-dasharray:27;stroke-dashoffset:0;animation:kvCheck 1.1s cubic-bezier(.6,0,.2,1) both}.kv-reflexo{animation:kvReflexo 6s 1.4s ease-in-out infinite}@keyframes kvFlutua{0%,100%{transform:translateY(0) rotate(0)}50%{transform:translateY(-1.3px) rotate(-2deg)}}@keyframes kvCheck{0%,30%{stroke-dashoffset:27}100%{stroke-dashoffset:0}}@keyframes kvReflexo{0%{transform:translateX(0)}30%,100%{transform:translateX(78px)}}@media (prefers-reduced-motion:reduce){.kv-flutua,.kv-reflexo{animation:none}.kv-check{animation:none;stroke-dashoffset:0}}</style></svg>';

function linkZap(texto) {
  const n = config.escritorio.whatsapp || '';
  return `https://wa.me/${n}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`;
}

function fone(n) {
  const d = String(n || '').replace(/^55/, '');
  return d.length >= 10 ? `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}` : d;
}

function aplicaConfig() {
  const e = config.escritorio || {};
  const raiz = document.documentElement.style;
  if (e.corPrincipal) raiz.setProperty('--marca', e.corPrincipal);
  if (e.corDestaque) raiz.setProperty('--destaque', e.corDestaque);
  $$('[data-logo]').forEach((el) => {
    el.innerHTML = e.logoUrl
      ? `<img src="${esc(e.logoUrl)}" alt="${esc(e.nome)}">`
      : `${LOGO_SVG}<span class="wm"><b>konta<i>vy</i></b><small>Contabilidade digital</small></span>`;
  });
  const valores = { nome: e.nome, razao: e.razaoSocial, email: e.email, cidade: e.cidade, cnpj: e.cnpj, fone: fone(e.whatsapp), desde: e.fundacao };
  $$('[data-e]').forEach((el) => { el.textContent = valores[el.dataset.e] || ''; });
  $$('[data-link="whatsapp"]').forEach((a) => { a.href = linkZap('Olá! Vim pelo site e gostaria de falar com a contabilidade.'); });
  $$('[data-link="email"]').forEach((a) => { a.href = `mailto:${e.email || ''}`; });
  $$('[data-link="fone"]').forEach((a) => { a.href = `tel:+${e.whatsapp || ''}`; });
  $$('[data-zap]').forEach((a) => { a.href = linkZap(a.dataset.zap); });
  $$('[data-preco]').forEach((el) => {
    const s = config.servicos[el.dataset.preco];
    el.textContent = s ? brl(s.valor) : 'sob consulta';
  });
  $$('[data-se-ia]').forEach((el) => { el.hidden = !config.ia; });
  // Abertura grátis com carência: parcela = abertura ÷ meses de carência
  const meses = Number(config.escritorio && config.escritorio.carenciaMeses) || 12;
  const abertura = config.servicos.abertura_empresa;
  const parcela = abertura ? Math.round(abertura.valor / meses * 100) / 100 : 0;
  $$('[data-carencia-meses]').forEach((el) => { el.textContent = meses; });
  $$('[data-carencia-parcela]').forEach((el) => { el.textContent = brl(parcela); });
  $$('[data-carencia-exemplo]').forEach((el) => { el.textContent = brl(parcela * 4); });
  $('#ano').textContent = new Date().getFullYear();

  $('#gradeServicos').innerHTML = SERVICOS.map((s, n) => {
    const p = s.id && config.servicos[s.id];
    return `<div class="servico revela" style="--atraso:${(n % 3) * 0.1}s">
      <div class="ic">${icone(s.icone)}</div>
      <h3>${s.titulo}</h3><p>${s.texto}</p>
      <div class="valor">${p ? `a partir de <b>${brl(p.valor)}</b>${s.mensal ? '/mês' : ''}` : esc(s.obs || 'Sob consulta')}</div>
    </div>`;
  }).join('');

  $('#gradePlanos').innerHTML = PLANOS.map((pl, n) => {
    const s = config.servicos[pl.id];
    if (!s) return '';
    return `<div class="plano revela ${s.destaque ? 'destaque' : ''}" style="--atraso:${n * 0.12}s">
      ${s.destaque ? '<span class="fita">Mais escolhido</span>' : ''}
      <h3>${pl.titulo}</h3>
      <div class="preco">${brl(s.valor)}<small>/mês</small></div>
      <div class="desc">${pl.desc}</div>
      ${s.aberturaGratis ? `<a class="brinde" href="#carencia">${icone('etiqueta')}<span><b>Abertura do CNPJ grátis</b> com carência de ${meses} meses</span></a>` : ''}
      <ul>${(s.itens || []).map((i) => `<li>${icone('check')}<span>${esc(i)}</span></li>`).join('')}</ul>
      <a class="btn" href="/contratar?plano=${pl.id}">Contratar agora</a>
      <a class="duvida-zap" target="_blank" rel="noopener" href="${linkZap(`Olá! Tenho uma dúvida sobre o plano ${pl.titulo} (${brl(s.valor)}/mês).`)}">Tirar dúvidas no WhatsApp</a>
    </div>`;
  }).join('');
  observaRevela();
}

// Faz os blocos aparecerem suavemente quando entram na tela.
const observador = 'IntersectionObserver' in window
  ? new IntersectionObserver((entradas) => entradas.forEach((en) => {
    if (en.isIntersecting) { en.target.classList.add('visivel'); observador.unobserve(en.target); }
  }), { rootMargin: '0px 0px -60px 0px', threshold: 0.12 })
  : null;
function observaRevela() {
  $$('.revela:not(.visivel)').forEach((el) => (observador ? observador.observe(el) : el.classList.add('visivel')));
}
observaRevela();

fetch('/api/config').then((r) => r.json()).then((c) => { config = c; aplicaConfig(); }).catch(() => {});

$('#abreMenu').addEventListener('click', () => $('#links').classList.toggle('aberto'));
$$('#links a').forEach((a) => a.addEventListener('click', () => $('#links').classList.remove('aberto')));

$('#formSite').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const dados = {
    nome: $('#cNome').value.trim(), telefone: $('#cTel').value.trim(), email: $('#cEmail').value.trim(),
    assunto: $('#cAssunto').value, mensagem: $('#cMsg').value.trim(),
  };
  fetch('/api/contato', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dados) }).catch(() => {});
  $('#okSite').hidden = false;
  window.open(linkZap(`Olá! Sou ${dados.nome}. Assunto: ${dados.assunto}.${dados.mensagem ? `\n${dados.mensagem}` : ''}`), '_blank');
  ev.target.reset();
});


function mascara(v) {
  const c = v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 14);
  return c.replace(/^(\w{2})(\w)/, '$1.$2').replace(/^(\w{2})\.(\w{3})(\w)/, '$1.$2.$3')
    .replace(/\.(\w{3})(\w)/, '.$1/$2').replace(/(\w{4})(\w)/, '$1-$2');
}
$('#cnpj').addEventListener('input', (e) => { e.target.value = mascara(e.target.value); });
document.querySelectorAll('[data-demo]').forEach((a) => a.addEventListener('click', () => {
  $('#cnpj').value = mascara(a.dataset.demo); consultar();
}));
$('#form').addEventListener('submit', (e) => { e.preventDefault(); consultar(); });

async function consultar() {
  const c = $('#cnpj').value.replace(/[^A-Za-z0-9]/g, '');
  if (c.length !== 14) { $('#cnpj').focus(); $('#cnpj').style.borderColor = 'var(--urgente)'; return; }
  $('#cnpj').style.borderColor = '';
  $('#btnBuscar').disabled = true;
  $('#diagnostico').hidden = false;
  $('#saida').innerHTML = '<div class="carregando">Consultando a Receita Federal…</div>';
  $('#diagnostico').scrollIntoView({ behavior: 'smooth' });
  try {
    const r = await fetch('/api/empresa/' + c);
    const j = await r.json();
    if (!r.ok) throw new Error(j.erro || 'Erro na consulta');
    atual = j;
    render(j);
  } catch (err) {
    $('#saida').innerHTML = `<div class="erro">${esc(err.message)}</div>`;
  } finally {
    $('#btnBuscar').disabled = false;
  }
}

const NIVEL = { alto: 'Impacto alto', medio: 'Impacto médio', baixo: 'Impacto baixo' };

// Plano da Reforma Tributária montado no servidor a partir do CNPJ (reforma.js)
function cardReforma(r, cnpj) {
  if (!r) return '';
  return `
    <section class="card reforma-card">
      <div class="reforma-topo">
        <div><span class="rotulo">Reforma Tributária</span><h2>O que sua empresa precisa fazer</h2><p>${esc(r.resumo)}</p></div>
        <span class="nivel nivel-${r.impacto.nivel}">${NIVEL[r.impacto.nivel]}</span>
      </div>
      <p class="impacto-texto">${esc(r.impacto.texto)}</p>
      <ol class="linha-acoes">
        ${r.acoes.map((a) => `<li><span class="quando">${esc(a.quando)}</span><div><b>${esc(a.titulo)}</b><p>${esc(a.texto)}</p>${a.simulador ? `<a href="/area">Simular na Área do Cliente →</a>` : ''}</div></li>`).join('')}
      </ol>
      <div class="reforma-cta">
        <span>Quer um plano de adequação completo, com os números da sua empresa?</span>
        <a class="btn" target="_blank" rel="noopener" href="${linkZap('Olá! Consultei meu CNPJ no site e quero ajuda para adequar minha empresa à Reforma Tributária.')}">Falar com um contador ${icone('seta')}</a>
      </div>
    </section>`;
}

function cardRadar(radar, cnpj) {
  const fortes = (radar || []).filter((a) => a.id !== 'reforma');
  if (!fortes.length) return '';
  return `
    <section class="card cta-simulador cta-radar">
      <div><b>💰 Sua empresa pode estar pagando imposto a mais</b><br><span>${fortes.map((a) => esc(a.titulo)).join(' · ')}</span></div>
      <a class="btn" href="/area">🔒 Ver na Área do Cliente ${icone('seta')}</a>
    </section>`;
}

function render({ empresa: e, orcamento: o, escritorio, reforma, radar }) {
  const conta = (g) => o.itens.filter((i) => i.gravidade === g).length;
  const ativa = e.situacao === 'ATIVA';
  const itens = o.itens.map((i, n) => `
    <label class="item">
      ${i.gravidade === 'ok' ? `<span class="ok-ic">${icone('check')}</span>` : `<input type="checkbox" data-servico="${esc(i.preco?.id || '')}" ${i.preco && i.gravidade !== 'rotina' ? 'checked' : ''} ${i.preco ? '' : 'disabled'}>`}
      <div>
        <h3>${esc(i.titulo)} <span class="tag ${i.gravidade}">${ROTULO[i.gravidade]}</span></h3>
        <p>${esc(i.explicacao)}</p>
        ${i.link ? `<a href="${esc(i.link)}" target="_blank" rel="noopener">Conferir no site oficial ↗</a>` : ''}
      </div>
      <div class="preco">${i.preco ? `<b>${brl(i.preco.valor)}${i.preco.mensal ? '<small>/mês</small>' : ''}</b><small>${esc(i.preco.nome)}</small>${i.preco.prazo ? `<br><small>Prazo: ${esc(i.preco.prazo)}</small>` : ''}` : ''}</div>
    </label>`).join('');

  document.body.classList.add('com-total');
  $('#saida').innerHTML = `
    <div class="titulo-sec" style="margin-bottom:8px"><span class="rotulo">Diagnóstico gratuito</span><h2>Situação da sua empresa</h2></div>
    <section class="card">
      <div class="empresa-topo">
        <div>
          <h2>${esc(e.razaoSocial)}</h2>
          <div style="color:var(--suave)">${esc(e.nomeFantasia)} ${e.nomeFantasia ? '·' : ''} CNPJ ${esc(e.cnpjFormatado)}</div>
        </div>
        <span class="selo ${ativa ? 'ok' : 'ruim'}">${esc(e.situacao || 'SEM SITUAÇÃO')}</span>
      </div>
      <div class="dados">
        <div><span>Regime</span>${esc(e.regime)}</div>
        <div><span>Porte</span>${esc(e.porte || '—')}</div>
        <div><span>Abertura</span>${data(e.abertura)}</div>
        <div><span>Cidade</span>${esc(e.municipio)}${e.uf ? ' / ' + esc(e.uf) : ''}</div>
        <div><span>Atividade principal</span>${esc(e.atividade || '—')}</div>
        <div><span>Natureza jurídica</span>${esc(e.naturezaJuridica || '—')}</div>
      </div>
      <div class="resumo">
        <div class="r-urgente"><b>${conta('urgente')}</b>urgentes</div>
        <div class="r-atencao"><b>${conta('atencao')}</b>para verificar</div>
        <div class="r-rotina"><b>${conta('rotina')}</b>de rotina</div>
      </div>
    </section>
    <section class="card">
      <h2>O que fazer para deixar a empresa em dia</h2>
      <p style="color:var(--suave);margin-top:-6px;font-size:.9rem">Marque o que quer resolver. O valor do pacote atualiza na hora.</p>
      ${itens}
    </section>
    ${cardRadar(radar, e.cnpj)}
    ${cardReforma(reforma, e.cnpj)}
    <section class="card cta-simulador">
      <div><b>🔒 Exclusivo para assinantes da Área do Cliente</b><br><span>Simulador de impostos (Simples, Presumido e Real com a Reforma), radar de recuperação de impostos, emissão de notas, orçamentos e resumo diário no WhatsApp.</span></div>
      <a class="btn azul" href="/area">Conhecer a Área do Cliente ${icone('seta')}</a>
    </section>
    ${config.ia ? `
    <section class="card chat">
      <h2>${icone('ia')} Pergunte ao contador virtual</h2>
      <p style="color:var(--suave);margin-top:-6px;font-size:.9rem">Ele já conhece a situação desta empresa. Tire suas dúvidas na hora, 24 horas por dia.</p>
      <div class="msgs" id="msgs"></div>
      <div class="chips" id="chips">
        ${['Explique a situação da minha empresa', 'O que é mais urgente resolver?', 'O que acontece se eu não resolver?', 'Como funciona o parcelamento?'].map((q) => `<button type="button">${q}</button>`).join('')}
      </div>
      <form id="formChat">
        <input id="pergunta" maxlength="2000" placeholder="Escreva sua dúvida…" autocomplete="off">
        <button class="btn">Enviar</button>
      </form>
      <div class="aviso">Respostas geradas por inteligência artificial, com base nos dados públicos da Receita. Para valores exatos, peça o levantamento completo.</div>
    </section>` : ''}
    <div class="total">
      <div id="totais"></div>
      <button class="btn" id="quero">Quero resolver ${icone('seta')}</button>
    </div>`;

  $('#saida').querySelectorAll('input[type=checkbox]').forEach((cb) => cb.addEventListener('change', (ev) => {
    // O mesmo serviço pode aparecer em mais de um item: marca/desmarca todos juntos.
    $('#saida').querySelectorAll(`input[data-servico="${ev.target.dataset.servico}"]`).forEach((x) => { x.checked = ev.target.checked; });
    totais();
  }));
  $('#quero').addEventListener('click', () => $('#dlg').showModal());
  totais();
  conversa = [];
  if (config.ia) {
    $('#chips').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => pergunta(b.textContent)));
    $('#formChat').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const q = $('#pergunta').value.trim();
      if (q) { $('#pergunta').value = ''; pergunta(q); }
    });
  }
}

// Formatação mínima da resposta da IA: escapa tudo, depois negrito, listas e quebras de linha.
function formataIa(t) {
  return esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^[-•] /gm, '• ').replace(/\n/g, '<br>');
}

let respondendo = false;
async function pergunta(q) {
  if (respondendo) return;
  respondendo = true;
  $('#chips').hidden = true;
  const msgs = $('#msgs');
  conversa.push({ role: 'user', content: q });
  msgs.insertAdjacentHTML('beforeend', `<div class="msg user">${esc(q)}</div>`);
  const bolha = document.createElement('div');
  bolha.className = 'msg assistant digitando';
  msgs.appendChild(bolha);
  msgs.scrollTop = msgs.scrollHeight;
  let texto = '';
  try {
    const r = await fetch('/api/assistente', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cnpj: atual.empresa.cnpj, mensagens: conversa }),
    });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erro || 'Não consegui responder agora.');
    const leitor = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const partes = buf.split('\n\n');
      buf = partes.pop();
      for (const p of partes) {
        if (!p.startsWith('data: ')) continue;
        const ev = JSON.parse(p.slice(6));
        if (ev.erro) throw new Error(ev.erro);
        if (ev.texto) { texto += ev.texto; bolha.innerHTML = formataIa(texto); msgs.scrollTop = msgs.scrollHeight; }
      }
    }
    conversa.push({ role: 'assistant', content: texto });
  } catch (err) {
    conversa.pop();
    bolha.innerHTML = `<span style="color:var(--urgente)">${esc(err.message)}</span>`;
  } finally {
    bolha.classList.remove('digitando');
    respondendo = false;
  }
}

function selecionados() {
  const ids = new Set([...$('#saida').querySelectorAll('input[type=checkbox]:checked')].map((c) => c.dataset.servico));
  return atual.orcamento.itens.map((i) => i.preco).filter((p, n, arr) => p && ids.has(p.id) && arr.findIndex((q) => q && q.id === p.id) === n);
}

function totais() {
  const sel = selecionados();
  const avulsos = sel.filter((s) => !s.mensal);
  const mensal = sel.find((s) => s.mensal);
  const soma = avulsos.reduce((t, s) => t + s.valor, 0);
  const pct = avulsos.length > 1 ? atual.orcamento.descontoPct : 0;
  const final = soma - Math.round(soma * pct) / 100;
  $('#totais').innerHTML = avulsos.length || mensal
    ? `${pct ? `<span class="de">${brl(soma)}</span> <small style="display:inline">-${pct}% no pacote</small><br>` : ''}
       <span class="por">${brl(final)}</span>
       <small>${avulsos.length} serviço(s) de regularização${mensal ? ` + ${brl(mensal.valor)}/mês de ${esc(mensal.nome.toLowerCase())}` : ''}</small>`
    : '<small>Marque os itens que deseja resolver</small>';
  $('#quero').disabled = !(avulsos.length || mensal);
  return { sel, final, mensal };
}

$('#cancelar').addEventListener('click', () => $('#dlg').close());
$('#formContato').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const { sel, final, mensal } = totais();
  const e = atual.empresa;
  const nome = $('#nome').value.trim();
  const tel = $('#tel').value.trim();
  fetch('/api/contato', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nome, telefone: tel, cnpj: e.cnpj, servicos: sel.map((s) => s.id), total: final }),
  }).catch(() => {});
  const linhas = sel.filter((s) => !s.mensal).map((s) => `• ${s.nome} (${brl(s.valor)})`);
  const msg = `Olá! Sou ${nome}. Consultei a empresa ${e.razaoSocial} (CNPJ ${e.cnpjFormatado}) no site e quero resolver:\n${linhas.join('\n')}`
    + `\nTotal: ${brl(final)}` + (mensal ? `\nE tenho interesse em ${mensal.nome} (${brl(mensal.valor)}/mês).` : '');
  $('#dlg').close();
  window.open(`https://wa.me/${atual.escritorio.whatsapp}?text=${encodeURIComponent(msg)}`, '_blank');
});
