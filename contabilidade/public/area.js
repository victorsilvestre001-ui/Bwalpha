// Área do Cliente: entrada, planos e painel (empresa, notas, orçamentos, conta).
const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const data = (d) => (d ? new Date(d).toLocaleDateString('pt-BR') : '—');
const icone = (id) => `<svg class="i"><use href="#i-${id}"/></svg>`;
const docFmt = (d) => { const c = String(d || ''); return c.length === 14 ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : c.length === 11 ? c.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : c; };
const LOGO_SVG = '<svg class="monograma" viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="kv-corpo" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#22a0b0"/><stop offset=".5" stop-color="#0f5562"/><stop offset="1" stop-color="#072830"/></linearGradient><linearGradient id="kv-lado" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0a3a43"/><stop offset="1" stop-color="#03161a"/></linearGradient><linearGradient id="kv-verde" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8dffd2"/><stop offset="1" stop-color="#18b47e"/></linearGradient><linearGradient id="kv-luz" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><clipPath id="kv-recorte"><path d="M24 4c11.6 0 20 7.6 20 18s-8.4 18-20 18c-2.8 0-5.2-.4-7.6-1.2L6.4 43.2l2.8-8.8C5.6 31.2 4 26.8 4 22 4 11.6 12.4 4 24 4z"/></clipPath></defs><g class="kv-flutua"><path d="M24 4c11.6 0 20 7.6 20 18s-8.4 18-20 18c-2.8 0-5.2-.4-7.6-1.2L6.4 43.2l2.8-8.8C5.6 31.2 4 26.8 4 22 4 11.6 12.4 4 24 4z" fill="url(#kv-lado)" transform="translate(1.6 2.2)"/><path class="kv-corpo" d="M24 4c11.6 0 20 7.6 20 18s-8.4 18-20 18c-2.8 0-5.2-.4-7.6-1.2L6.4 43.2l2.8-8.8C5.6 31.2 4 26.8 4 22 4 11.6 12.4 4 24 4z" fill="url(#kv-corpo)"/><g clip-path="url(#kv-recorte)"><ellipse cx="19" cy="9" rx="17" ry="8" fill="url(#kv-luz)"/><g transform="rotate(22)"><rect class="kv-reflexo" x="-30" y="-12" width="7" height="72" fill="#fff" opacity=".22"/></g></g><path d="M24 4c11.6 0 20 7.6 20 18s-8.4 18-20 18c-2.8 0-5.2-.4-7.6-1.2L6.4 43.2l2.8-8.8C5.6 31.2 4 26.8 4 22 4 11.6 12.4 4 24 4z" fill="none" stroke="#fff" stroke-opacity=".18" stroke-width=".8"/><path d="M15.2 22.4l6 6 12.4-12.4" stroke="#032920" stroke-opacity=".55" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round" transform="translate(.9 1.3)"/><path class="kv-check" d="M15.2 22.4l6 6 12.4-12.4" stroke="url(#kv-verde)" stroke-width="4.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g><style>.kv-flutua{transform-box:fill-box;transform-origin:center;animation:kvFlutua 4.5s ease-in-out infinite}.kv-check{stroke-dasharray:27;stroke-dashoffset:0;animation:kvCheck 1.1s cubic-bezier(.6,0,.2,1) both}.kv-reflexo{animation:kvReflexo 6s 1.4s ease-in-out infinite}@keyframes kvFlutua{0%,100%{transform:translateY(0) rotate(0)}50%{transform:translateY(-1.3px) rotate(-2deg)}}@keyframes kvCheck{0%,30%{stroke-dashoffset:27}100%{stroke-dashoffset:0}}@keyframes kvReflexo{0%{transform:translateX(0)}30%,100%{transform:translateX(78px)}}@media (prefers-reduced-motion:reduce){.kv-flutua,.kv-reflexo{animation:none}.kv-check{animation:none;stroke-dashoffset:0}}</style></svg>';

let escritorio = {};
let eu = null; // { usuario, plano, focusAtivo, ia }
const linkZap = (texto, numero) => `https://wa.me/${numero || escritorio.whatsapp || ''}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`;

async function api(caminho, { method = 'GET', body } = {}) {
  const r = await fetch('/api/portal' + caminho, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.erro || 'Erro inesperado'), { status: r.status });
  return j;
}

function tela(id) { ['telaEntrada', 'telaPlanos', 'telaApp'].forEach((t) => { $('#' + t).hidden = t !== id; }); }

fetch('/api/config').then((r) => r.json()).then((c) => {
  escritorio = c.escritorio || {};
  $$('[data-logo]').forEach((el) => { el.innerHTML = `${LOGO_SVG}<span class="wm"><b>konta<i>vy</i></b><small>Contabilidade digital</small></span>`; });
}).catch(() => {});

// ---------- Entrada ----------
$$('.abas-entrada button').forEach((b) => b.addEventListener('click', () => {
  $$('.abas-entrada button').forEach((x) => x.classList.toggle('ativa', x === b));
  $('#formLogin').hidden = b.dataset.aba !== 'login';
  $('#formCadastro').hidden = b.dataset.aba !== 'cadastro';
  $('#erroEntrada').hidden = true;
}));
$('#cCnpj').addEventListener('input', (e) => {
  const c = e.target.value.replace(/\D/g, '').slice(0, 14);
  e.target.value = c.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2');
});
function erroEntrada(msg) { $('#erroEntrada').textContent = msg; $('#erroEntrada').hidden = false; }
$('#formLogin').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  try { await api('/login', { method: 'POST', body: { email: $('#lEmail').value, senha: $('#lSenha').value } }); inicia(); } catch (err) { erroEntrada(err.message); }
});
$('#formCadastro').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const botao = ev.target.querySelector('button'); botao.disabled = true; botao.textContent = 'Criando conta e consultando sua empresa…';
  try {
    await api('/cadastro', { method: 'POST', body: { nome: $('#cNome').value, cnpj: $('#cCnpj').value, email: $('#cEmail').value, telefone: $('#cTel').value, senha: $('#cSenha').value } });
    inicia();
  } catch (err) { erroEntrada(err.message); } finally { botao.disabled = false; botao.textContent = 'Criar minha conta'; }
});
$('#sair').addEventListener('click', async () => { await api('/sair', { method: 'POST' }).catch(() => {}); location.reload(); });

// ---------- Planos ----------
async function mostraPlanos() {
  tela('telaPlanos');
  const { planos, pagamentoOnline } = await api('/planos');
  $('#gradePlanosPortal').innerHTML = planos.map((p) => `
    <div class="plano ${p.destaque ? 'destaque' : ''}">
      ${p.destaque ? '<span class="fita">Mais completo</span>' : ''}
      <h3>${esc(p.nome)}</h3>
      <div class="preco">${brl(p.valor)}<small>/mês</small></div>
      <ul>${p.recursos.map((r) => `<li>${icone('check')}<span>${esc(r)}</span></li>`).join('')}</ul>
      <button class="btn largo" data-plano="${esc(p.id)}">Assinar ${esc(p.nome)}</button>
    </div>`).join('');
  $$('[data-plano]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      const r = await api('/assinar', { method: 'POST', body: { planoId: b.dataset.plano } });
      if (r.link) { location.href = r.link; return; }
      const plano = planos.find((p) => p.id === b.dataset.plano);
      $('#avisoPlano').hidden = false;
      $('#avisoPlano').innerHTML = `<b>Pedido registrado!</b> Para liberar o plano ${esc(plano.nome)} (${brl(plano.valor)}/mês), fale com a gente no WhatsApp para receber o link de pagamento. A liberação é feita logo após a confirmação.
        <div class="linha-botoes"><a class="btn azul" target="_blank" rel="noopener" href="${linkZap(`Olá! Criei minha conta na Área do Cliente (${eu.usuario.email}) e quero assinar o plano ${plano.nome}.`)}">${icone('zap')} Falar no WhatsApp</a></div>`;
    } catch (err) { alert(err.message); } finally { b.disabled = false; }
  }));
  if (!pagamentoOnline) $('#avisoPlano').hidden = true;
}

// ---------- Painel ----------
$$('.lateral button').forEach((b) => b.addEventListener('click', () => abre(b.dataset.aba)));
function abre(aba) {
  $$('.lateral button').forEach((x) => x.classList.toggle('ativa', x.dataset.aba === aba));
  ['empresa', 'notas', 'cupom', 'orcamentos', 'conta', 'simulador', 'recuperar'].forEach((a) => { $('#aba' + a[0].toUpperCase() + a.slice(1)).hidden = a !== aba; });
  ({ empresa: abaEmpresa, notas: abaNotas, cupom: abaCupom, orcamentos: abaOrcamentos, conta: abaConta, simulador: () => ferramenta('Simulador', '/planejamento'), recuperar: () => ferramenta('Recuperar', '/economia') })[aba]();
}

// Simulador e Recuperar impostos abrem dentro do painel, já com o CNPJ do assinante
function ferramenta(aba, pagina) {
  const f = $(`#aba${aba} iframe`);
  if (!f.src) f.src = `${pagina}?embed=1&cnpj=${eu.usuario.cnpj}`;
}
window.addEventListener('message', (ev) => {
  if (ev.origin !== location.origin || !ev.data || ev.data.tipo !== 'altura') return;
  $$('iframe.ferramenta').forEach((f) => { if (f.contentWindow === ev.source) f.style.height = `${ev.data.altura + 20}px`; });
});

async function abaEmpresa(atualizar) {
  const el = $('#abaEmpresa');
  el.innerHTML = '<p class="vazio">Carregando sua empresa…</p>';
  try {
    const [{ empresa: e, analise: a, alertas }, rs, das, ini] = await Promise.all([api('/painel' + (atualizar ? '?atualizar=1' : '')), api('/resumo').catch(() => null), api('/das').catch(() => null), api('/inicio').catch(() => null)]);
    if (!e) { el.innerHTML = '<p class="vazio">Não conseguimos consultar o CNPJ agora. Tente atualizar em instantes.</p>'; return; }
    const urg = (a.itens || []).filter((i) => i.gravidade === 'urgente').length;
    const r = a.reforma;
    el.innerHTML = `
      <h1>${esc(e.razaoSocial)}</h1>
      <p class="sub">${esc(e.atividade)} · ${esc(e.municipio)}/${esc(e.uf)} · atualizado em ${data(a.em)} <button class="sec" id="atualizar">Atualizar agora</button></p>
      ${ini && !ini.erro ? cardInicio(ini, e) : ''}
      <div class="kpis-empresa">
        <div><span>Situação</span><b>${esc(e.situacao)}</b></div>
        <div><span>Regime</span><b>${esc(e.regime)}</b></div>
        <div><span>Pendências urgentes</span><b>${urg}</b></div>
        <div><span>Dívida ativa em cobrança</span><b>${brl(a.dividaAtiva)}</b></div>
      </div>
      ${rs ? cardResumo(rs) : ''}
      ${das && e.regime === 'Simples Nacional' ? cardDas(das.meses) : ''}
      <section class="card">
        <h2>${icone('sino')} Alertas do seu agente</h2>
        <p class="sub">Todo dia o sistema reconsulta seu CNPJ e avisa aqui quando algo muda: situação, dívida ativa, exclusões e prazos.</p>
        ${alertas.length ? `<ul class="alertas">${alertas.map((x) => `<li>${icone('sino')}<span>${esc(x.texto)}<small>${data(x.em)}</small></span></li>`).join('')}</ul>` : '<p class="vazio">Nenhuma mudança desde o cadastro. Vamos avisar aqui assim que algo acontecer.</p>'}
      </section>
      ${r ? `<section class="card reforma-card">
        <div class="reforma-topo"><div><span class="rotulo">Reforma Tributária</span><h2>Seu plano de adequação</h2><p>${esc(r.resumo)}</p></div><span class="nivel nivel-${r.impacto.nivel}">Impacto ${r.impacto.nivel === 'medio' ? 'médio' : r.impacto.nivel}</span></div>
        <p class="impacto-texto">${esc(r.impacto.texto)}</p>
        <ol class="linha-acoes">${r.acoes.map((x) => `<li><span class="quando">${esc(x.quando)}</span><div><b>${esc(x.titulo)}</b><p>${esc(x.texto)}</p></div></li>`).join('')}</ol>
      </section>` : ''}
      <section class="card">
        <h2>Pendências e obrigações</h2>
        ${(a.itens || []).map((i) => `<div class="item" style="cursor:default"><span class="tag ${i.gravidade}">${{ urgente: 'Urgente', atencao: 'Verificar', rotina: 'Rotina', ok: 'Em dia' }[i.gravidade]}</span><div><h3>${esc(i.titulo)}</h3><p>${esc(i.explicacao)}</p></div><span></span></div>`).join('')}
        <div class="linha-botoes"><a class="btn azul" target="_blank" rel="noopener" href="${linkZap(`Olá! Sou cliente da Área do Cliente (${e.razaoSocial}) e quero ajuda com as pendências da empresa.`)}">${icone('zap')} Pedir ajuda à equipe</a></div>
      </section>`;
    $('#atualizar').addEventListener('click', () => abaEmpresa(true));
    $$('[data-copiar]').forEach((b) => b.addEventListener('click', () => { navigator.clipboard.writeText(b.dataset.copiar).then(() => { b.textContent = 'Copiado ✅'; }); }));
    if (ini && !ini.erro) ligaInicio(ini, e);
  } catch (err) { trataErro(err, el); }
}

// ---------- Tela inicial por ramo (caminhoneiro, comércio, serviço) ----------
// Só mostra número que existe nos dados da empresa; sem dado, explica como ele vai aparecer.
const pct = (v, casas = 1) => `${(Number(v) * 100).toLocaleString('pt-BR', { maximumFractionDigits: casas })}%`;
const RAMO_UI = {
  transporte: {
    icone: 'caminhao', titulo: 'Sua estrada, sem papelada',
    acao: { id: 'frete', texto: 'Pedir nota do frete', sub: 'Origem, destino, quem contratou e valor. A equipe emite e te devolve.' },
    atalhos: [['notas', 'nota', 'Minhas notas'], ['simulador', 'calc', 'Simular impostos'], ['recuperar', 'moeda', 'Recuperar impostos'], ['zap', 'zap', 'Falar com o contador']],
    rotuloMes: 'Fretes do mês', rotuloCompras: 'Diesel, peças e manutenção com nota',
  },
  comercio: {
    icone: 'loja', titulo: 'O caixa da sua loja em um lugar',
    acao: { id: 'cupom', texto: 'Vender e emitir cupom', sub: 'Cupom ou nota para o cliente, direto do balcão.' },
    atalhos: [['notas', 'nota', 'Notas fiscais'], ['orcamentos', 'orc', 'Orçamentos'], ['simulador', 'calc', 'Simular impostos'], ['zap', 'zap', 'Falar com o contador']],
    rotuloMes: 'Vendas do mês', rotuloCompras: 'Compras de fornecedores',
  },
  servico: {
    icone: 'maleta', titulo: 'Nota em 2 cliques e o menor imposto possível',
    acao: { id: 'notas', texto: 'Emitir nota de serviço', sub: 'Escolha o cliente, o valor e pronto.' },
    atalhos: [['orcamentos', 'orc', 'Orçamentos'], ['simulador', 'calc', 'Simular impostos'], ['recuperar', 'moeda', 'Recuperar impostos'], ['zap', 'zap', 'Falar com o contador']],
    rotuloMes: 'Faturamento do mês', rotuloCompras: 'Notas de compra',
  },
};

function cardInicio(x, e) {
  const ui = RAMO_UI[x.ramo] || RAMO_UI.servico;
  const blocos = [];
  // Limite do MEI (o do caminhoneiro é maior)
  if (x.limiteMei) {
    const l = x.limiteMei;
    const perto = l.pct >= 80;
    blocos.push(`<div class="ini-bloco ${perto ? 'alerta' : ''}">
      <span class="ini-rot">Limite do ${l.caminhoneiro ? 'MEI Caminhoneiro' : 'MEI'} em ${x.ano.ano}</span>
      <b class="ini-num">${brl(l.usado)}</b><small>de ${brl(l.limite)} permitidos</small>
      <div class="ini-barra"><i style="width:${Math.max(2, l.pct)}%"></i></div>
      <small>${perto ? `<b>Atenção:</b> faltam só ${brl(l.resta)}. Fale com o contador antes de passar do limite.` : `Você ainda pode faturar <b>${brl(l.resta)}</b> este ano.`}</small>
    </div>`);
  }
  // Faixa do Simples
  if (x.faixa) {
    const f = x.faixa;
    const perto = f.proximaNominal && f.falta < f.limite * 0.1;
    blocos.push(`<div class="ini-bloco ${perto ? 'alerta' : ''}">
      <span class="ini-rot">Faturamento dos últimos 12 meses</span>
      <b class="ini-num">${brl(f.rbt12)}</b><small>Faixa ${f.faixa} do Anexo ${esc(f.anexo)} · alíquota inicial de ${pct(f.nominal)}</small>
      ${f.proximaNominal ? `<small>${perto ? '<b>Atenção:</b> ' : ''}Faltam <b>${brl(f.falta)}</b> para a próxima faixa (alíquota inicial de ${pct(f.proximaNominal)}).</small>` : ''}
    </div>`);
  }
  // Fator R (serviços no Simples)
  if (x.fatorR) {
    const ok = x.fatorR.anexo === 'III';
    blocos.push(`<div class="ini-bloco ${ok ? 'bom' : 'alerta'}">
      <span class="ini-rot">Fator R (pró-labore ÷ faturamento)</span>
      <b class="ini-num">${pct(x.fatorR.fator)}</b>
      <small>${ok ? `Acima de ${pct(x.fatorR.minimo, 0)}: seus serviços ficam no <b>Anexo III</b>, que começa em 6%.` : `Abaixo de ${pct(x.fatorR.minimo, 0)}: seus serviços ficam no <b>Anexo V</b>, que começa em 15,5%. Fale com o contador sobre ajustar o pró-labore.`}</small>
    </div>`);
  }
  // Mês atual
  const valorMes = x.ramo === 'transporte' ? x.mes.total : x.ramo === 'comercio' ? x.mes.mercadorias || x.mes.total : x.mes.servicos || x.mes.total;
  blocos.push(`<div class="ini-bloco">
    <span class="ini-rot">${ui.rotuloMes}</span>
    <b class="ini-num">${brl(valorMes)}</b>
    <small>${x.mes.notas ? `${x.mes.notas} nota(s) neste mês${x.fretes && x.fretes.quantidade ? ` · ${x.fretes.quantidade} CT-e` : ''}` : x.temNotas ? 'Nenhuma nota neste mês ainda.' : 'Suas notas aparecem aqui assim que forem emitidas ou baixadas.'}</small>
  </div>`);
  // Compras (comércio e transporte)
  if (x.ramo !== 'servico' || x.compras.quantidade) {
    blocos.push(`<div class="ini-bloco">
      <span class="ini-rot">${ui.rotuloCompras}</span>
      ${x.compras.certificado
        ? `<b class="ini-num">${brl(x.compras.total)}</b><small>${x.compras.quantidade} nota(s) recebida(s) neste mês, baixadas sozinhas pelo certificado.</small>`
        : '<small>Com o certificado digital conectado, as notas de compra no seu CNPJ chegam aqui sozinhas. Peça ao contador para conectar.</small>'}
    </div>`);
  }
  // Guia do mês
  if (x.guia) {
    const vencida = Date.parse(x.guia.vencimento) < Date.now() - 86400000;
    blocos.push(`<div class="ini-bloco ${vencida ? 'alerta' : 'destaque'}">
      <span class="ini-rot">Guia do DAS · ${nomeComp(x.guia.competencia)}</span>
      <b class="ini-num">${brl(x.guia.valor)}</b><small>${vencida ? '<b>Vencida:</b> pague o quanto antes' : `vence ${data(x.guia.vencimento)}`}</small>
      <div class="ini-botoes">${x.guia.pdf ? `<a class="btn azul pequeno" href="${esc(x.guia.pdf)}" target="_blank" rel="noopener">Baixar guia</a>` : ''}${x.guia.linhaDigitavel ? `<button class="sec" data-copiar="${esc(x.guia.linhaDigitavel)}">Copiar código</button>` : ''}</div>
    </div>`);
  } else if (x.regime === 'mei') {
    blocos.push(`<div class="ini-bloco"><span class="ini-rot">Guia do MEI (DAS-MEI)</span><small>Valor fixo todo mês, vence no dia 20. A guia do mês fica com a equipe e chega para você pelo WhatsApp.</small></div>`);
  }

  return `<section class="card inicio-ramo ramo-${x.ramo}">
    <div class="ini-topo"><span class="ini-chip">${icone(ui.icone)} ${esc(x.curto)}</span><h2>${ui.titulo}</h2></div>
    <button class="ini-acao" data-ini="${ui.acao.id}"><span class="ini-ic">${icone(ui.icone)}</span><span><b>${ui.acao.texto}</b><small>${ui.acao.sub}</small></span>${icone('seta')}</button>
    ${x.ramo === 'transporte' ? formFrete() : ''}
    <div class="ini-grade">${blocos.join('')}</div>
    <div class="ini-atalhos">${ui.atalhos.map(([alvo, ic, t]) => alvo === 'zap'
      ? `<a target="_blank" rel="noopener" href="${linkZap(`Olá! Sou da ${e.razaoSocial} e quero falar com o contador.`)}">${icone(ic)}<span>${t}</span></a>`
      : `<button data-ir="${alvo}">${icone(ic)}<span>${t}</span></button>`).join('')}</div>
  </section>`;
}

function formFrete() {
  return `<form id="formFrete" class="form-frete" hidden novalidate>
    <div class="grade-form">
      <label class="campo"><span>Saindo de (cidade/UF)</span><input id="frOrigem" required maxlength="80" placeholder="Sorocaba/SP"></label>
      <label class="campo"><span>Indo para (cidade/UF)</span><input id="frDestino" required maxlength="80" placeholder="Curitiba/PR"></label>
      <label class="campo"><span>Quem contratou (CNPJ ou nome)</span><input id="frContratante" required maxlength="120" placeholder="00.000.000/0000-00"></label>
      <label class="campo"><span>Valor do frete</span><div class="campo-valor"><i>R$</i><input id="frValor" required inputmode="numeric" placeholder="0,00"></div></label>
      <label class="campo"><span>Carga e placa (opcional)</span><input id="frCarga" maxlength="160" placeholder="Grãos · ABC1D23"></label>
      <label class="campo"><span>Data da viagem</span><input id="frData" type="date"></label>
    </div>
    <p class="erro-form" id="erroFrete" hidden></p>
    <div class="linha-botoes"><button class="btn azul">${icone('zap')} Enviar para a equipe emitir</button><button type="button" class="sec" id="fechaFrete">Cancelar</button></div>
    <small class="ini-nota">O pedido vai pelo WhatsApp do escritório com tudo preenchido. A nota volta para você e aparece aqui no app.</small>
  </form>`;
}

function ligaInicio(x, e) {
  $$('.inicio-ramo [data-ir]').forEach((b) => b.addEventListener('click', () => abre(b.dataset.ir)));
  const acao = $('.inicio-ramo [data-ini]');
  if (!acao) return;
  acao.addEventListener('click', () => {
    const id = acao.dataset.ini;
    if (id !== 'frete') { abre(id); return; }
    const f = $('#formFrete');
    f.hidden = !f.hidden;
    if (!f.hidden) { $('#frData').value = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10); $('#frOrigem').focus(); }
  });
  const f = $('#formFrete');
  if (!f) return;
  $('#frValor').addEventListener('input', (ev) => { ev.target.value = mascaraValor(ev.target.value); });
  $('#fechaFrete').addEventListener('click', () => { f.hidden = true; });
  f.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const v = (id) => $(id).value.trim();
    const valor = valorNumero(v('#frValor'));
    const falta = [!v('#frOrigem') && 'de onde sai', !v('#frDestino') && 'para onde vai', !v('#frContratante') && 'quem contratou', !(valor > 0) && 'o valor'].filter(Boolean);
    if (falta.length) { $('#erroFrete').textContent = `Falta informar ${falta.join(', ')}.`; $('#erroFrete').hidden = false; return; }
    $('#erroFrete').hidden = true;
    const dataViagem = v('#frData') ? v('#frData').split('-').reverse().join('/') : '';
    const texto = [`Olá! Sou da ${e.razaoSocial} (CNPJ ${docFmt(eu.usuario.cnpj)}) e preciso da nota do frete:`,
      `• Saída: ${v('#frOrigem')}`, `• Destino: ${v('#frDestino')}`, `• Contratante: ${v('#frContratante')}`, `• Valor: ${brl(valor)}`,
      v('#frCarga') ? `• Carga/placa: ${v('#frCarga')}` : '', dataViagem ? `• Data da viagem: ${dataViagem}` : ''].filter(Boolean).join('\n');
    window.open(linkZap(texto), '_blank', 'noopener');
    f.reset(); f.hidden = true;
  });
}

// DAS do Simples: estimativa pelas notas e guia liberada pelo contador
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const nomeComp = (c) => `${MESES[+c.slice(5, 7) - 1]}/${c.slice(0, 4)}`;
function cardDas(meses) {
  meses = (meses || []).filter((m) => !m.semDados);
  if (!meses.length) return '';
  const st = (m) => ({
    calculada: m.semMovimento ? '<span class="tag rotina">Sem faturamento</span>' : '<span class="tag atencao">Estimado: o contador está conferindo</span>',
    aprovada: '<span class="tag rotina">Conferido: guia em preparação</span>',
    das_disponivel: m.das && Date.parse(m.das.vencimento) < Date.now() - 86400000 ? '<span class="tag urgente">Vencido: pague com urgência</span>' : '<span class="tag urgente">Guia disponível para pagar</span>',
    paga: '<span class="tag ok">Pago</span>',
    entregue: '<span class="tag ok">Declarado sem movimento</span>',
  })[m.status] || '';
  return `<section class="card">
    <h2>${icone('moeda')} Seu DAS (Simples Nacional)</h2>
    <p class="sub">Calculado automaticamente pelas suas notas fiscais do mês. O contador confere e libera a guia aqui.</p>
    <div class="tabela-das">${meses.map((m) => `
      <div class="linha-das">
        <div><b>${nomeComp(m.competencia)}</b><small>Faturamento ${brl(m.receita)}${m.notas && m.notas.length ? ` · ${m.notas.length} nota(s)` : ''}</small></div>
        <div><b>${brl(m.das ? m.das.valor : m.valor)}</b><small>vence ${data((m.das && m.das.vencimento) || m.vencimento)}</small></div>
        <div>${st(m)}</div>
        <div>${m.das ? `${m.das.pdf ? `<a class="btn azul pequeno" href="${esc(m.das.pdf)}" target="_blank" rel="noopener">Baixar guia</a>` : ''}${m.das.linhaDigitavel ? ` <button class="sec" data-copiar="${esc(m.das.linhaDigitavel)}">Copiar código de barras</button>` : ''}` : ''}</div>
      </div>`).join('')}
    </div>
  </section>`;
}

const quando = (n) => (n === 0 ? 'hoje' : n === 1 ? 'amanhã' : `em ${n} dias`);
function cardResumo({ resumo: r, canais, preferencias }) {
  const lis = (arr) => `<ul class="alertas">${arr.join('')}</ul>`;
  const enviado = canais.email || canais.whatsapp;
  const meios = [canais.email && 'por e-mail', canais.whatsapp && 'pelo WhatsApp'].filter(Boolean).join(' e ');
  return `
    <section class="card resumo-dia">
      <h2>${icone('ia')} Seu resumo de hoje</h2>
      <p class="sub">${enviado && preferencias.resumo !== false ? `Também enviado todo dia útil de manhã ${meios}.` : 'Este resumo é atualizado todo dia aqui na sua Área.'}</p>
      <h3>📅 Impostos e prazos dos próximos 10 dias</h3>
      ${r.agenda.length ? lis(r.agenda.map((x) => `<li>${icone('sino')}<span><b>${x.data.split('-').reverse().join('/')} · ${quando(x.emDias)}</b> — ${esc(x.titulo)}<small>${esc(x.detalhe)}</small></span></li>`)) : '<p class="vazio">Nada vence nos próximos 10 dias.</p>'}
      ${r.pendentes.length ? `<h3>📝 Orçamentos aguardando aprovação · ${brl(r.valorPendente)}</h3>${lis(r.pendentes.map((o) => `<li>${icone('orc')}<span>Nº ${String(o.numero).padStart(4, '0')} · ${esc(o.cliente.nome)} · <b>${brl(o.total)}</b><small>vence ${quando(o.validade.dias)} · <a target="_blank" rel="noopener" href="${linkZap(`Olá! Passando para lembrar do orçamento${o.titulo ? ` "${o.titulo}"` : ''} de ${brl(o.total)}. Ficou alguma dúvida? ${location.origin}/o/${o.token}`, '')}">lembrar o cliente no WhatsApp</a></small></span></li>`))}` : ''}
      ${r.respondidos.length ? `<h3>✅ Respostas de clientes</h3>${lis(r.respondidos.map((o) => `<li>${icone('check')}<span>${esc(o.cliente.nome)} <b>${o.status === 'aprovado' ? 'aprovou' : 'recusou'}</b> o orçamento de ${brl(o.total)}</span></li>`))}` : ''}
      ${r.dica ? `<h3>💡 Reforma Tributária: dica do dia</h3><p><b>${esc(r.dica.titulo)}:</b> ${esc(r.dica.texto)}</p>` : ''}
    </section>`;
}

// ----- Notas fiscais -----
// Pedido em 3 passos: para quem (CNPJ/CPF, o nome aparece na hora), quanto e o quê.
const STATUS_NOTA = { emitida: 'Emitida', processando: 'Processando', fila: 'Com a equipe', erro: 'Erro', cancelada: 'Cancelada' };
let notasCache = null;

function mascaraDoc(v) {
  const c = String(v || '').replace(/\D/g, '').slice(0, 14);
  if (c.length <= 11) return c.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
  return c.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2');
}
function mascaraValor(v) {
  const c = String(v || '').replace(/\D/g, '').replace(/^0+/, '');
  if (!c) return '';
  const n = Number(c) / 100;
  return n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
const valorNumero = (v) => Number(String(v || '').replace(/\./g, '').replace(',', '.')) || 0;

function msgNota(texto, tipo = 'ok') {
  const el = $('#msgNota');
  if (!el) return;
  el.className = tipo === 'ok' ? 'ok-form' : 'erro-form';
  el.innerHTML = texto;
  el.hidden = !texto;
  if (texto) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function abaNotas(mensagem) {
  const el = $('#abaNotas');
  el.innerHTML = '<p class="vazio">Carregando notas…</p>';
  try {
    const n = await api('/notas');
    notasCache = n;
    const enviadas = n.notas.filter((x) => x.status !== 'rascunho');
    el.innerHTML = `
      <h1>Pedir nota fiscal</h1>
      <p class="sub">É só dizer <b>para quem</b>, <b>quanto</b> e <b>o quê</b>. Você confere antes de enviar. Este mês: <b>${n.usadas} de ${n.limite}</b> notas.</p>
      ${n.limite ? '' : `<div class="card aviso-sim">A emissão de notas faz parte do plano Completo. <a href="#" id="irConta">Ver planos</a></div>`}
      <p id="msgNota" hidden></p>
      <section class="card">
        ${n.tomadores && n.tomadores.length ? `
        <div class="frequentes">
          <span>Clientes frequentes</span>
          <div>${n.tomadores.map((t, i) => `<button type="button" class="chip" data-freq="${i}" title="${esc(docFmt(t.documento))}">${esc((t.nome || docFmt(t.documento)).slice(0, 40))}</button>`).join('')}</div>
        </div>` : ''}
        <form id="formNota" class="passos-nota" novalidate>
          <div class="passo">
            <b class="num">1</b>
            <label class="campo"><span>Para quem é a nota? (CNPJ ou CPF do seu cliente)</span>
              <input id="nDoc" required inputmode="numeric" maxlength="18" placeholder="00.000.000/0000-00" autocomplete="off"></label>
            <div id="tomadorInfo" class="tomador-info" hidden></div>
            <div id="camposCpf" class="grade-form" hidden>
              <label class="campo"><span>Nome do cliente</span><input id="nNome" maxlength="160" placeholder="Nome completo"></label>
              <label class="campo"><span>E-mail do cliente (opcional)</span><input id="nEmail" type="email" maxlength="160" placeholder="para receber a nota"></label>
              <label class="campo"><span>CEP do cliente (opcional)</span><input id="tCep" inputmode="numeric" maxlength="9" placeholder="00000-000" autocomplete="off"></label>
              <label class="campo"><span>Número</span><input id="tNum" maxlength="60" placeholder="123"></label>
            </div>
          </div>
          <div class="passo">
            <b class="num">2</b>
            <label class="campo"><span>Quanto? (valor da nota)</span>
              <div class="campo-valor"><i>R$</i><input id="nValor" required inputmode="numeric" placeholder="0,00" autocomplete="off"></div></label>
          </div>
          <div class="passo">
            <b class="num">3</b>
            <label class="campo"><span>O que foi feito? (descrição do serviço)</span>
              <textarea id="nDesc" required maxlength="2000" rows="3" placeholder="Ex.: Manutenção do ar-condicionado da sala comercial, realizada em 15/11/2026"></textarea></label>
          </div>
          ${eu.exigeObra ? `<div class="passo">
            <b class="num">4</b>
            <div class="grade-form">
              <label class="campo"><span>CEP da obra</span><input id="oCep" inputmode="numeric" maxlength="9" placeholder="00000-000" autocomplete="off"></label>
              <label class="campo"><span>Número</span><input id="oNum" maxlength="60" placeholder="123 ou S/N"></label>
              <label class="campo"><span>Complemento (opcional)</span><input id="oCpl" maxlength="156"></label>
            </div>
            <div id="obraInfo" class="tomador-info" hidden></div>
          </div>` : ''}
          <div class="linha-botoes"><button class="btn azul" id="btnRevisar">Revisar pedido ${icone('seta')}</button></div>
        </form>
        <div id="previewNota"></div>
      </section>
      <section class="card">
        <h2>Minhas notas</h2>
        ${enviadas.length ? `<table class="lista-docs"><thead><tr><th>Data</th><th>Cliente</th><th class="ocultar-cel">Descrição</th><th>Valor</th><th>Situação</th><th></th></tr></thead><tbody>
          ${enviadas.map((x) => `<tr>
            <td>${data(x.enviadaEm)}${x.numero ? `<br><small>Nº ${esc(x.numero)}</small>` : ''}</td>
            <td>${esc(x.tomador.nome)}<br><small>${docFmt(x.tomador.cnpj || x.tomador.cpf)}</small></td>
            <td class="ocultar-cel">${esc(x.descricao.slice(0, 80))}${x.descricao.length > 80 ? '…' : ''}</td>
            <td>${brl(x.valor)}</td>
            <td><span class="status st-${x.status}">${STATUS_NOTA[x.status] || x.status}</span>${x.erro ? `<br><small style="color:var(--urgente)">${esc(x.erro)}</small>` : ''}</td>
            <td class="acoes">${x.pdf ? `<a href="${esc(x.pdf)}" target="_blank" rel="noopener">PDF</a><a target="_blank" rel="noopener" href="${linkZap(`Olá! Segue a nota fiscal${x.numero ? ` nº ${x.numero}` : ''} no valor de ${brl(x.valor)}: ${x.pdf}`, '')}">Enviar</a>` : ''}<a href="#" data-repetir="${esc(x.id)}">Repetir</a>${x.status === 'emitida' && !x.cancelamentoPedido ? `<a href="#" data-cancelar="${esc(x.id)}" style="color:var(--urgente)">Cancelar</a>` : ''}${x.cancelamentoPedido && x.status !== 'cancelada' ? '<br><small>Cancelamento pedido</small>' : ''}</td>
          </tr>`).join('')}</tbody></table>` : '<p class="vazio">Nenhuma nota ainda. Peça a primeira aqui em cima.</p>'}
      </section>`;
    if ($('#irConta')) $('#irConta').addEventListener('click', (e) => { e.preventDefault(); abre('conta'); });
    ligaFormNota();
    $$('[data-freq]').forEach((b) => b.addEventListener('click', () => {
      const t = n.tomadores[Number(b.dataset.freq)];
      preencheNota({ documento: t.documento, nome: t.nome, email: t.email, descricao: t.ultimaDescricao });
    }));
    $$('[data-repetir]').forEach((a) => a.addEventListener('click', (e) => {
      e.preventDefault();
      const x = n.notas.find((y) => y.id === a.dataset.repetir);
      if (x) preencheNota({ documento: x.tomador.cnpj || x.tomador.cpf, nome: x.tomador.nome, email: x.tomador.email, descricao: x.descricao, valor: x.valor });
      if (x && x.obra && $('#oCep')) { $('#oCep').value = x.obra.cep.replace(/^(\d{5})(\d)/, '$1-$2'); $('#oNum').value = x.obra.numero || ''; $('#oCpl').value = x.obra.complemento || ''; buscaObra(); }
    }));
    $$('[data-cancelar]').forEach((a) => a.addEventListener('click', async (e) => {
      e.preventDefault();
      const x = n.notas.find((y) => y.id === a.dataset.cancelar);
      const motivo = prompt(`Cancelar a nota${x.numero ? ` nº ${x.numero}` : ''} de ${brl(x.valor)} para ${x.tomador.nome}?\n\nEscreva o motivo (mínimo 15 letras):`);
      if (motivo === null) return;
      try {
        const r = await api(`/notas/${x.id}/cancelar`, { method: 'POST', body: { justificativa: motivo } });
        abaNotas({ texto: r.nota.status === 'cancelada' ? `${icone('check')} <b>Nota cancelada.</b>` : `${icone('check')} <b>Pedido de cancelamento enviado</b> para a equipe Kontavy.`, tipo: 'ok' });
      } catch (err) { msgNota(esc(err.message), 'erro'); }
    }));
    if (mensagem) msgNota(mensagem.texto, mensagem.tipo);
  } catch (err) { trataErro(err, el); }
}

function preencheNota({ documento, nome, email, descricao, valor }) {
  $('#nDoc').value = mascaraDoc(documento);
  $('#nNome').value = nome || '';
  $('#nEmail').value = email || '';
  $('#tCep').value = ''; $('#tNum').value = '';
  $('#nDesc').value = descricao || '';
  $('#nValor').value = valor ? mascaraValor(Math.round(valor * 100)) : '';
  $('#previewNota').innerHTML = '';
  $('#formNota').hidden = false;
  atualizaTomador();
  $('#formNota').scrollIntoView({ behavior: 'smooth', block: 'start' });
  (valor ? $('#nDesc') : $('#nValor')).focus();
}

let timerTomador = null;
let tomadorAtual = null; // { cnpj, nome, ... } quando o CNPJ foi encontrado
function atualizaTomador() {
  const doc = $('#nDoc').value.replace(/\D/g, '');
  const info = $('#tomadorInfo');
  $('#camposCpf').hidden = doc.length !== 11;
  tomadorAtual = null;
  clearTimeout(timerTomador);
  if (doc.length === 11) { info.hidden = true; return; }
  if (doc.length !== 14) { info.hidden = true; return; }
  info.hidden = false;
  info.className = 'tomador-info carregando';
  info.textContent = 'Buscando o cliente na Receita…';
  timerTomador = setTimeout(async () => {
    try {
      const t = await api('/tomador/' + doc);
      if ($('#nDoc').value.replace(/\D/g, '') !== doc) return;
      tomadorAtual = t;
      info.className = 'tomador-info ok';
      info.innerHTML = `${icone('check')} <span><b>${esc(t.nome)}</b>${t.fantasia ? ` <small>(${esc(t.fantasia)})</small>` : ''}<br><small>${esc([t.municipio, t.uf].filter(Boolean).join('/'))}${t.situacao && t.situacao !== 'ATIVA' ? ` · <b style="color:var(--urgente)">Atenção: situação ${esc(t.situacao)} na Receita</b>` : ''}</small></span>`;
    } catch (err) {
      info.className = 'tomador-info erro';
      info.textContent = err.message;
    }
  }, 350);
}

// Endereço da obra pelo CEP (empresas de construção: a Receita exige)
let timerObra = null;
function buscaObra() {
  const c = $('#oCep').value.replace(/\D/g, '');
  const info = $('#obraInfo');
  clearTimeout(timerObra);
  if (c.length !== 8) { info.hidden = true; return; }
  info.hidden = false; info.className = 'tomador-info carregando'; info.textContent = 'Buscando o endereço da obra…';
  timerObra = setTimeout(async () => {
    try {
      const o = await api('/cep/' + c);
      info.className = 'tomador-info ok';
      info.innerHTML = `${icone('check')} <span><b>${esc(o.logradouro || 'Endereço do CEP')}</b><br><small>${esc([o.bairro, `${o.municipio}/${o.uf}`].filter(Boolean).join(' · '))}</small></span>`;
    } catch (err) { info.className = 'tomador-info erro'; info.textContent = err.message; }
  }, 300);
}

function ligaFormNota() {
  $('#tCep').addEventListener('input', (e) => { const c = e.target.value.replace(/\D/g, '').slice(0, 8); e.target.value = c.replace(/^(\d{5})(\d)/, '$1-$2'); });
  if ($('#oCep')) $('#oCep').addEventListener('input', (e) => { const c = e.target.value.replace(/\D/g, '').slice(0, 8); e.target.value = c.replace(/^(\d{5})(\d)/, '$1-$2'); buscaObra(); });
  $('#nDoc').addEventListener('input', (e) => { e.target.value = mascaraDoc(e.target.value); atualizaTomador(); });
  $('#nValor').addEventListener('input', (e) => { e.target.value = mascaraValor(e.target.value); });
  $('#formNota').addEventListener('submit', geraRascunho);
}

async function geraRascunho(ev) {
  ev.preventDefault();
  const doc = $('#nDoc').value.replace(/\D/g, '');
  const valor = valorNumero($('#nValor').value);
  const descricao = $('#nDesc').value.trim();
  if (doc.length !== 11 && doc.length !== 14) { msgNota('Passo 1: digite o CNPJ (14 números) ou o CPF (11 números) do seu cliente.', 'erro'); $('#nDoc').focus(); return; }
  if (doc.length === 11 && !$('#nNome').value.trim()) { msgNota('Passo 1: para CPF, informe o nome do cliente.', 'erro'); $('#nNome').focus(); return; }
  if (!(valor > 0)) { msgNota('Passo 2: informe o valor da nota.', 'erro'); $('#nValor').focus(); return; }
  if (descricao.length < 5) { msgNota('Passo 3: descreva o serviço que foi feito.', 'erro'); $('#nDesc').focus(); return; }
  let obra;
  if ($('#oCep')) {
    if ($('#oCep').value.replace(/\D/g, '').length !== 8) { msgNota('Passo 4: informe o CEP do local da obra.', 'erro'); $('#oCep').focus(); return; }
    if (!$('#oNum').value.trim()) { msgNota('Passo 4: informe o número do local da obra (ou S/N).', 'erro'); $('#oNum').focus(); return; }
    obra = { cep: $('#oCep').value, numero: $('#oNum').value, complemento: $('#oCpl').value };
  }
  msgNota('');
  const botao = $('#btnRevisar'); botao.disabled = true;
  try {
    const endereco = doc.length === 11 && $('#tCep').value.replace(/\D/g, '').length === 8 ? { cep: $('#tCep').value, numero: $('#tNum').value } : undefined;
    const { nota } = await api('/notas', { method: 'POST', body: { documento: doc, valor: String(valor), descricao, nome: $('#nNome').value, email: $('#nEmail').value, obra, endereco } });
    const u = eu.usuario;
    $('#formNota').hidden = true;
    $('#previewNota').innerHTML = `
      <div class="preview-nota">
        <b>Confira o pedido</b>
        <dl>
          <dt>Sua empresa</dt><dd>${esc(u.empresa ? u.empresa.razaoSocial : u.nome)} · ${docFmt(u.cnpj)}</dd>
          <dt>Para quem</dt><dd>${esc(nota.tomador.nome || '—')} · ${docFmt(nota.tomador.cnpj || nota.tomador.cpf)}${nota.tomador.municipio ? ` · ${esc(nota.tomador.municipio)}/${esc(nota.tomador.uf)}` : ''}${nota.tomador.endereco ? `<br><small>${esc(nota.tomador.endereco.logradouro)}, ${esc(nota.tomador.endereco.numero)} · ${esc(nota.tomador.endereco.bairro)}</small>` : ''}</dd>
          <dt>O quê</dt><dd>${esc(nota.descricao)}</dd>
          ${nota.obra ? `<dt>Obra</dt><dd>${esc(nota.obra.logradouro)}, ${esc(nota.obra.numero)} · ${esc(nota.obra.bairro)} · ${esc(nota.obra.municipio)}/${esc(nota.obra.uf)}</dd>` : ''}
          <dt>Quanto</dt><dd class="valor">${brl(nota.valor)}</dd>
        </dl>
        <p class="sub">Depois de emitida, a nota não pode ser apagada, só cancelada.</p>
        <div class="linha-botoes"><button class="btn" id="confirmaNota">Está certo, pedir a nota ${icone('seta')}</button><button class="sec" id="voltaNota">Corrigir</button><button class="sec" id="descartaNota">${icone('lixo')} Descartar</button></div>
      </div>`;
    $('#previewNota').scrollIntoView({ behavior: 'smooth', block: 'center' });
    $('#confirmaNota').addEventListener('click', async () => {
      $('#confirmaNota').disabled = true;
      try {
        const r = await api(`/notas/${nota.id}/emitir`, { method: 'POST' });
        const st = r.nota.status;
        const texto = {
          fila: `${icone('check')} <b>Pedido enviado!</b> A equipe Kontavy emite a nota e o PDF aparece aqui em "Minhas notas".`,
          processando: `${icone('check')} <b>Nota enviada para a prefeitura.</b> Em instantes ela aparece como emitida, com o PDF.`,
          emitida: `${icone('check')} <b>Nota emitida!</b> O PDF está em "Minhas notas".`,
          erro: `A Receita recusou a nota: ${esc(r.nota.erro || '')}. Nada foi emitido; confira os dados e peça de novo, ou fale com a Kontavy no WhatsApp.`,
        }[st] || 'Pedido enviado.';
        abaNotas({ texto, tipo: st === 'erro' ? 'erro' : 'ok' });
      } catch (err) { msgNota(esc(err.message), 'erro'); $('#confirmaNota').disabled = false; }
    });
    const descarta = async () => { await api(`/notas/${nota.id}`, { method: 'DELETE' }).catch(() => {}); };
    $('#voltaNota').addEventListener('click', async () => { await descarta(); $('#previewNota').innerHTML = ''; $('#formNota').hidden = false; });
    $('#descartaNota').addEventListener('click', async () => { await descarta(); abaNotas(); });
  } catch (err) { msgNota(esc(err.message), 'erro'); } finally { botao.disabled = false; }
}

// ----- Orçamentos -----
// ----- Cupom fiscal (NFC-e): digita o produto, o sistema sugere o tipo e os impostos, informa o valor -----
const PAGTOS_CUPOM = [['01', 'Dinheiro'], ['17', 'PIX'], ['04', 'Débito'], ['03', 'Crédito']];
// Preferências da impressão ficam neste aparelho (cada loja tem a sua impressora)
const prefCupom = () => { try { return { largura: 80, auto: true, ...JSON.parse(localStorage.getItem('vj-cupom') || '{}') }; } catch { return { largura: 80, auto: true }; } };
const salvaPrefCupom = (p) => { try { localStorage.setItem('vj-cupom', JSON.stringify(p)); } catch { /* sem armazenamento: usa o padrão */ } };
const linkImpressao = (id) => `/api/portal/vendas/${encodeURIComponent(id)}/imprimir?largura=${prefCupom().largura}`;
function linkZapCupom(venda, numero) {
  const tel = String(numero || '').replace(/\D/g, '');
  const nome = (eu && eu.usuario && eu.usuario.empresa && (eu.usuario.empresa.nomeFantasia || eu.usuario.empresa.razaoSocial)) || 'nossa loja';
  const texto = `Olá! Segue o seu cupom fiscal da ${nome}${venda.numero ? ` (nº ${venda.numero})` : ''}, no valor de ${brl(venda.total)}: ${venda.danfe}`;
  return `https://wa.me/${tel ? (tel.length <= 11 ? `55${tel}` : tel) : ''}?text=${encodeURIComponent(texto)}`;
}
function mascaraTel(v) {
  const c = String(v || '').replace(/\D/g, '').slice(0, 11);
  return c.length > 10 ? c.replace(/^(\d{2})(\d{5})(\d{0,4})/, '($1) $2-$3') : c.replace(/^(\d{2})(\d{4})(\d{0,4})/, '($1) $2-$3').replace(/^(\d{2})(\d{0,4})$/, '($1) $2');
}
async function abaCupom() {
  const el = $('#abaCupom');
  el.innerHTML = '<p class="vazio">Carregando…</p>';
  try {
    const v = await api('/vendas');
    const c = v.config;
    const pref = prefCupom();
    const bloqueio = !c.focus ? 'A emissão de cupom fiscal ainda está sendo ligada pelo escritório. Assim que estiver pronta, aparece aqui.'
      : !c.simples ? 'O cupom fiscal por aqui é para empresas do Simples Nacional e MEI. Fale com a equipe.' : '';
    el.innerHTML = `
      <h1>Cupom fiscal</h1>
      <p class="sub">Digite o <b>nome do produto</b> e o <b>valor</b>. O sistema já preenche o resto (NCM e impostos).${c.ambiente !== 'producao' ? ' <b>Modo de teste:</b> os cupons ainda não têm valor fiscal.' : ''}</p>
      ${bloqueio ? `<div class="card aviso-sim">${bloqueio}</div>` : ''}
      <div id="cInstalar"></div>
      <p id="msgCupom" hidden></p>
      <section class="card">
        <div id="cItens"></div>
        <button type="button" class="sec" id="cMais">${icone('mais')} Mais um produto</button>
        <span class="rotulo" style="display:block;margin-top:16px">Pagamento</span>
        <div class="pagtos">${PAGTOS_CUPOM.map(([k, n], i) => `<label><input type="radio" name="cPag" value="${k}" ${i === 0 ? 'checked' : ''}>${n}</label>`).join('')}</div>
        <div class="grade-cupom">
          <label class="campo"><span>CPF na nota <small>(opcional)</small></span><input id="cCpf" inputmode="numeric" maxlength="18" placeholder="000.000.000-00"></label>
          <label class="campo"><span>WhatsApp do cliente <small>(opcional)</small></span><input id="cZap" inputmode="tel" maxlength="16" placeholder="(11) 99999-9999"></label>
        </div>
        <div class="cupom-total"><span class="suave">Total</span><b id="cTotal">R$ 0,00</b></div>
        <div class="linha-botoes"><button class="btn azul largo" id="cEmitir" ${bloqueio ? 'disabled' : ''}>Emitir cupom ${icone('seta')}</button></div>
        <div class="cupom-pref">
          <label><input type="checkbox" id="cAuto" ${pref.auto ? 'checked' : ''}> Imprimir sozinho ao emitir</label>
          <label>Bobina <select id="cLarg"><option value="80" ${pref.largura === 80 ? 'selected' : ''}>80 mm</option><option value="58" ${pref.largura === 58 ? 'selected' : ''}>58 mm</option></select></label>
          <a href="/ajuda-cupom" target="_blank" rel="noopener">Como ligar a impressora</a>
        </div>
      </section>
      <section class="card">
        <h2>Últimos cupons</h2>
        <table class="lista-docs"><thead><tr><th>Data</th><th>Itens</th><th>Total</th><th></th></tr></thead><tbody>
        ${v.vendas.filter((x) => x.modelo === 'nfce').map((x) => `<tr><td>${data(x.criadoEm)}${x.numero ? `<br><small>Nº ${esc(x.numero)}</small>` : ''}</td><td>${esc(x.itens.map((i) => i.descricao).join(', ').slice(0, 80))}${x.ambiente === 'homologacao' ? ' <small>(teste)</small>' : ''}</td><td><b>${brl(x.total)}</b>${x.status !== 'emitida' ? `<br><small>${esc({ processando: 'processando', cancelada: 'cancelado' }[x.status] || x.status)}</small>` : ''}</td>
          <td class="acoes-cupom">${x.danfe && x.status === 'emitida' ? `<a class="sec" href="${linkImpressao(x.id)}" target="_blank" rel="noopener">Imprimir</a><a class="sec zap" href="${esc(linkZapCupom(x))}" target="_blank" rel="noopener">${icone('zap')} WhatsApp</a>` : ''}</td></tr>`).join('') || '<tr><td colspan="4" class="vazio">Nenhum cupom ainda.</td></tr>'}
        </tbody></table>
      </section>`;
    const msg = (t, tipo = 'erro') => { const m = $('#msgCupom'); m.className = tipo === 'ok' ? 'ok-form' : 'erro-form'; m.innerHTML = t; m.hidden = !t; if (t) m.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
    const itens = () => lerItensVendaRapida($('#cItens'));
    const soma = () => { $('#cTotal').textContent = brl(itens().reduce((t, i) => t + (Number(i.quantidade) || 0) * valorNumero(i.valor), 0)); };
    const linha = () => $('#cItens').append(linhaVendaRapida({ buscar: (q) => api(`/produtos/sugestoes?q=${encodeURIComponent(q)}`).then((r) => r.sugestoes), aoMudar: soma }));
    linha();
    mostraInstalar($('#cInstalar'));
    $('#cMais').addEventListener('click', linha);
    $('#cCpf').addEventListener('input', (ev) => { ev.target.value = mascaraDoc(ev.target.value); });
    $('#cZap').addEventListener('input', (ev) => { ev.target.value = mascaraTel(ev.target.value); });
    $('#cAuto').addEventListener('change', (ev) => salvaPrefCupom({ ...prefCupom(), auto: ev.target.checked }));
    $('#cLarg').addEventListener('change', (ev) => { salvaPrefCupom({ ...prefCupom(), largura: Number(ev.target.value) }); });
    $('#cEmitir').addEventListener('click', async () => {
      msg('');
      const it = itens();
      if (!it.length) return msg('Digite ao menos um produto.');
      const semTipo = it.find((i) => !i.produtoId && !i.ncm);
      if (semTipo) return msg(`Escolha na lista o tipo de "${esc(semTipo.descricao)}".`);
      const semValor = it.find((i) => !valorNumero(i.valor) && !i.produtoId);
      if (semValor) return msg(`Informe o valor de "${esc(semValor.descricao)}".`);
      const cpf = $('#cCpf').value.replace(/\D/g, '');
      if (cpf && cpf.length !== 11 && cpf.length !== 14) return msg('CPF/CNPJ na nota incompleto.');
      const zap = $('#cZap').value.replace(/\D/g, '');
      if (zap && zap.length < 10) return msg('WhatsApp do cliente incompleto (DDD + número).');
      // A janela da impressão abre já no clique (senão o navegador bloqueia) e recebe o cupom quando ele sai
      const janela = prefCupom().auto ? window.open('', '_blank') : null;
      if (janela) janela.document.write('<p style="font:16px system-ui;padding:24px">Emitindo o cupom…</p>');
      $('#cEmitir').disabled = true;
      try {
        const r = await api('/vendas', { body: { modelo: 'nfce', itens: it, pagamento: document.querySelector('[name=cPag]:checked').value, destinatario: { documento: cpf } } });
        const ok = r.venda.status === 'emitida' && r.venda.danfe;
        if (janela) { if (ok) janela.location.href = linkImpressao(r.venda.id); else janela.close(); }
        await abaCupom();
        msg(ok ? `Cupom nº ${esc(r.venda.numero)} emitido.
          <span class="linha-botoes" style="margin-top:10px"><a class="btn azul pequeno" href="${linkImpressao(r.venda.id)}" target="_blank" rel="noopener">Imprimir</a>
          <a class="btn pequeno zap" href="${esc(linkZapCupom(r.venda, zap))}" target="_blank" rel="noopener">${icone('zap')} Enviar no WhatsApp${zap ? '' : ' (escolher contato)'}</a></span>`
          : 'Cupom enviado; ainda processando na SEFAZ. Ele aparece na lista abaixo quando sair.', 'ok');
      } catch (err) {
        if (janela) janela.close();
        if (err.status === 401 || err.status === 402) return trataErro(err, el);
        msg(esc(err.message)); $('#cEmitir').disabled = false;
      }
    });
  } catch (err) { trataErro(err, el); }
}
// Atalho de app no celular/computador: usa o convite do navegador quando houver; no iPhone, explica o caminho
let convitePwa = null;
window.addEventListener('beforeinstallprompt', (ev) => { ev.preventDefault(); convitePwa = ev; const alvo = $('#cInstalar'); if (alvo) mostraInstalar(alvo); });
// Aberto pelo app da loja (start_url com ?app=1): lembra durante a sessão para não oferecer "instalar"
if (/[?&]app=1\b/.test(location.search)) { try { sessionStorage.setItem('kontta-app', '1'); } catch {} }
const dentroDoApp = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone || (() => { try { return sessionStorage.getItem('kontta-app') === '1'; } catch { return false; } })();
function mostraInstalar(alvo) {
  if (!alvo || dentroDoApp()) { if (alvo) alvo.innerHTML = ''; return; }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (!convitePwa && !ios) { alvo.innerHTML = ''; return; }
  alvo.innerHTML = `<div class="card aviso-app"><b>Deixe o cupom fiscal a um toque</b><span>${ios ? 'No iPhone: toque em Compartilhar e depois em <b>Adicionar à Tela de Início</b>.' : 'Instale o atalho na tela do celular ou do computador do caixa.'}</span>${ios ? '' : '<button class="btn azul pequeno" id="cInstBtn">Instalar atalho</button>'}</div>`;
  const b = $('#cInstBtn');
  if (b) b.addEventListener('click', async () => { convitePwa.prompt(); await convitePwa.userChoice.catch(() => null); convitePwa = null; alvo.innerHTML = ''; });
}

async function abaOrcamentos() {
  const el = $('#abaOrcamentos');
  el.innerHTML = '<p class="vazio">Carregando orçamentos…</p>';
  try {
    const { orcamentos } = await api('/orcamentos');
    el.innerHTML = `
      <h1>Orçamentos</h1>
      <p class="sub">Coloque o CNPJ do cliente, o que vai ser feito e os valores. O sistema monta um orçamento profissional com link para enviar.</p>
      <section class="card">
        <form id="formOrc">
          <div class="grade-form">
            <label class="campo"><span>CNPJ ou CPF do cliente</span><input id="oDoc" maxlength="18" placeholder="Somente números"></label>
            <label class="campo"><span>Nome do cliente</span><input id="oNome" maxlength="160" placeholder="Preenchido pelo CNPJ"></label>
            <label class="campo cheio"><span>Título do orçamento</span><input id="oTitulo" maxlength="160" placeholder="Ex.: Transporte de carga Sorocaba → Campinas (dezembro)"></label>
          </div>
          <div class="itens-orc"><span class="campo"><span>Itens</span></span><div id="itens"></div>
            <button type="button" class="add-item" id="addItem">${icone('mais')} Adicionar item</button></div>
          <div class="grade-form">
            <label class="campo"><span>Desconto (R$)</span><input id="oDesc" inputmode="decimal" placeholder="0,00"></label>
            <label class="campo"><span>Validade (dias)</span><input id="oVal" type="number" min="1" max="180" value="15"></label>
            <label class="campo"><span>Prazo de execução/entrega</span><input id="oPrazo" maxlength="200" placeholder="Ex.: 5 dias úteis após o aceite"></label>
            <label class="campo"><span>Condições de pagamento</span><input id="oPag" maxlength="300" placeholder="Ex.: 50% no aceite e 50% na entrega, via Pix"></label>
            <label class="campo cheio"><span>Escopo / detalhes do serviço</span><textarea id="oEscopo" rows="5" maxlength="6000" placeholder="Descreva o que está incluso"></textarea>
              ${eu.ia ? `<button type="button" class="btn-ia" id="iaEscopo">${icone('ia')} Escrever o escopo com IA</button>` : ''}</label>
            <label class="campo cheio"><span>Observações</span><textarea id="oObs" rows="2" maxlength="2000"></textarea></label>
          </div>
          <div class="total-orc" id="totalOrc"></div>
          <button class="btn azul">Gerar orçamento</button>
        </form>
      </section>
      <section class="card">
        <h2>Orçamentos gerados</h2>
        ${orcamentos.length ? `<table class="lista-docs"><thead><tr><th>Nº</th><th>Cliente</th><th class="ocultar-cel">Título</th><th>Total</th><th>Situação</th><th></th></tr></thead><tbody>
          ${orcamentos.map((o) => { const link = `${location.origin}/o/${o.token}`; return `<tr>
            <td>${String(o.numero).padStart(4, '0')}<br><small>${data(o.criadoEm)}</small></td>
            <td>${esc(o.cliente.nome)}</td><td class="ocultar-cel">${esc(o.titulo || '—')}</td><td>${brl(o.total)}</td>
            <td><select data-status="${o.id}" class="sel-status st-${o.status || 'aguardando'}">${['aguardando', 'aprovado', 'recusado'].map((s) => `<option value="${s}" ${(o.status || 'aguardando') === s ? 'selected' : ''}>${{ aguardando: 'Aguardando', aprovado: 'Aprovado', recusado: 'Recusado' }[s]}</option>`).join('')}</select>${o.respondidoPor && o.respondidoPor !== 'empresa' ? '<br><small>pelo cliente</small>' : ''}</td>
            <td class="acoes"><a href="/o/${esc(o.token)}" target="_blank" rel="noopener">Abrir</a><a target="_blank" rel="noopener" href="${linkZap(`Olá! Segue o orçamento${o.titulo ? ` "${o.titulo}"` : ''} no valor de ${brl(o.total)}: ${link}`, '')}">Enviar</a><button data-copia="${esc(link)}">Copiar link</button></td>
          </tr>`; }).join('')}</tbody></table>` : '<p class="vazio">Nenhum orçamento ainda.</p>'}
      </section>`;
    addItem(); recalc();
    $('#addItem').addEventListener('click', () => addItem());
    $('#oDesc').addEventListener('input', recalc);
    $('#oDoc').addEventListener('change', buscaCliente);
    if ($('#iaEscopo')) $('#iaEscopo').addEventListener('click', escopoIa);
    $('#formOrc').addEventListener('submit', salvaOrc);
    $$('[data-copia]').forEach((b) => b.addEventListener('click', () => { navigator.clipboard.writeText(b.dataset.copia); b.textContent = 'Copiado!'; }));
    $$('[data-status]').forEach((s) => s.addEventListener('change', async () => {
      try { await api(`/orcamentos/${s.dataset.status}`, { method: 'PATCH', body: { status: s.value } }); s.className = `sel-status st-${s.value}`; } catch (err) { alert(err.message); }
    }));
  } catch (err) { trataErro(err, el); }
}
const num = (v) => Number(String(v || '').replace(/\./g, '').replace(',', '.')) || 0;
function addItem() {
  const d = document.createElement('div');
  d.className = 'linha-item';
  d.innerHTML = '<input class="ides" placeholder="Descrição do item" maxlength="500"><input class="iqtd" type="number" min="0" step="any" value="1" aria-label="Quantidade"><input class="ival val" inputmode="decimal" placeholder="Valor unit. (R$)"><button type="button" class="rem" aria-label="Remover">✕</button>';
  $('#itens').appendChild(d);
  d.querySelectorAll('input').forEach((i) => i.addEventListener('input', recalc));
  d.querySelector('.rem').addEventListener('click', () => { d.remove(); recalc(); });
}
function itensForm() {
  return [...$$('#itens .linha-item')].map((d) => ({ descricao: d.querySelector('.ides').value, quantidade: Number(d.querySelector('.iqtd').value) || 1, valor: num(d.querySelector('.ival').value) })).filter((i) => i.descricao);
}
function recalc() {
  const sub = itensForm().reduce((t, i) => t + i.quantidade * i.valor, 0);
  const desc = num($('#oDesc').value);
  $('#totalOrc').textContent = `Total: ${brl(Math.max(0, sub - desc))}`;
}
async function buscaCliente() {
  const c = $('#oDoc').value.replace(/\D/g, '');
  if (c.length !== 14) return;
  try { const r = await fetch('/api/empresa/' + c); const j = await r.json(); if (r.ok) $('#oNome').value = j.empresa.razaoSocial; } catch {}
}
async function escopoIa() {
  const b = $('#iaEscopo'); b.disabled = true; b.textContent = 'Escrevendo…';
  try {
    const r = await api('/orcamentos/escopo', { method: 'POST', body: { itens: itensForm(), titulo: $('#oTitulo').value, cliente: $('#oNome').value } });
    $('#oEscopo').value = r.escopo;
  } catch (err) { alert(err.message); } finally { b.disabled = false; b.innerHTML = `${icone('ia')} Escrever o escopo com IA`; }
}
async function salvaOrc(ev) {
  ev.preventDefault();
  try {
    const { orcamento } = await api('/orcamentos', { method: 'POST', body: {
      documento: $('#oDoc').value, nomeCliente: $('#oNome').value, titulo: $('#oTitulo').value, itens: itensForm(),
      desconto: num($('#oDesc').value), validadeDias: $('#oVal').value, prazo: $('#oPrazo').value, pagamento: $('#oPag').value,
      escopo: $('#oEscopo').value, observacoes: $('#oObs').value,
    } });
    window.open(`/o/${orcamento.token}`, '_blank');
    abaOrcamentos();
  } catch (err) { alert(err.message); }
}

// ----- Conta -----
function abaConta() {
  const u = eu.usuario;
  $('#abaConta').innerHTML = `
    <h1>Minha conta</h1>
    <section class="card">
      <div class="kpis-empresa">
        <div><span>Nome</span><b>${esc(u.nome)}</b></div>
        <div><span>E-mail</span><b>${esc(u.email)}</b></div>
        <div><span>Plano</span><b>${esc(eu.plano ? eu.plano.nome : '—')}</b></div>
        <div><span>Acesso até</span><b>${u.dono ? 'Sem vencimento' : u.assinante ? data(u.planoAte) : 'Inativo'}</b></div>
      </div>
      <div class="linha-botoes"><button class="btn azul" id="trocarPlano">Ver planos / renovar</button><a class="sec" target="_blank" rel="noopener" href="${linkZap('Olá! Preciso de ajuda com minha conta na Área do Cliente.')}">${icone('zap')} Suporte</a></div>
    </section>`;
  $('#trocarPlano').addEventListener('click', mostraPlanos);
  $('#abaConta').insertAdjacentHTML('beforeend', '<section class="card" id="cardCert"><h2>Certificado digital</h2><p class="sub">Carregando…</p></section>');
  cardCertificado();
  const p = u.preferencias || {};
  $('#abaConta').insertAdjacentHTML('beforeend', `
    <section class="card">
      <h2>${icone('sino')} Resumo diário</h2>
      <p class="sub">Todo dia útil de manhã enviamos um resumo com os impostos que vencem, orçamentos pendentes, notas e alertas da sua empresa.</p>
      <form id="formPref" class="grade-form">
        <label class="campo cheio"><input type="checkbox" id="pResumo" ${p.resumo !== false ? 'checked' : ''}> Quero receber o resumo diário</label>
        <label class="campo"><input type="checkbox" id="pEmail" ${p.resumoEmail !== false ? 'checked' : ''}> Por e-mail (${esc(u.email)})</label>
        <label class="campo"><input type="checkbox" id="pZap" ${p.resumoWhatsapp !== false ? 'checked' : ''}> Pelo WhatsApp</label>
        <label class="campo"><span>Número do WhatsApp</span><input id="pTel" value="${esc(u.telefone || '')}" inputmode="tel" maxlength="20"></label>
        <label class="campo"><span>&nbsp;</span><span><input type="checkbox" id="pFunc" ${p.funcionarios ? 'checked' : ''}> A empresa tem funcionários (inclui FGTS, INSS e salários na agenda)</span></label>
        <div class="cheio"><button class="btn azul">Salvar preferências</button> <span id="okPref"></span></div>
      </form>
    </section>`);
  $('#formPref').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const r = await api('/preferencias', { method: 'PUT', body: { resumo: $('#pResumo').checked, resumoEmail: $('#pEmail').checked, resumoWhatsapp: $('#pZap').checked, funcionarios: $('#pFunc').checked, telefone: $('#pTel').value } });
      eu.usuario = r.usuario; $('#okPref').textContent = 'Salvo ✅';
    } catch (err) { $('#okPref').textContent = err.message; }
  });
  if (u.dono) return;
  $('#abaConta').insertAdjacentHTML('beforeend', `
    <section class="card">
      <h2>Excluir minha conta</h2>
      <p class="sub">O acesso é bloqueado na hora e o certificado digital é apagado. O escritório apaga os demais dados; notas e documentos fiscais ficam guardados só pelo prazo que a lei exige (5 anos). <a href="/privacidade" target="_blank" rel="noopener">Política de privacidade</a></p>
      <form id="formExcluir" class="grade-form">
        <label class="campo"><span>Confirme com a sua senha</span><input type="password" id="xSenha" required autocomplete="current-password"></label>
        <div class="cheio"><button class="sec" style="color:var(--urgente)">Excluir minha conta</button> <span id="xMsg"></span></div>
      </form>
    </section>`);
  $('#formExcluir').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!confirm('Excluir a conta? Você perde o acesso à Área do Cliente agora.')) return;
    try {
      await api('/excluir-conta', { method: 'POST', body: { senha: $('#xSenha').value } });
      alert('Conta excluída. O escritório foi avisado para apagar os seus dados.');
      location.href = '/';
    } catch (err) { $('#xMsg').textContent = err.message; }
  });
}

// Certificado A1: busca automática das notas da empresa
async function cardCertificado() {
  const el = $('#cardCert');
  let c;
  try { c = (await api('/certificado')).certificado; } catch (err) { return trataErro(err, el); }
  const topo = `<h2>${icone('nota')} Certificado digital: busca automática das notas</h2>`;
  if (!c.disponivel) { el.innerHTML = `${topo}<p class="sub">Em breve: conecte o certificado A1 da empresa e as notas chegam sozinhas, todo dia.</p>`; return; }
  if (c.ativo) {
    const vence = Math.ceil((Date.parse(c.validoAte) - Date.now()) / 86400000);
    el.innerHTML = `${topo}
      <p class="sub">Conectado. Todo dia buscamos nos serviços oficiais as <b>notas de compra (NF-e)</b> e as <b>notas de serviço do padrão nacional (NFS-e)</b> da empresa. Elas já entram no Simulador de impostos.</p>
      <div class="kpis-empresa">
        <div><span>Titular</span><b>${esc(c.titular)}</b></div>
        <div><span>Válido até</span><b style="${vence <= 30 ? 'color:var(--urgente)' : ''}">${data(c.validoAte)}${vence <= 30 ? ` (${Math.max(0, vence)} dias)` : ''}</b></div>
        <div><span>Notas baixadas</span><b>${(c.totalNotas || 0).toLocaleString('pt-BR')}</b></div>
        <div><span>Última busca</span><b>${c.ultimaBusca ? new Date(c.ultimaBusca).toLocaleString('pt-BR') : 'Em andamento…'}</b></div>
      </div>
      ${c.ultimoErro ? `<p class="erro-form">Última busca com problema: ${esc(c.ultimoErro)}. Tentamos de novo automaticamente.</p>` : ''}
      <div class="linha-botoes"><button class="btn azul" id="certBuscar">Buscar agora</button><button class="sec" id="certSair">Desconectar e apagar o certificado</button> <span id="certMsg"></span></div>`;
    $('#certBuscar').addEventListener('click', async () => {
      $('#certMsg').textContent = 'Buscando…';
      try { const r = await api('/certificado/buscar', { method: 'POST' }); $('#certMsg').textContent = `${r.resultado.novas} nota(s) nova(s).`; setTimeout(cardCertificado, 1500); } catch (err) { $('#certMsg').textContent = err.message; }
    });
    $('#certSair').addEventListener('click', async () => {
      if (!confirm('Desconectar? O certificado e as notas baixadas serão apagados do nosso sistema.')) return;
      try { await api('/certificado', { method: 'DELETE' }); cardCertificado(); } catch (err) { $('#certMsg').textContent = err.message; }
    });
    return;
  }
  el.innerHTML = `${topo}
    <p class="sub">Envie o <b>certificado A1</b> da empresa (arquivo .pfx ou .p12) e a senha.${eu.usuario.dono ? ' <b>Contador:</b> pode enviar aqui também o certificado de uma empresa cliente; ela entra na sua carteira automaticamente.' : ''} Todo dia buscamos as notas nos serviços oficiais da Receita, sem você precisar baixar nada.</p>
    <form id="formCert" class="grade-form">
      <label class="campo"><span>Arquivo do certificado</span><input type="file" id="certArq" accept=".pfx,.p12" required></label>
      <label class="campo"><span>Senha do certificado</span><input type="password" id="certSenha" required autocomplete="off"></label>
      <label class="campo cheio"><span style="display:flex;gap:10px;align-items:flex-start"><input type="checkbox" id="certOk" required style="width:auto;margin-top:4px"><span>Autorizo a ${esc(escritorio.razaoSocial || escritorio.nome || 'Kontavy')} a usar este certificado <b>somente para consultar e emitir as notas fiscais</b> da ${eu.usuario.dono ? 'empresa dona do certificado (a minha ou a de um cliente que me autorizou)' : 'minha empresa'}. Ele fica guardado criptografado e posso desconectar e apagar quando quiser.</span></span></label>
      <div class="cheio"><button class="btn azul">Conectar certificado</button> <span id="certMsg"></span></div>
    </form>
    <p class="sub" style="font-size:.85rem">Vem automático: notas de compra dos últimos 90 dias e todas as novas, e notas de serviço do padrão nacional. Notas de venda antigas e de loja (NFC-e) continuam pelo envio do arquivo .zip.</p>`;
  $('#formCert').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = $('#certArq').files[0];
    if (!f) return;
    if (f.size > 40000) { $('#certMsg').textContent = 'Arquivo grande demais para um certificado A1.'; return; }
    $('#certMsg').textContent = 'Conferindo o certificado…';
    const b64 = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.readAsDataURL(f); });
    try {
      const r = await api('/certificado', { method: 'POST', body: { pfx: b64, senha: $('#certSenha').value, autorizo: $('#certOk').checked } });
      if (r.carteira) {
        $('#formCert').reset();
        $('#certMsg').innerHTML = `✅ Certificado de <b>${esc(r.carteira.nome)}</b> (${docFmt(r.carteira.cnpj)}) conectado na sua carteira de clientes. Acompanhe em <a href="/admin">Admin › Meus clientes</a>.`;
        return;
      }
      cardCertificado();
    } catch (err) { $('#certMsg').textContent = err.message; }
  });
}

function trataErro(err, el) {
  if (err.status === 401) return inicia();
  if (err.status === 402) return mostraPlanos();
  el.innerHTML = `<p class="erro-form">${esc(err.message)}</p>`;
}

async function inicia() {
  try {
    eu = await api('/eu');
  } catch {
    tela('telaEntrada');
    $('#topoConta').hidden = true;
    return;
  }
  $('#topoConta').hidden = false;
  $('#nomeEmpresa').textContent = eu.usuario.empresa ? eu.usuario.empresa.razaoSocial : eu.usuario.nome;
  $('#linkAdmin').hidden = !eu.usuario.dono;
  if (!eu.usuario.assinante) return mostraPlanos();
  tela('telaApp');
  // Atalho do celular (ou link) abre direto na aba pedida: /area#cupom, /area#notas
  const pedida = location.hash.replace('#', '');
  abre(['notas', 'cupom', 'orcamentos', 'conta'].includes(pedida) ? pedida : 'empresa');
}
inicia();
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
