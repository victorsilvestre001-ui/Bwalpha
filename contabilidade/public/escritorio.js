// Painel do escritório: empresas da carteira -> notas fiscais, PGDAS-D/DAS e configuração.
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const doc = (d) => { const c = String(d || ''); return c.length === 14 ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : c.length === 11 ? c.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : c; };
const data = (d) => (d ? new Date(d).toLocaleDateString('pt-BR') : '—');
const dataIso = (d) => (d ? d.split('-').reverse().join('/') : '—');
const icone = (id) => `<svg class="i"><use href="#i-${id}"/></svg>`;
const iniciais = (n) => String(n || '?').replace(/\b(LTDA|ME|EPP|EIRELI|S\/?A|SLU)\b/gi, '').replace(/[^\p{L}\s]/gu, '').trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
// cIndOp da reforma (igual a portal/servicos.js)
const INDOP = { '020201': 'Serviço sobre bem imóvel', '030101': 'Serviço presencial na pessoa', '050101': 'Serviço sobre bem móvel', '060101': 'Transporte de passageiros', '070101': 'Transporte de carga', '100301': 'Demais serviços' };
function indOpServico(codigo) {
  const c = String(codigo || '').replace(/\D/g, '').padStart(6, '0');
  const item = c.slice(0, 2); const sub = c.slice(0, 4);
  if (item === '07' && !['0701', '0703'].includes(sub)) return '020201';
  if (['04', '06'].includes(item) || ['0801', '0802'].includes(sub) || item === '12') return '030101';
  if (item === '14') return '050101';
  if (sub === '1601') return '060101';
  if (sub === '1602') return '070101';
  return '100301';
}
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const comp = (c) => `${MESES[+c.slice(5, 7) - 1]}/${c.slice(0, 4)}`;
const pct = (v) => `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;

let senha = '';
try { senha = sessionStorage.getItem('senhaAdmin') || ''; } catch { /* sem armazenamento */ }

async function api(caminho, { method, body } = {}) {
  const r = await fetch('/api/admin/portal' + caminho, { method: method || (body ? 'POST' : 'GET'), headers: { 'x-admin-senha': senha, 'Content-Type': 'application/json', ...(api.versao ? { 'x-versao-painel': api.versao } : {}) }, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  const j = await r.json().catch(() => ({}));
  if (r.status === 409 && j.versaoNova) { aviso(j.erro); setTimeout(() => location.reload(), 800); throw new Error('Painel atualizado. Faça o pedido de novo em instantes.'); }
  // Saiu versão nova do site com a página aberta: recarrega para não usar código antigo
  const versao = r.headers.get('x-versao');
  if (versao) {
    if (api.versao && api.versao !== versao) { aviso('Saiu uma versão nova do painel. Atualizando…'); setTimeout(() => location.reload(), 800); throw new Error('Painel atualizado. Faça o pedido de novo em instantes.'); }
    api.versao = versao;
  }
  if (!r.ok) throw Object.assign(new Error(j.erro || 'Erro inesperado'), { status: r.status, dados: j });
  return j;
}

function aviso(texto, tipo = 'ok') {
  const el = $('#aviso');
  el.className = `aviso ${tipo === 'erro' ? 'erro' : ''}`;
  el.innerHTML = `${tipo === 'erro' ? '' : icone('check')}<span>${texto}</span>`;
  el.hidden = false;
  clearTimeout(aviso.t);
  aviso.t = setTimeout(() => { el.hidden = true; }, 4200);
}

// Diálogo genérico: devolve uma Promise com o resultado do botão clicado
function dialogo({ titulo, sub = '', corpo = '', botoes = [] }) {
  const dlg = $('#dlg');
  $('#dlgCorpo').innerHTML = `<div class="dlg-cab"><h2>${titulo}</h2>${sub ? `<p>${sub}</p>` : ''}</div><div class="dlg-corpo">${corpo}</div><div class="dlg-pe">${botoes.map((b, i) => `<button type="button" class="btn ${b.classe || ''}" data-b="${i}">${b.texto}</button>`).join('')}</div>`;
  dlg.showModal();
  return new Promise((ok) => {
    $$('[data-b]', dlg).forEach((btn) => btn.addEventListener('click', async () => {
      const b = botoes[+btn.dataset.b];
      if (b.acao) {
        btn.disabled = true;
        try { const r = await b.acao(dlg); if (r === false) { btn.disabled = false; return; } ok(r); dlg.close(); } catch (err) { btn.disabled = false; mostraErroDlg(err.message); }
      } else { ok(b.valor); dlg.close(); }
    }));
    dlg.addEventListener('cancel', () => ok(null), { once: true });
  });
}
function mostraErroDlg(texto) {
  let el = $('#dlg .msg.erro');
  if (!el) { el = document.createElement('p'); el.className = 'msg erro'; $('#dlg .dlg-corpo').append(el); }
  el.textContent = texto;
}

// ---------- Entrada ----------
// Cada pessoa entra com o próprio e-mail; a senha geral do painel continua valendo para o responsável
let modoPainel = false;
let EU = { usuario: null, gestor: false };
const erroLogin = (t) => { $('#erroLogin').textContent = t; $('#erroLogin').hidden = !t; };
$('#trocaModo').addEventListener('click', (e) => {
  e.preventDefault();
  modoPainel = !modoPainel;
  $('#modoConta').hidden = modoPainel; $('#modoPainel').hidden = !modoPainel;
  $('#trocaModo').textContent = modoPainel ? 'Entrar com e-mail e senha' : 'Entrar com a senha geral do painel';
  erroLogin('');
  (modoPainel ? $('#senha') : $('#email')).focus();
});
$('#formLogin').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  erroLogin('');
  if (modoPainel) {
    senha = $('#senha').value;
    try { sessionStorage.setItem('senhaAdmin', senha); } catch { /* ok */ }
    return inicia(true);
  }
  const email = $('#email').value.trim();
  if (!email || !$('#senhaConta').value) return erroLogin('Informe e-mail e senha.');
  const r = await fetch('/api/portal/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ email, senha: $('#senhaConta').value }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return erroLogin(j.erro || 'Não foi possível entrar.');
  $('#senhaConta').value = '';
  inicia(true);
});
$('#sair').addEventListener('click', async (e) => {
  e.preventDefault();
  senha = '';
  try { sessionStorage.removeItem('senhaAdmin'); } catch { /* ok */ }
  await fetch('/api/portal/sair', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
  location.hash = ''; location.reload();
});

async function inicia(tentou) {
  try {
    EU = await api('/equipe/eu');
    $('#telaLogin').hidden = true;
    $('#app').hidden = false;
    desenhaConta();
    await carregaIntegra();
    if (EU.usuario && EU.usuario.trocarSenha) location.hash = '#/conta';
    rota();
    contaPedidos();
  } catch (err) {
    $('#app').hidden = true;
    $('#telaLogin').hidden = false;
    if (tentou || senha) erroLogin(err.status === 401 ? (modoPainel ? 'Senha incorreta.' : 'Este acesso não tem permissão no painel do escritório.') : err.message);
  }
}

const PAPEL = { dono: 'Responsável', equipe: 'Funcionário' };
function desenhaConta() {
  const u = EU.usuario;
  $('#menuConta').hidden = !u;
  if (u) { $('#contaIni').textContent = iniciais(u.nome); $('#contaNome').textContent = u.nome; $('#contaPapel').textContent = PAPEL[u.papel] || ''; }
}
window.addEventListener('hashchange', rota);

// Menu: 4 seções + Configurações. Cada rota acende o item da seção a que pertence.
const SECAO = { '': 'inicio', inicio: 'inicio', empresas: 'empresas', empresa: 'empresas', pedidos: 'notas', cupom: 'notas', obrigacoes: 'obrigacoes', config: 'config', integra: 'config', whatsapp: 'config', equipe: 'config', conta: 'config', assistente: 'config', chat: 'chat', contratacoes: 'contratacoes' };
function rota() {
  const partes = location.hash.replace(/^#\/?/, '').split('?')[0].split('/');
  const secao = SECAO[partes[0]] || 'inicio';
  $$('.lateral [data-menu]').forEach((a) => a.classList.toggle('ativo', a.dataset.menu === secao));
  if (partes[0] === 'empresa' && partes[1]) return telaEmpresa(partes[1], partes[2] || 'geral');
  if (partes[0] === 'pedidos') return comSeg(telaPedidos, 'pedidos');
  if (partes[0] === 'integra') return telaIntegra();
  if (EU.usuario && EU.usuario.trocarSenha) return telaConta();
  if (partes[0] === 'equipe' && EU.gestor) return telaEquipe();
  if (partes[0] === 'obrigacoes') return telaObrigacoes();
  if (partes[0] === 'cupom') return comSeg(telaCupom, 'cupom');
  if (partes[0] === 'whatsapp' && EU.gestor) return telaWhatsapp();
  if (partes[0] === 'conta' && EU.usuario) return telaConta();
  if (partes[0] === 'config') return telaConfig();
  if (partes[0] === 'assistente') return telaAssistente();
  if (partes[0] === 'chat') return telaChat();
  if (partes[0] === 'contratacoes') return telaContratacoes(partes[1]);
  if (partes[0] === 'empresas') return telaEmpresas();
  return telaInicio();
}
// "Notas e cupons": a fila de notas de serviço e o cupom/venda ficam lado a lado, numa troca no topo
const segNotas = (atual) => `<nav class="seg" id="segNotas" aria-label="Notas e cupons"><a href="#/pedidos" class="${atual === 'pedidos' ? 'ativo' : ''}">Notas de serviço com a equipe</a><a href="#/cupom" class="${atual === 'cupom' ? 'ativo' : ''}">Cupom e venda</a></nav>`;
async function comSeg(tela, atual) {
  await tela();
  if (!$('#segNotas')) $('#conteudo').insertAdjacentHTML('afterbegin', segNotas(atual));
}

async function contaPedidos() {
  try {
    const { pedidos } = await apiContrat('');
    const n = pedidos.filter((p) => ['cadastro', 'novo'].includes(p.status)).length;
    $('#contContrat').textContent = n; $('#contContrat').hidden = !n;
  } catch { /* ok */ }
  try {
    const { notas } = await api('/notas');
    const n = notas.filter((x) => ['fila', 'erro'].includes(x.status)).length;
    $('#contPedidos').textContent = n; $('#contPedidos').hidden = !n;
  } catch { /* ok */ }
  try {
    const o = await api('/escritorio/obrigacoes');
    const n = o.itens.filter((x) => x.status === 'atrasada').length;
    $('#contAtraso').textContent = n; $('#contAtraso').hidden = !n;
  } catch { /* ok */ }
}

// ---------- Situação resumida de uma empresa (uma etiqueta só) ----------
function situacaoEmp(e) {
  if (e.situacaoFiscal && e.situacaoFiscal.regular === false) return { nivel: 'erro', texto: 'Pendência na Receita', atencao: true };
  if (e.das && ['calculada', 'aprovada'].includes(e.das.status)) return { nivel: 'atencao', texto: `DAS de ${comp(e.das.competencia)} a declarar`, atencao: true };
  if (e.pendentes) return { nivel: 'atencao', texto: `${e.pendentes} nota(s) com a equipe`, atencao: true };
  if (!e.certificado.ativo) return { nivel: 'neutro', texto: 'Sem certificado', atencao: false };
  const dias = Math.ceil((Date.parse(e.certificado.validoAte) - Date.now()) / 86400000);
  if (dias <= 30) return { nivel: 'atencao', texto: `Certificado vence ${data(e.certificado.validoAte)}`, atencao: true };
  return { nivel: 'ok', texto: 'Tudo certo', atencao: false };
}
const chipSit = (s) => `<span class="chip ${s.nivel}">${esc(s.texto)}</span>`;

// Escolher a empresa antes de uma ação rápida (emitir nota, gerar DAS)
async function escolheEmpresa(titulo, filtro = () => true) {
  const { empresas } = await api('/escritorio/empresas');
  const lista = empresas.filter(filtro);
  return new Promise((ok) => {
    dialogo({
      titulo, sub: 'Digite parte do nome ou do CNPJ.',
      corpo: `<input id="escBusca" placeholder="Buscar empresa" autocomplete="off" aria-label="Buscar empresa"><div class="esc-lista" id="escLista"></div>`,
      botoes: [{ texto: 'Cancelar', valor: null }],
    }).then((v) => ok(v || null));
    const desenha = () => {
      const q = semAcento($('#escBusca').value.trim()).replace(/[./-]/g, '');
      const achadas = lista.filter((e) => !q || semAcento(`${e.nome} ${e.fantasia}`).includes(q) || e.cnpj.includes(q)).slice(0, 8);
      $('#escLista').innerHTML = achadas.map((e) => `<button type="button" data-esc="${e.id}"><span class="avatar mini">${esc(iniciais(e.fantasia || e.nome))}</span><span><b>${esc(e.nome)}</b><small>${doc(e.cnpj)}</small></span></button>`).join('') || '<p class="vazio">Nenhuma empresa.</p>';
      $$('[data-esc]').forEach((b) => b.addEventListener('click', () => { ok(b.dataset.esc); $('#dlg').close(); }));
    };
    $('#escBusca').addEventListener('input', desenha);
    desenha();
    $('#escBusca').focus();
  });
}

// ---------- Início: o que fazer agora ----------
async function telaInicio() {
  const el = $('#conteudo');
  el.innerHTML = '<p class="vazio">Carregando…</p>';
  const [{ empresas }, obr] = await Promise.all([api('/escritorio/empresas'), api('/escritorio/obrigacoes').catch(() => null)]);
  const h = new Date().getHours();
  const nome = EU.usuario ? EU.usuario.nome.split(' ')[0] : '';
  const saudacao = `${h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'}${nome ? `, ${esc(nome)}` : ''}`;
  const hoje = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  // Precisa de atenção: atrasos por empresa, Receita, DAS a declarar, certificados
  const itens = [];
  const atrasos = {};
  if (obr) for (const x of obr.itens.filter((i) => i.status === 'atrasada')) (atrasos[x.empresaId] = atrasos[x.empresaId] || { nome: x.empresa, n: 0 }).n++;
  for (const [id, a] of Object.entries(atrasos)) itens.push({ cor: 'erro', titulo: a.nome, texto: `${a.n} obrigação(ões) em atraso`, link: `#/empresa/${id}/obrigacoes`, botao: 'Resolver', forte: true });
  for (const e of empresas.filter((x) => x.situacaoFiscal && x.situacaoFiscal.regular === false)) itens.push({ cor: 'erro', titulo: e.nome, texto: 'Pendência na Receita (situação fiscal)', link: `#/empresa/${e.id}/obrigacoes`, botao: 'Ver', forte: true });
  const dasPend = empresas.filter((e) => e.das && ['calculada', 'aprovada'].includes(e.das.status));
  if (dasPend.length) itens.push({ cor: 'atencao', titulo: `${dasPend.length} empresa(s) com DAS a declarar`, texto: dasPend.slice(0, 3).map((e) => e.fantasia || e.nome).join(', ') + (dasPend.length > 3 ? '…' : ''), link: '#/empresas?f=atencao', botao: 'Ver empresas' });
  const fila = empresas.reduce((t, e) => t + (e.pendentes || 0), 0);
  if (fila) itens.push({ cor: 'atencao', titulo: `${fila} nota(s) esperando a equipe`, texto: 'Emissão manual ou recusadas pela Receita', link: '#/pedidos', botao: 'Abrir fila' });
  const vencendo = empresas.filter((e) => e.certificado.ativo && Math.ceil((Date.parse(e.certificado.validoAte) - Date.now()) / 86400000) <= 30);
  if (vencendo.length) itens.push({ cor: 'atencao', titulo: `${vencendo.length} certificado(s) vencendo em 30 dias`, texto: vencendo.map((e) => e.fantasia || e.nome).slice(0, 3).join(', '), link: '#/empresas', botao: 'Ver' });
  const semCert = empresas.filter((e) => !e.certificado.ativo).length;
  if (semCert) itens.push({ cor: 'neutro', titulo: `${semCert} empresa(s) sem certificado digital`, texto: 'Sem ele a nota não sai sozinha', link: '#/empresas?f=semcert', botao: 'Ver empresas' });
  const urgentes = itens.filter((i) => i.cor !== 'neutro').length;
  const notasMes = empresas.reduce((t, e) => t + e.notasMes.valor, 0);
  const qtdNotas = empresas.reduce((t, e) => t + e.notasMes.quantidade, 0);
  const comNotas = empresas.filter((e) => e.notasMes.quantidade).length;
  const comDas = empresas.filter((e) => e.das);
  const dasOk = comDas.filter((e) => ['entregue', 'das_disponivel', 'paga'].includes(e.das.status)).length;
  const compDas = comDas[0] && comDas[0].das.competencia;
  el.innerHTML = `
    <div class="cab inicio-cab">
      <div><h1>${saudacao}</h1><p>${esc(hoje.charAt(0).toUpperCase() + hoje.slice(1))} · ${urgentes ? `${urgentes} ${urgentes === 1 ? 'coisa pede' : 'coisas pedem'} sua atenção` : 'tudo em dia'}</p></div>
      <div class="busca-inicio"><div class="busca">${icone('busca')}<input id="buscaIni" placeholder="Buscar empresa ou CNPJ" autocomplete="off" aria-label="Buscar empresa ou CNPJ"></div><div class="esc-lista flutua" id="buscaRes" hidden></div></div>
    </div>
    <section class="acoes-rapidas" aria-label="Ações rápidas">
      <button type="button" class="acao principal" data-acao="nota">${icone('nota')}<b>Emitir nota de serviço</b><small>NFS-e nacional</small></button>
      <a class="acao" href="#/cupom">${icone('cupom')}<b>Venda ou cupom</b><small>NF-e e NFC-e</small></a>
      <button type="button" class="acao" data-acao="das">${icone('calc')}<b>Gerar guia DAS</b><small>Simples Nacional</small></button>
      <button type="button" class="acao" data-acao="empresa">${icone('mais')}<b>Nova empresa</b><small>Só o CNPJ</small></button>
    </section>
    <section class="kpis tres" aria-label="Resumo do mês">
      <div class="kpi"><span>Empresas</span><b>${empresas.length}</b><small>${empresas.filter((e) => e.emissao === 'producao').length} com emissão automática</small></div>
      <div class="kpi"><span>Notas no mês</span><b>${brl(notasMes)}</b><small>${qtdNotas} nota(s) · ${comNotas} empresa(s)</small></div>
      <div class="kpi"><span>DAS${compDas ? ` de ${comp(compDas)}` : ''}</span><b>${dasOk} de ${comDas.length}</b><small>declarados ou com guia</small></div>
    </section>
    <section class="card sem-pad atencao-card" aria-labelledby="tAtencao">
      <div class="card-topo"><h2 id="tAtencao">Precisa de atenção</h2><a href="#/obrigacoes">Ver prazos</a></div>
      ${itens.length ? `<ul class="atencao-lista">${itens.slice(0, 7).map((i) => `<li><span class="ponto ${i.cor}"></span><span class="txt"><b>${esc(i.titulo)}</b><small>${esc(i.texto)}</small></span><a class="btn ${i.forte ? 'primario' : ''}" href="${i.link}">${i.botao}</a></li>`).join('')}</ul>` : `<p class="tudo-certo">${icone('check')} Nada pendente agora.</p>`}
    </section>
    <form class="card pedir" id="formPedir">
      <h2>Pedir em uma frase</h2>
      <div class="pedir-linha"><input id="pedirTxt" placeholder="Ex.: puxar guia da AGEN de novembro" aria-label="O que você precisa?"><button class="btn ouro">${icone('raio')} Fazer</button></div>
      <a class="suave" href="#/assistente">Ver pedidos anteriores</a>
    </form>`;
  // Busca: mostra até 6 empresas e abre a escolhida
  const res = $('#buscaRes');
  $('#buscaIni').addEventListener('input', (ev) => {
    const q = semAcento(ev.target.value.trim()).replace(/[./-]/g, '');
    if (!q) { res.hidden = true; return; }
    const achadas = empresas.filter((e) => semAcento(`${e.nome} ${e.fantasia}`).includes(q) || e.cnpj.includes(q)).slice(0, 6);
    res.innerHTML = achadas.map((e) => `<a href="#/empresa/${e.id}"><span class="avatar mini">${esc(iniciais(e.fantasia || e.nome))}</span><span><b>${esc(e.nome)}</b><small>${doc(e.cnpj)}</small></span></a>`).join('') || '<p class="vazio">Nenhuma empresa.</p>';
    res.hidden = false;
  });
  $('#buscaIni').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { const a = res.querySelector('a'); if (a) location.hash = a.getAttribute('href'); } });
  $$('[data-acao]').forEach((b) => b.addEventListener('click', async () => {
    if (b.dataset.acao === 'empresa') return cadastraEmpresa();
    const id = await escolheEmpresa(b.dataset.acao === 'nota' ? 'Emitir nota de qual empresa?' : 'Gerar DAS de qual empresa?', b.dataset.acao === 'das' ? (e) => /simples|mei/i.test(e.regime) : () => true);
    if (id) location.hash = `#/empresa/${id}/${b.dataset.acao === 'nota' ? 'notas' : 'das'}`;
  }));
  $('#formPedir').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const pedido = $('#pedirTxt').value.trim();
    if (!pedido) return;
    // Com a IA ligada, o pedido vai para o Assistente (conversa); sem ela, o pedido por frase de sempre
    if (await chatAtivo()) { sessionStorage.setItem('chatPergunta', pedido); location.hash = '#/chat'; return; }
    const btn = ev.target.querySelector('button'); btn.disabled = true; btn.textContent = 'Fazendo…';
    let reg;
    try { const r = await executaPedido(pedido); reg = { pedido, ok: true, resposta: r.texto, link: r.link }; } catch (err) { reg = { pedido, ok: false, resposta: err.message }; }
    gravaHist([{ ...reg, em: new Date().toISOString() }, ...leHist()]);
    if (!location.hash || location.hash.startsWith('#/inicio')) { $('#pedirTxt').value = ''; btn.disabled = false; btn.innerHTML = `${icone('raio')} Fazer`; }
    aviso(esc(reg.resposta), reg.ok ? 'ok' : 'erro');
  });
}

// ---------- Configurações: o que não é do dia a dia ----------
function telaConfig() {
  const cartoes = [
    ['#/integra', 'engr', 'Integra Contador', 'Certificado do escritório e procuração (e-CAC)', true],
    ['#/whatsapp', 'link', 'WhatsApp', 'Avisos automáticos para os clientes', EU.gestor],
    ['#/equipe', 'pessoas', 'Equipe', 'Acessos e carteira de cada funcionário', EU.gestor],
    ['#/conta', 'chave', 'Minha conta', 'Nome, e-mail e senha', !!EU.usuario],
    ['#/assistente', 'raio', 'Pedidos por frase', 'Histórico do que você pediu ao painel', true],
    ['/admin', 'link', 'Contatos e outras ferramentas', 'Leads do site e ferramentas antigas', EU.gestor],
  ].filter((c) => c[4]);
  $('#conteudo').innerHTML = `
    <div class="cab"><div><h1>Configurações</h1><p>O que você ajusta de vez em quando.</p></div></div>
    <div class="grade-config">${cartoes.map(([href, ic, t, s]) => `<a class="card cartao-config" href="${href}">${icone(ic)}<span><b>${t}</b><small>${s}</small></span>${icone('seta')}</a>`).join('')}</div>`;
}

// ---------- Rotina do dia 05 (PGDAS-D, DAS e DCTFWeb automáticos) ----------
const situacaoRotina = (x) => {
  if (!x.automatico) return ['neutro', 'Desligada'];
  if (x.pgdas === 'das_disponivel') return ['info', x.das ? `DAS enviado · ${brl(x.das.valor)}` : 'DAS enviado'];
  if (x.pgdas === 'paga') return ['ok', 'DAS pago'];
  if (x.pgdas === 'entregue') return ['ok', 'Sem movimento, entregue'];
  if (x.conferir) return ['atencao', 'Para conferir'];
  if (x.erro) return ['erro', 'Receita recusou'];
  return ['neutro', 'Aguardando'];
};
const situacaoDctf = (d) => (!d ? ['neutro', '—'] : d.status === 'entregue' ? ['info', d.guia && d.guia.valor ? `DARF enviado · ${brl(d.guia.valor)}` : 'DARF enviado'] : d.status === 'paga' ? ['ok', 'Paga'] : d.erro ? ['atencao', 'Aguardando o eSocial'] : ['neutro', 'Aguardando']);
async function cartaoRotinaMes() {
  const el = $('#rotinaMes');
  if (!el) return;
  let r;
  try { r = await api('/escritorio/rotina-mensal'); } catch { return; }
  const emp = r.empresas;
  if (!emp.length) return;
  const conta = (f) => emp.filter(f).length;
  const das = conta((x) => ['das_disponivel', 'paga'].includes(x.pgdas));
  const zer = conta((x) => x.pgdas === 'entregue');
  const conf = conta((x) => x.automatico && !['das_disponivel', 'paga', 'entregue'].includes(x.pgdas) && (x.conferir || x.erro));
  const dctf = conta((x) => x.dctfweb && ['entregue', 'paga'].includes(x.dctfweb.status));
  const nDctf = conta((x) => x.dctfweb);
  const dia05 = r.dia05.split('-').reverse().join('/');
  const antes = new Date().toISOString().slice(0, 10) < r.dia05;
  el.innerHTML = `<div class="card rotina-mes">
    <div><b>${icone('raio')} Rotina do dia 05 · ${comp(r.competencia)}</b>
    <small>${!r.ativo ? 'Liga quando o Integra Contador estiver ativo.' : antes ? `Roda em ${dia05}: entrega o PGDAS-D, emite o DAS e manda aos clientes; DCTFWeb até o dia 15. Lembretes nos dias 10, 15 e no vencimento.` : `${das} DAS enviado(s) · ${zer} sem movimento · DCTFWeb ${dctf}/${nDctf}${conf ? ` · <b class="txt-atencao">${conf} para conferir</b>` : ''}`}</small></div>
    <button class="btn" id="verRotina">Ver empresas</button></div>`;
  $('#verRotina').addEventListener('click', () => dialogo({
    titulo: `Rotina do dia 05 · ${comp(r.competencia)}`,
    sub: 'PGDAS-D e DAS do mês passado; DCTFWeb das empresas com pró-labore ou funcionários. O que não dá para afirmar fica para conferir: nada é transmitido no escuro.',
    corpo: `<div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Empresa</th><th>PGDAS-D e DAS</th><th>DCTFWeb</th></tr></thead><tbody>${emp.map((x) => { const [c, t] = situacaoRotina(x); const [cd, td] = situacaoDctf(x.dctfweb); return `<tr><td><a href="#/empresa/${x.id}/das">${esc(x.nome)}</a></td><td><span class="chip ${c}">${esc(t)}</span>${x.conferir ? `<ul class="lista-dlg">${x.conferir.map((m) => `<li><small>${esc(m)}</small></li>`).join('')}</ul>` : x.erro ? `<br><small class="suave">${esc(x.erro)}</small>` : ''}</td><td><span class="chip ${cd}">${esc(td)}</span>${x.dctfweb && x.dctfweb.erro ? `<br><small class="suave">${esc(x.dctfweb.erro)}</small>` : ''}</td></tr>`; }).join('')}</tbody></table></div>`,
    botoes: [{ texto: 'Fechar', classe: 'primario', valor: true }],
  }));
}

// ---------- Empresas ----------
let filtroEmp = 'todas';
async function telaEmpresas() {
  const el = $('#conteudo');
  el.innerHTML = '<p class="vazio">Carregando empresas…</p>';
  const { empresas } = await api('/escritorio/empresas');
  const f = (location.hash.match(/[?&]f=(\w+)/) || [])[1];
  if (f) filtroEmp = f;
  const sit = new Map(empresas.map((e) => [e.id, situacaoEmp(e)]));
  const nAtencao = empresas.filter((e) => sit.get(e.id).atencao).length;
  const nSemCert = empresas.filter((e) => !e.certificado.ativo).length;
  el.innerHTML = `
    <div class="cab">
      <div><h1>${EU.gestor ? 'Empresas' : 'Minhas empresas'}</h1><p>${empresas.length} empresa(s) · clique para abrir</p></div>
      <div class="acoes-cab">${EU.gestor ? `<button class="btn grande" id="preencheTodas" title="Município e código do serviço pelo CNAE, nas empresas que ainda não têm">${icone('raio')} Preencher códigos de todas</button>` : ''}<button class="btn primario grande" id="novaEmp">${icone('mais')} Nova empresa</button></div>
    </div>
    <div id="rotinaMes"></div>
    <div class="ferramentas">
      <div class="busca">${icone('busca')}<input id="buscaEmp" placeholder="Nome ou CNPJ" aria-label="Buscar empresa"></div>
      <div class="filtros">${[['todas', `Todas · ${empresas.length}`], ['atencao', `Precisam de atenção · ${nAtencao}`], ['semcert', `Sem certificado · ${nSemCert}`]].map(([v, t]) => `<button class="filtro ${filtroEmp === v ? 'ativo' : ''}" data-f="${v}" aria-pressed="${filtroEmp === v}">${t}</button>`).join('')}</div>
    </div>
    <div class="card sem-pad"><table class="tabela"><thead><tr><th>Empresa</th><th class="ocultar-cel">Regime</th><th>Situação</th><th class="num">Notas no mês</th><th><span class="sr">Abrir</span></th></tr></thead><tbody id="linhasEmp"></tbody></table></div>`;
  const desenha = () => {
    const q = $('#buscaEmp').value.trim().toLowerCase().replace(/[./-]/g, '');
    const lista = empresas.filter((e) => (!q || (e.nome + ' ' + e.fantasia).toLowerCase().includes(q) || e.cnpj.includes(q))
      && (filtroEmp !== 'atencao' || sit.get(e.id).atencao) && (filtroEmp !== 'semcert' || !e.certificado.ativo));
    $('#linhasEmp').innerHTML = lista.length ? lista.map((e) => `
      <tr class="clicavel" data-id="${e.id}">
        <td><div class="empresa-cel"><span class="avatar">${esc(iniciais(e.fantasia || e.nome))}</span><div><b>${esc(e.nome)}</b><small>${doc(e.cnpj)}${e.municipio ? ` · ${esc(e.municipio)}` : ''}${EU.gestor && e.equipe && e.equipe.length ? ` · ${e.equipe.map((m) => esc(m.nome.split(' ')[0])).join(', ')}` : ''}</small></div></div></td>
        <td class="ocultar-cel">${esc(e.regime === 'Simples Nacional' ? 'Simples' : e.regime)}</td>
        <td>${chipSit(sit.get(e.id))}</td>
        <td class="num">${e.notasMes.quantidade ? `<b>${brl(e.notasMes.valor)}</b><br><small>${e.notasMes.quantidade} nota(s)</small>` : '<span class="suave">—</span>'}</td>
        <td class="acoes"><a href="#/empresa/${e.id}" class="lnk">Abrir</a></td>
      </tr>`).join('') : `<tr><td colspan="5" class="vazio">${!empresas.length && !EU.gestor ? 'Você ainda não tem empresas. Clique em "Nova empresa" ou peça ao responsável para passar as suas.' : 'Nenhuma empresa encontrada.'}</td></tr>`;
    $$('#linhasEmp tr[data-id]').forEach((tr) => tr.addEventListener('click', (ev) => { if (!ev.target.closest('a')) location.hash = `#/empresa/${tr.dataset.id}`; }));
  };
  $('#buscaEmp').addEventListener('input', desenha);
  $$('[data-f]').forEach((b) => b.addEventListener('click', () => { filtroEmp = b.dataset.f; $$('[data-f]').forEach((x) => { x.classList.toggle('ativo', x === b); x.setAttribute('aria-pressed', x === b); }); desenha(); }));
  $('#novaEmp').addEventListener('click', cadastraEmpresa);
  cartaoRotinaMes();
  const bPre = $('#preencheTodas');
  if (bPre) bPre.addEventListener('click', async () => {
    bPre.disabled = true;
    bPre.innerHTML = `${icone('raio')} Preenchendo…`;
    try {
      const r = await api('/escritorio/preencher-codigos', { method: 'POST' });
      const sem = r.semServico || [];
      await dialogo({
        titulo: 'Códigos preenchidos',
        sub: `${r.preenchidas} empresa(s) atualizada(s) pela atividade (CNAE) da Receita.`,
        corpo: sem.length ? `<p>Sem código de serviço (atividade de comércio ou indústria, que vende por NF-e/NFC-e). Se alguma também presta serviço, escolha o código na Configuração dela:</p><ul class="lista-dlg">${sem.map((x) => `<li><a href="#/empresa/${x.id}/config">${esc(x.nome)}</a> <small class="suave">${esc(x.cnae)} · ${esc(x.atividade)}</small></li>`).join('')}</ul>` : '<p>Todas as empresas já têm município e código do serviço.</p>',
        botoes: [{ texto: 'Fechar', classe: 'primario', valor: true }],
      });
      telaEmpresas();
    } catch (err) { aviso(esc(err.message), 'erro'); bPre.disabled = false; bPre.innerHTML = `${icone('raio')} Preencher códigos de todas`; }
  });
  desenha();
}

const chipCert = (e) => {
  if (!e.certificado.ativo) return '<span class="chip erro">Não conectado</span>';
  const dias = Math.ceil((Date.parse(e.certificado.validoAte) - Date.now()) / 86400000);
  return dias <= 30 ? `<span class="chip atencao">Vence ${data(e.certificado.validoAte)}</span>` : `<span class="chip ok">Até ${data(e.certificado.validoAte)}</span>`;
};
const chipEmissao = (v) => ({ producao: '<span class="chip ok">Automática</span>', homologacao: '<span class="chip info">Em teste</span>' })[v] || '<span class="chip neutro">Manual</span>';
const chipDas = (s) => ({ calculada: '<span class="chip atencao">A declarar</span>', aprovada: '<span class="chip atencao">A declarar</span>', entregue: '<span class="chip ok">Sem movimento</span>', das_disponivel: '<span class="chip info">Guia enviada</span>', paga: '<span class="chip ok">Paga</span>' })[s] || `<span class="chip neutro">${esc(s)}</span>`;

async function cadastraEmpresa() {
  const r = await dialogo({
    titulo: 'Cadastrar empresa',
    sub: 'Os dados (razão social, endereço, regime) vêm da Receita pelo CNPJ.',
    corpo: `<label class="campo"><span>CNPJ da empresa</span><input id="dCnpj" inputmode="numeric" placeholder="00.000.000/0000-00" autofocus></label>
            <label class="campo"><span>WhatsApp do cliente (opcional)</span><input id="dTel" placeholder="(11) 99999-9999"></label>
            <label class="campo"><span>Pró-labore de cada sócio administrador, em salários mínimos (opcional)</span><input id="dPl" inputmode="decimal" placeholder="Ex.: 2"></label>`,
    botoes: [{ texto: 'Cancelar', valor: null }, { texto: 'Cadastrar', classe: 'primario', acao: async (d) => {
      const pl = Number(String($('#dPl', d).value || '').replace(',', '.'));
      return api('/empresas', { body: { cnpj: $('#dCnpj', d).value, telefone: $('#dTel', d).value, ...(pl > 0 ? { prolabore: { salariosMinimos: pl } } : {}) } });
    } }],
  });
  if (r && r.usuario) {
    const pl = r.prolabore;
    if (pl && pl.erro) aviso(`Empresa cadastrada, mas o pró-labore não foi salvo: ${esc(pl.erro)}`, 'erro');
    else aviso(`Empresa cadastrada${r.preenchidos && r.preenchidos.length ? ` com ${r.preenchidos.join(', ')} preenchidos` : ''}${pl ? `. Pró-labore: ${brl(pl.calculo.empresa.proLabore)} por mês, guia do INSS ${brl(pl.calculo.empresa.guiaInss)}` : ''}.`);
    location.hash = pl && !pl.erro ? `#/empresa/${r.usuario.id}/prolabore` : `#/empresa/${r.usuario.id}/config`;
  }
}

// ---------- Empresa ----------
// Abas agrupadas: Notas e cupons (serviço + venda) e Impostos (DAS + prazos e situação fiscal)
const GRUPOS_ABA = [
  ['geral', 'Visão geral', 'predio', ['geral', 'prolabore', 'esocial']],
  ['notas', 'Notas e cupons', 'nota', ['notas', 'vendas']],
  ['das', 'Impostos', 'calc', ['das', 'obrigacoes']],
  ['clientes', 'Clientes', 'pessoas', ['clientes']],
  ['config', 'Configurações', 'engr', ['config']],
];
const SUBABAS = {
  notas: [['notas', 'Notas de serviço'], ['vendas', 'Vendas e cupons']],
  vendas: [['notas', 'Notas de serviço'], ['vendas', 'Vendas e cupons']],
  das: [['das', 'PGDAS-D e DAS'], ['obrigacoes', 'Prazos e situação fiscal']],
  obrigacoes: [['das', 'PGDAS-D e DAS'], ['obrigacoes', 'Prazos e situação fiscal']],
  geral: [['geral', 'Resumo'], ['prolabore', 'Pró-labore e funcionários'], ['esocial', 'eSocial']],
  prolabore: [['geral', 'Resumo'], ['prolabore', 'Pró-labore e funcionários'], ['esocial', 'eSocial']],
  esocial: [['geral', 'Resumo'], ['prolabore', 'Pró-labore e funcionários'], ['esocial', 'eSocial']],
};
async function telaEmpresa(id, aba) {
  const el = $('#conteudo');
  if (!telaEmpresa.atual || telaEmpresa.atual !== id) el.innerHTML = '<p class="vazio">Carregando…</p>';
  telaEmpresa.atual = id;
  let d;
  try { d = await api(`/escritorio/empresas/${id}`); } catch (err) { el.innerHTML = `<p class="msg erro">${esc(err.message)}</p>`; return; }
  const e = d.empresa;
  const alerta = e.situacaoFiscal && e.situacaoFiscal.regular === false;
  el.innerHTML = `
    <a class="migalha" href="#/empresas">${icone('volta')} Empresas</a>
    <div class="cab empresa-cab">
      <div class="empresa-topo">
        <span class="avatar grande">${esc(iniciais(e.fantasia || e.nome))}</span>
        <div><h1>${esc(e.fantasia || e.nome)}</h1>
          <div class="meta"><span class="suave">${doc(e.cnpj)}${e.municipio ? ` · ${esc(e.municipio)}/${esc(e.uf)}` : ''} · ${esc(e.regime)}</span>${chipCert(e)}${chipEmissao(e.emissao)}</div>
        </div>
      </div>
      <div class="acoes-empresa">
        <a class="btn primario grande" href="#/empresa/${id}/notas">${icone('nota')} Emitir nota</a>
        <a class="btn grande" href="#/empresa/${id}/vendas">${icone('cupom')} Venda ou cupom</a>
        ${/simples|mei/i.test(e.regime) ? `<a class="btn grande" href="#/empresa/${id}/das">${icone('calc')} Gerar DAS</a>` : ''}
      </div>
    </div>
    <nav class="abas" aria-label="Seções da empresa">
      ${GRUPOS_ABA.map(([alvo, nome, ic, inclui]) => `<a href="#/empresa/${id}/${alvo}" class="${inclui.includes(aba) ? 'ativo' : ''}" ${inclui.includes(aba) ? 'aria-current="page"' : ''}>${icone(ic)} ${nome}${alvo === 'das' && alerta ? ' <span class="cont-aba alerta">!</span>' : ''}${alvo === 'clientes' ? ` <span class="cont-aba">${d.clientes.filter((c) => c.salvo).length}</span>` : ''}</a>`).join('')}
    </nav>
    ${SUBABAS[aba] ? `<nav class="seg" aria-label="Escolha">${SUBABAS[aba].map(([a, t]) => `<a href="#/empresa/${id}/${a}" class="${a === aba ? 'ativo' : ''}">${t}</a>`).join('')}</nav>` : ''}
    <section id="abaCorpo"></section>`;
  ({ geral: abaGeral, notas: abaNotas, vendas: abaVendas, clientes: abaClientes, das: abaDas, prolabore: abaProlabore, esocial: abaEsocial, obrigacoes: abaObrigacoes, config: abaConfig })[aba]?.(d);
}

// Visão geral: o mês da empresa, as últimas notas e os próximos prazos
async function abaGeral(d) {
  const e = d.empresa;
  const el = $('#abaCorpo');
  const sf = e.situacaoFiscal;
  const [v, o, pl] = await Promise.all([api(`/escritorio/empresas/${e.id}/vendas`).catch(() => null), api(`/escritorio/empresas/${e.id}/obrigacoes`).catch(() => null), e.regime === 'MEI' ? null : api(`/escritorio/empresas/${e.id}/prolabore`).catch(() => null)]);
  const ultimas = [
    ...d.notas.map((n) => ({ em: n.enviadaEm || n.criadoEm, titulo: `${n.numero ? `NFS-e nº ${n.numero}` : 'NFS-e'} · ${n.tomador ? n.tomador.nome : ''}`, valor: n.valor, status: n.status, link: `#/empresa/${e.id}/notas` })),
    ...(v ? v.vendas.filter((x) => x.ambiente === 'producao').map((x) => ({ em: x.criadoEm, titulo: `${x.modelo === 'nfe' ? 'NF-e' : 'Cupom'}${x.numero ? ` nº ${x.numero}` : ''} · ${(x.destinatario && x.destinatario.nome) || 'Consumidor'}`, valor: x.total, status: x.status, link: `#/empresa/${e.id}/vendas` })) : []),
  ].sort((a, b) => String(b.em).localeCompare(String(a.em))).slice(0, 5);
  const hoje = new Date().toISOString().slice(0, 10);
  const prazos = o ? o.itens.filter((x) => x.status !== 'ok' && (x.status === 'atrasada' || x.data >= hoje)).sort((a, b) => a.data.localeCompare(b.data)).slice(0, 5) : [];
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  el.innerHTML = `
    <section class="kpis tres" aria-label="Números do mês">
      <div class="kpi"><span>Notas no mês</span><b>${brl(e.notasMes.valor)}</b><small>${e.notasMes.quantidade} nota(s) de serviço</small></div>
      <div class="kpi"><span>${e.das ? `DAS de ${comp(e.das.competencia)}` : 'DAS'}</span><b>${e.das ? brl(e.das.valor) : '—'}</b><small>${e.das ? chipDas(e.das.status) : 'Sem apuração'}</small></div>
      <div class="kpi"><span>Situação na Receita</span><b class="${!sf ? '' : sf.regular ? 'txt-ok' : 'txt-erro'}">${!sf ? 'Não consultada' : sf.erro ? 'Sem acesso' : sf.regular ? 'Regular' : 'Com pendências'}</b><small>${sf && sf.em ? `consultado em ${data(sf.em)}` : 'consulta mensal automática'}</small></div>
    </section>
    <div class="grade-2">
      <section class="card sem-pad" aria-labelledby="tUlt">
        <div class="card-topo"><h2 id="tUlt">Últimas notas</h2><a href="#/empresa/${e.id}/notas">Ver todas</a></div>
        ${ultimas.length ? `<ul class="lista-simples">${ultimas.map((x) => { const [cls, txt] = STATUS_NOTA[x.status] || (x.status === 'cancelada' ? ['neutro', 'Cancelada'] : ['neutro', x.status]); return `<li><a href="${x.link}"><span class="txt"><b>${esc(x.titulo)}</b><small>${data(x.em)}</small></span><b>${brl(x.valor)}</b><span class="chip ${cls}">${txt}</span></a></li>`; }).join('')}</ul>` : '<p class="vazio">Nenhuma nota ainda.</p>'}
      </section>
      <section class="card sem-pad" aria-labelledby="tPrazos">
        <div class="card-topo"><h2 id="tPrazos">Próximos prazos</h2><a href="#/empresa/${e.id}/obrigacoes">Calendário</a></div>
        ${prazos.length ? `<ul class="lista-simples">${prazos.map((x) => `<li><a href="#/empresa/${e.id}/${x.tipo === 'das' ? 'das' : 'obrigacoes'}"><span class="dia ${x.status === 'atrasada' ? 'atrasado' : ''}"><b>${x.data.slice(8, 10)}</b><small>${MES[+x.data.slice(5, 7) - 1]}</small></span><span class="txt"><b>${esc(x.titulo)}</b><small>${esc(x.detalhe || '')}</small></span><span class="chip ${ST_OBR[x.status][0]}">${ST_OBR[x.status][1]}</span></a></li>`).join('')}</ul>` : `<p class="tudo-certo">${icone('check')} Nada pendente.</p>`}
      </section>
    </div>
    ${pl ? cardFolha(e, pl) : ''}`;
}

// Resumo do pró-labore e dos funcionários na Visão geral, com atalho para mexer
function cardFolha(e, pl) {
  const c = pl.calculo;
  const ir = `#/empresa/${e.id}/prolabore`;
  if (!c) return `<section class="card folha-resumo" aria-labelledby="tFolha"><div class="card-topo"><h2 id="tFolha">Pró-labore e funcionários</h2></div><p class="suave">Nada cadastrado ainda. Diga quantos salários mínimos os sócios retiram e quem são os funcionários: o painel calcula INSS, IRRF, FGTS, custo e o Fator R.</p><a class="btn primario" href="${ir}">${icone('mais')} Cadastrar pró-labore e funcionários</a></section>`;
  const em = c.empresa;
  const fr = c.fatorR && c.fatorR.sujeito && c.fatorR.fator != null ? c.fatorR : null;
  const pessoas = [...c.socios.map((x) => [x.nome, `Sócio · ${x.salariosMinimos != null ? `${String(x.salariosMinimos).replace('.', ',')} SM` : 'valor fixo'}`, x.bruto, x.liquido]), ...(c.empregados || []).map((x) => [x.nome, 'Funcionário', x.salario, x.liquido])];
  return `
    <section class="card folha-resumo" aria-labelledby="tFolha">
      <div class="card-topo"><h2 id="tFolha">Pró-labore e funcionários</h2><a class="btn" href="${ir}">Editar</a></div>
      <div class="folha-nums">
        <div><span>Folha do mês</span><b>${brl(em.proLabore + em.salarios)}</b><small>${c.socios.length} sócio(s) · ${(c.empregados || []).length} funcionário(s)</small></div>
        <div><span>Guia do INSS</span><b>${brl(em.guiaInss)}</b><small>DCTFWeb, dia 20</small></div>
        <div><span>${em.fgts ? 'FGTS + IRRF' : 'IRRF'}</span><b>${brl(em.fgts + em.irrf)}</b><small>${em.fgts ? `FGTS ${brl(em.fgts)}` : 'retido na fonte'}</small></div>
        <div><span>Custo da empresa</span><b>${brl(em.custoMensal)}</b><small>por mês</small></div>
        ${fr ? `<div><span>Fator R</span><b>${pct(fr.fator)}</b><small><span class="chip ${fr.anexo === 'III' ? 'ok' : 'atencao'}">Anexo ${fr.anexo}</span></small></div>` : ''}
      </div>
      <ul class="lista-simples folha-pessoas">${pessoas.map(([n, t, b, l]) => `<li><a href="${ir}"><span class="txt"><b>${esc(n)}</b><small>${t}</small></span><span class="txt num"><b>${brl(b)}</b><small>líquido ${brl(l)}</small></span></a></li>`).join('')}</ul>
      ${fr && fr.anexo === 'V' ? `<p class="msg atencao">Fator R abaixo de 28%: com ${String(fr.minimo.salariosMinimosPorSocio).replace('.', ',')} SM por sócio a empresa vai para o Anexo III. <a href="${ir}">Ver</a></p>` : ''}
    </section>`;
}

// ----- Vendas: NF-e (venda) e NFC-e (cupom) pela Focus -----
const PAGTOS = [['01', 'Dinheiro'], ['17', 'PIX'], ['03', 'Cartão de crédito'], ['04', 'Cartão de débito'], ['15', 'Boleto'], ['99', 'Outros']];
const impressaoVenda = (empId, vendaId) => `/api/admin/portal/escritorio/empresas/${encodeURIComponent(empId)}/vendas/${encodeURIComponent(vendaId)}/imprimir`;
const zapVenda = (e, x) => `https://wa.me/?text=${encodeURIComponent(`Olá! Segue o seu cupom fiscal da ${e.fantasia || e.nome}${x.numero ? ` (nº ${x.numero})` : ''}, no valor de ${brl(x.total)}: ${x.danfe}`)}`;
const ST_VENDA = { emitida: ['ok', 'Emitida'], processando: ['info', 'Processando'], cancelada: ['neutro', 'Cancelada'] };
async function abaVendas(d) {
  const e = d.empresa;
  const el = $('#abaCorpo');
  el.innerHTML = '<p class="vazio">Carregando vendas…</p>';
  const v = await api(`/escritorio/empresas/${e.id}/vendas`);
  const c = v.config;
  const prod = v.produtos;
  const faixa = !c.focus ? '<div class="faixa atencao">Para emitir NF-e e cupom fiscal, falta ligar a Focus NFe: crie a conta, cadastre a empresa lá (certificado A1, inscrição estadual e CSC) e coloque o token no Railway (FOCUS_NFE_TOKEN).</div>'
    : !c.simples ? '<div class="faixa atencao">Nesta primeira versão a emissão é para empresas do Simples Nacional e MEI.</div>'
    : !(c.empresaFocus && c.empresaFocus.configurada) ? `<div class="faixa atencao">${icone('chave')}<span>Esta empresa ainda não foi configurada para o cupom fiscal (inscrição estadual, CSC e certificado na Focus).</span><button class="btn pequeno primario" id="vConf">Configurar agora</button></div>`
    : `<div class="faixa ${c.ambiente === 'producao' ? 'ok' : 'info'}">${icone('raio')}<span>${c.ambiente === 'producao' ? '<b>Produção:</b> as notas têm valor fiscal.' : '<b>Teste (homologação):</b> as notas não têm valor fiscal.'}</span><button class="btn pequeno" id="vAmb">${c.ambiente === 'producao' ? 'Voltar para teste' : 'Ligar produção'}</button></div>`;
  el.innerHTML = `${faixa}
    <div class="grade-nota">
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h2 style="margin:0">Nova venda</h2><button type="button" class="btn pequeno" id="vRem" ${!c.focus || !c.simples ? 'disabled' : ''}>Remessa para conserto</button></div>
        <div class="segmentos" style="grid-template-columns:1fr 1fr">
          <label><input type="radio" name="vMod" value="nfce" checked><b>Cupom fiscal (NFC-e)</b><small class="suave">venda no balcão, consumidor final</small></label>
          <label><input type="radio" name="vMod" value="nfe"><b>NF-e de venda</b><small class="suave">para empresa ou entrega</small></label>
        </div>
        <label class="campo"><span>Cliente: CPF ou CNPJ <small id="vDocObs">(opcional no cupom)</small></span><input id="vDoc" inputmode="numeric" placeholder="000.000.000-00"></label>
        <div id="vNfe" hidden>
          <label class="campo"><span>Nome do cliente</span><input id="vNome" maxlength="60"></label>
          <div class="form-obra"><label class="campo"><span>CEP</span><input id="vCep" inputmode="numeric" placeholder="00000-000"></label><label class="campo"><span>Número</span><input id="vNum" placeholder="123"></label></div>
          <label class="campo"><span>Inscrição estadual do cliente <small>(se for contribuinte)</small></span><input id="vIe" inputmode="numeric"></label>
          <label class="campo"><span>Frete cobrado do cliente (R$) <small>(opcional; entra no total da nota)</small></span><input id="vFrete" inputmode="decimal" placeholder="0,00"></label>
        </div>
        <span class="rotulo">Produtos</span>
        <div id="vItens"></div>
        <button type="button" class="lnk" id="vMais">${icone('mais')} Adicionar produto</button>
        <label class="campo" style="margin-top:12px"><span>Pagamento</span><select id="vPag">${PAGTOS.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label>
        <div class="linha-info"><span class="suave">Total</span><b id="vTotal" style="font-size:1.3rem">R$ 0,00</b></div>
        <button class="btn primario largo" id="vEmitir" ${!c.focus || !c.simples ? 'disabled' : ''}>Conferir e emitir ${icone('seta')}</button>
        <p class="suave" style="font-size:.82rem">Digite o nome do produto: o sistema sugere o NCM e os impostos. Produto novo fica cadastrado e marcado para conferir. <a href="/ajuda-cupom" target="_blank" rel="noopener">Como ligar a impressora</a></p>
        <p id="vMsg" class="msg erro" hidden></p>
      </div>
      <div class="card sem-pad">
        <div style="padding:18px 22px 6px;display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0">Produtos</h2><button class="btn pequeno" id="pNovo">${icone('mais')} Produto</button></div>
        <table class="tabela"><thead><tr><th>Produto</th><th>NCM</th><th class="num">Preço</th><th></th></tr></thead><tbody>
        ${prod.map((p) => `<tr data-p="${p.id}"><td><b>${esc(p.descricao)}</b>${p.conferir ? ' <span class="chip atencao">conferir</span>' : ''}<br><small class="suave">${esc(p.codigo || '')} · ${esc(p.unidade)} · CFOP ${esc(p.cfop)} · CSOSN ${esc(p.csosn)}</small></td><td>${esc(p.ncm)}</td><td class="num">${brl(p.valor)}</td><td class="acoes"><button class="lnk" data-pe="${p.id}">Editar</button><button class="lnk perigo" data-px="${p.id}">Excluir</button></td></tr>`).join('') || '<tr><td colspan="4" class="vazio">Nenhum produto cadastrado.</td></tr>'}
        </tbody></table>
      </div>
    </div>
    <div class="card sem-pad" style="margin-top:18px">
      <div style="padding:18px 22px 6px"><h2 style="margin:0">Vendas emitidas</h2></div>
      <table class="tabela"><thead><tr><th>Data</th><th>Tipo</th><th>Cliente</th><th class="num">Total</th><th>Situação</th><th></th></tr></thead><tbody>
      ${v.vendas.map((x) => { const [cl, tx] = ST_VENDA[x.status] || ['neutro', x.status]; return `<tr><td>${data(x.criadoEm)}${x.numero ? `<br><small>Nº ${esc(x.numero)}${x.serie ? `/${esc(x.serie)}` : ''}</small>` : ''}</td><td>${x.modelo === 'nfe' ? 'NF-e' : 'Cupom'}${x.ambiente === 'homologacao' ? '<br><small class="suave">teste</small>' : ''}</td><td>${esc((x.destinatario && (x.destinatario.nome || doc(x.destinatario.documento))) || 'Consumidor')}</td><td class="num"><b>${brl(x.total)}</b></td><td><span class="chip ${cl}">${tx}</span></td>
        <td class="acoes"><div class="acoes-col">${x.danfe && x.modelo === 'nfce' && x.status === 'emitida' ? `<a class="lnk" href="${impressaoVenda(e.id, x.id)}" target="_blank" rel="noopener">${icone('pdf')} Imprimir</a><a class="lnk" href="${esc(zapVenda(e, x))}" target="_blank" rel="noopener">WhatsApp</a>` : x.danfe ? `<a class="lnk" href="${esc(x.danfe)}" target="_blank" rel="noopener">${icone('pdf')} ${x.modelo === 'nfe' ? 'DANFE' : 'Cupom'}</a>` : ''}${x.xml ? `<a class="lnk" href="${esc(x.xml)}" target="_blank" rel="noopener">XML</a>` : ''}${x.status === 'emitida' ? `<button class="lnk perigo" data-vc="${x.id}">Cancelar</button>` : ''}</div></td></tr>`; }).join('') || '<tr><td colspan="6" class="vazio">Nenhuma venda ainda.</td></tr>'}
      </tbody></table>
    </div>`;
  const recarrega = () => abaVendas(d);
  const msg = (t) => { $('#vMsg').textContent = t; $('#vMsg').hidden = !t; };
  const modelo = () => $$('[name=vMod]').find((r) => r.checked).value;
  $$('[name=vMod]').forEach((r) => r.addEventListener('change', () => { $('#vNfe').hidden = modelo() !== 'nfe'; $('#vDocObs').textContent = modelo() === 'nfe' ? '(obrigatório)' : '(opcional no cupom)'; }));
  if ($('#vConf')) $('#vConf').addEventListener('click', async () => { if (await configuraFocus({ id: e.id, nome: e.nome, cnpj: e.cnpj, certificado: !!(e.certificado && e.certificado.ativo) }, c.empresaFocus)) recarrega(); });
  if ($('#vAmb')) $('#vAmb').addEventListener('click', async () => {
    const prodNovo = c.ambiente !== 'producao';
    if (prodNovo && !(await dialogo({ titulo: 'Ligar produção?', sub: 'As próximas notas terão valor fiscal. Faça antes um teste em homologação.', botoes: [{ texto: 'Cancelar', valor: false }, { texto: 'Ligar produção', classe: 'primario', valor: true }] }))) return;
    await api(`/escritorio/empresas/${e.id}/vendas/ambiente`, { body: { ambiente: prodNovo ? 'producao' : 'homologacao' } }); recarrega();
  });
  // Itens da venda
  const linhaItem = () => $('#vItens').append(linhaVendaRapida({ buscar: (q) => api(`/escritorio/empresas/${e.id}/produtos/sugestoes?q=${encodeURIComponent(q)}`).then((r) => r.sugestoes), aoMudar: soma }));
  const num = (s) => Number(String(s || '').replace(/\./g, '').replace(',', '.')) || 0;
  const itens = () => lerItensVendaRapida($('#vItens'));
  const soma = () => { $('#vTotal').textContent = brl(itens().reduce((t, i) => t + Number(i.quantidade || 0) * num(i.valor), 0) + (modelo() === 'nfe' ? num($('#vFrete').value) : 0)); };
  linhaItem();
  $('#vFrete').addEventListener('input', () => soma());
  $('#vMais').addEventListener('click', linhaItem);
  $('#vRem').addEventListener('click', () => remessaConserto(e, recarrega));
  $('#vEmitir').addEventListener('click', async () => {
    msg('');
    const it = itens();
    if (!it.length) return msg('Digite ao menos um produto.');
    const semTipo = it.find((i) => !i.produtoId && !i.ncm);
    if (semTipo) return msg(`Escolha na lista o tipo de "${semTipo.descricao}".`);
    const semValor = it.find((i) => !i.produtoId && !num(i.valor));
    if (semValor) return msg(`Informe o valor de "${semValor.descricao}".`);
    const docC = $('#vDoc').value.replace(/\D/g, '');
    if (modelo() === 'nfe' && docC.length !== 11 && docC.length !== 14) return msg('Na NF-e informe o CPF ou CNPJ do cliente.');
    if (modelo() === 'nfe' && docC.length === 11 && $('#vCep').value.replace(/\D/g, '').length !== 8) return msg('Na NF-e para CPF informe o CEP e o número do cliente.');
    const ok = await dialogo({ titulo: `Emitir ${modelo() === 'nfe' ? 'NF-e' : 'cupom fiscal'}?`, sub: `${c.ambiente === 'producao' ? 'Com valor fiscal.' : 'Em teste (homologação), sem valor fiscal.'} Total ${$('#vTotal').textContent}.`, botoes: [{ texto: 'Voltar', valor: false }, { texto: 'Emitir', classe: 'ouro', valor: true }] });
    if (!ok) return;
    $('#vEmitir').disabled = true;
    // Cupom: a janela da impressão abre já (senão o navegador bloqueia) e recebe o cupom quando ele sai
    const janela = modelo() === 'nfce' ? window.open('', '_blank') : null;
    if (janela) janela.document.write('<p style="font:16px system-ui;padding:24px">Emitindo o cupom…</p>');
    try {
      const r = await api(`/escritorio/empresas/${e.id}/vendas`, { body: { modelo: modelo(), itens: it, pagamento: $('#vPag').value, frete: modelo() === 'nfe' ? $('#vFrete').value : '', destinatario: { documento: docC, nome: $('#vNome').value, cep: $('#vCep').value, numero: $('#vNum').value, ie: $('#vIe').value } } });
      aviso(r.venda.status === 'emitida' ? `${modelo() === 'nfe' ? 'NF-e' : 'Cupom'} nº ${esc(r.venda.numero)} emitido.` : 'Enviada à SEFAZ; ainda processando.');
      if (janela) { if (r.venda.status === 'emitida' && r.venda.danfe) janela.location.href = impressaoVenda(e.id, r.venda.id); else janela.close(); }
      else if (r.venda.danfe) window.open(r.venda.danfe, '_blank', 'noopener');
      recarrega();
    } catch (err) { if (janela) janela.close(); msg(err.message); $('#vEmitir').disabled = false; }
  });
  // Produtos
  const formProduto = (p = {}) => `<div class="form-2">
      <label class="campo"><span>Descrição</span><input id="fpDesc" maxlength="120" value="${esc(p.descricao || '')}"></label>
      <label class="campo"><span>Código interno</span><input id="fpCod" maxlength="60" value="${esc(p.codigo || '')}"></label>
      <label class="campo"><span>NCM (8 dígitos)</span><input id="fpNcm" inputmode="numeric" value="${esc(p.ncm || '')}" placeholder="8714.10.00"></label>
      <label class="campo"><span>Preço</span><input id="fpVal" inputmode="decimal" value="${p.valor ? String(p.valor.toFixed(2)).replace('.', ',') : ''}"></label>
      <label class="campo"><span>Unidade</span><input id="fpUn" maxlength="6" value="${esc(p.unidade || 'UN')}"></label>
      <label class="campo"><span>CFOP</span><select id="fpCfop"><option value="5102">5102 · Venda de mercadoria</option><option value="5405" ${p.cfop === '5405' ? 'selected' : ''}>5405 · Venda com ST já recolhida</option><option value="5101" ${p.cfop === '5101' ? 'selected' : ''}>5101 · Venda de produção própria</option></select></label>
      <label class="campo"><span>CSOSN (Simples)</span><select id="fpCsosn"><option value="102">102 · Sem crédito de ICMS</option><option value="500" ${p.csosn === '500' ? 'selected' : ''}>500 · ICMS já cobrado por ST</option><option value="101" ${p.csosn === '101' ? 'selected' : ''}>101 · Com permissão de crédito</option></select></label>
      <label class="campo"><span>PIS/COFINS</span><select id="fpPis"><option value="49">49 · Outras saídas (padrão)</option><option value="04" ${p.pisCst === '04' ? 'selected' : ''}>04 · Monofásico (ex.: autopeças)</option></select></label>
      <label class="campo"><span>Origem</span><select id="fpOrig"><option value="0">0 · Nacional</option><option value="1" ${String(p.origem) === '1' ? 'selected' : ''}>1 · Importação direta</option><option value="2" ${String(p.origem) === '2' ? 'selected' : ''}>2 · Importado no mercado interno</option></select></label>
    </div>`;
  const lerProduto = () => ({ descricao: $('#fpDesc').value, codigo: $('#fpCod').value, ncm: $('#fpNcm').value, valor: $('#fpVal').value, unidade: $('#fpUn').value, cfop: $('#fpCfop').value, csosn: $('#fpCsosn').value, pisCst: $('#fpPis').value, origem: $('#fpOrig').value });
  $('#pNovo').addEventListener('click', async () => { if (await dialogo({ titulo: 'Novo produto', corpo: formProduto(), botoes: [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'primario', acao: () => api(`/escritorio/empresas/${e.id}/produtos`, { body: lerProduto() }) }] })) recarrega(); });
  $$('[data-pe]', el).forEach((b) => b.addEventListener('click', async () => { const p = prod.find((x) => x.id === b.dataset.pe); if (await dialogo({ titulo: 'Editar produto', corpo: formProduto(p), botoes: [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'primario', acao: () => api(`/escritorio/empresas/${e.id}/produtos/${p.id}`, { method: 'PUT', body: lerProduto() }) }] })) recarrega(); }));
  $$('[data-px]', el).forEach((b) => b.addEventListener('click', async () => { await api(`/escritorio/empresas/${e.id}/produtos/${b.dataset.px}`, { method: 'DELETE' }); recarrega(); }));
  $$('[data-vc]', el).forEach((b) => b.addEventListener('click', async () => {
    const r = await dialogo({ titulo: 'Cancelar nota?', sub: 'A NF-e pode ser cancelada em até 24 horas; o cupom, em até 30 minutos.', corpo: '<label class="campo"><span>Motivo (mínimo 15 caracteres)</span><textarea id="vcMot" rows="3" maxlength="255"></textarea></label>', botoes: [{ texto: 'Voltar', valor: null }, { texto: 'Cancelar nota', classe: 'primario', acao: () => api(`/escritorio/empresas/${e.id}/vendas/${b.dataset.vc}/cancelar`, { body: { justificativa: $('#vcMot').value } }) }] });
    if (r) { aviso('Nota cancelada.'); recarrega(); }
  }));
}

// ----- NF-e de remessa para conserto (devolver mercadoria ao fornecedor para reparo) -----
async function remessaConserto(e, recarrega) {
  const linhaItemRem = (x = {}) => `<tr class="rItem">
      <td><input class="rCod" value="${esc(x.codigo || '')}" placeholder="Z7020.31117"></td>
      <td><input class="rDesc" value="${esc(x.descricao || '')}" placeholder="igual à NF de compra"></td>
      <td><input class="rNcm" inputmode="numeric" value="${esc(x.ncm || '')}" placeholder="64029990"></td>
      <td><input class="rUn" value="${esc(x.unidade || 'PAR')}" style="width:56px"></td>
      <td><input class="rQtd" inputmode="decimal" value="${esc(x.quantidade || '1')}" style="width:64px"></td>
      <td><input class="rVal" inputmode="decimal" value="${esc(x.valor || '')}" placeholder="85,62" style="width:90px"></td>
      <td><button type="button" class="lnk perigo rX" title="Tirar">×</button></td></tr>`;
  const corpo = `
    <p class="suave" style="margin-top:0;font-size:.85rem">Copie da NF de compra: quem vendeu, a chave e os itens que voltam, com o <b>mesmo valor unitário</b>. CFOP 5915 (mesmo estado) ou 6915 (outro estado) sai sozinho.</p>
    <div class="form-2">
      <label class="campo"><span>Chave da NF de compra (44 números)</span><input id="rChave" inputmode="numeric" placeholder="4226 1178 6588 ..."></label>
      <label class="campo"><span>Informações complementares <small>(opcional)</small></span><input id="rInfo" placeholder="ex.: defeito no solado"></label>
      <label class="campo"><span>CNPJ de quem vendeu</span><input id="rDest" inputmode="numeric" placeholder="78.658.846/0002-91"><small id="rDestNome" class="suave"></small></label>
      <label class="campo"><span>Inscrição estadual de quem vendeu</span><input id="rDestIe" inputmode="numeric"></label>
    </div>
    <span class="rotulo">Itens que vão para conserto</span>
    <div style="overflow-x:auto"><table class="tabela tab-rem"><thead><tr><th>Código</th><th>Descrição</th><th>NCM</th><th>Un.</th><th>Qtd.</th><th>Valor unit.</th><th></th></tr></thead><tbody id="rItens">${linhaItemRem()}</tbody></table></div>
    <button type="button" class="lnk" id="rMais">${icone('mais')} Mais um item</button>
    <span class="rotulo" style="margin-top:12px;display:block">Transporte</span>
    <div class="form-2">
      <label class="campo"><span>CNPJ da transportadora <small>(opcional)</small></span><input id="rTransp" inputmode="numeric"><small id="rTranspNome" class="suave"></small></label>
      <label class="campo"><span>Frete por conta</span><select id="rFrete"><option value="1">Destinatário (quem vendeu)</option><option value="0">Remetente (nós)</option><option value="2">Terceiros</option><option value="9">Sem frete</option></select></label>
      <label class="campo"><span>IE da transportadora <small>(opcional)</small></span><input id="rTranspIe" inputmode="numeric"></label>
      <label class="campo"><span>Volumes: quantidade e espécie</span><span style="display:flex;gap:6px"><input id="rVolQ" inputmode="numeric" value="1" style="width:70px"><input id="rVolE" value="CAIXA"></span></label>
      <label class="campo"><span>Peso bruto (kg)</span><input id="rPB" inputmode="decimal" placeholder="2,500"></label>
      <label class="campo"><span>Peso líquido (kg)</span><input id="rPL" inputmode="decimal" placeholder="1,800"></label>
    </div>`;
  let transp = {};
  const ler = () => ({
    operacao: 'conserto', referenciada: $('#rChave').value, informacoes: $('#rInfo').value,
    destinatario: { documento: $('#rDest').value, ie: $('#rDestIe').value },
    itens: $$('.rItem').map((tr) => ({ codigo: $('.rCod', tr).value, descricao: $('.rDesc', tr).value, ncm: $('.rNcm', tr).value, unidade: $('.rUn', tr).value, quantidade: $('.rQtd', tr).value, valor: $('.rVal', tr).value })).filter((i) => i.descricao || i.valor),
    transporte: { modalidade: $('#rFrete').value, cnpj: $('#rTransp').value, ie: $('#rTranspIe').value, nome: transp.nome || '', municipio: transp.municipio || '', uf: transp.uf || '', volumes: { quantidade: $('#rVolQ').value, especie: $('#rVolE').value, pesoBruto: $('#rPB').value, pesoLiquido: $('#rPL').value } },
  });
  const promessa = dialogo({
    titulo: 'Remessa para conserto (NF-e)', sub: `${esc(e.nome)} devolve mercadoria ao fornecedor para reparo. Nota sem cobrança.`, corpo,
    botoes: [{ texto: 'Cancelar', valor: null }, {
      texto: 'Emitir remessa', classe: 'primario',
      acao: async () => {
        const dados = ler();
        if (!dados.itens.length) throw new Error('Inclua ao menos um item.');
        return api(`/escritorio/empresas/${e.id}/vendas`, { body: dados });
      },
    }],
  });
  // Liga os campos depois que a janela abre
  setTimeout(() => {
    $('#rMais').addEventListener('click', () => { $('#rItens').insertAdjacentHTML('beforeend', linhaItemRem()); ligaX(); });
    const ligaX = () => $$('.rX').forEach((b) => { b.onclick = () => { if ($$('.rItem').length > 1) b.closest('tr').remove(); }; });
    ligaX();
    const busca = async (campo, alvo, guarda) => {
      const d = $(campo).value.replace(/\D/g, '');
      if (d.length !== 14) { $(alvo).textContent = ''; return; }
      try { const r = await api(`/escritorio/tomador/${d}`); $(alvo).textContent = `${r.nome} · ${r.municipio}/${r.uf}`; if (guarda) guarda(r); } catch (err) { $(alvo).textContent = err.message; }
    };
    $('#rDest').addEventListener('change', () => busca('#rDest', '#rDestNome'));
    $('#rTransp').addEventListener('change', () => busca('#rTransp', '#rTranspNome', (r) => { transp = r; }));
  }, 0);
  const r = await promessa;
  if (r && r.venda) {
    aviso(r.venda.status === 'emitida' ? `Remessa nº ${esc(r.venda.numero)} emitida.` : 'Remessa enviada à SEFAZ; ainda processando.');
    if (r.venda.danfe) window.open(r.venda.danfe, '_blank', 'noopener');
    recarrega();
  }
}

// ----- Cupom fiscal: lista das empresas, configuração na Focus (uma vez) e atalho para emitir -----
async function configuraFocus(emp, f = {}) {
  const r = await dialogo({
    titulo: `${f.configurada ? 'Ajustar' : 'Configurar'} cupom fiscal`,
    sub: `${esc(emp.nome)} · CNPJ ${doc(emp.cnpj)}. A empresa é cadastrada na Focus NFe, que assina e transmite os cupons.`,
    corpo: `<div class="form-2">
      <label class="campo"><span>Inscrição estadual</span><input id="fzIe" inputmode="numeric" value="${esc(f.ie || '')}" placeholder="somente números"></label>
      <span></span>
      <label class="campo"><span>CSC de teste (homologação)</span><input id="fzCscH" autocomplete="off" placeholder="${f.homologacao ? 'já informado (deixe vazio para manter)' : 'código CSC'}"></label>
      <label class="campo"><span>ID do CSC de teste</span><input id="fzIdH" inputmode="numeric" value="${esc(f.idTokenHomologacao || '')}" placeholder="ex.: 1"></label>
      <label class="campo"><span>CSC de produção</span><input id="fzCscP" autocomplete="off" placeholder="${f.producao ? 'já informado (deixe vazio para manter)' : 'código CSC'}"></label>
      <label class="campo"><span>ID do CSC de produção</span><input id="fzIdP" inputmode="numeric" value="${esc(f.idTokenProducao || '')}" placeholder="ex.: 1"></label>
      <label class="campo"><span>Série da NF-e <small>(se a loja já emite em outro sistema, use outra série, ex.: 2)</small></span><input id="fzSerie" inputmode="numeric" value="${esc(f.serieNfe || '')}" placeholder="1"></label>
      <label class="campo"><span>Próximo número da NF-e <small>(opcional)</small></span><input id="fzProx" inputmode="numeric" placeholder="automático"></label>
    </div>
    <label style="display:flex;gap:10px;align-items:flex-start;margin-top:6px;font-size:.88rem"><input type="checkbox" style="width:auto;flex:none;margin:3px 0 0" id="fzCert" ${emp.certificado && !f.configurada ? 'checked' : ''} ${emp.certificado ? '' : 'disabled'}><span>Enviar o certificado A1 desta empresa (já conectado no painel) para a Focus${emp.certificado ? '' : ' <b>· esta empresa ainda não tem certificado no painel</b>'}</span></label>
    <p class="suave" style="font-size:.8rem;margin:10px 0 0">O CSC (código de segurança do contribuinte) é gerado no site da SEFAZ do estado com o certificado da empresa; em SP, no Portal da NFC-e › Acesso restrito › CSC. Gere um de homologação para testar e um de produção para valer.</p>`,
    botoes: [{ texto: 'Cancelar', valor: null }, {
      texto: f.configurada ? 'Salvar' : 'Cadastrar na Focus', classe: 'primario',
      acao: () => api(`/escritorio/empresas/${emp.id}/focus`, { body: { ie: $('#fzIe').value, cscHomologacao: $('#fzCscH').value, idTokenHomologacao: $('#fzIdH').value, cscProducao: $('#fzCscP').value, idTokenProducao: $('#fzIdP').value, serieNfeProducao: $('#fzSerie').value, proximoNfeProducao: $('#fzProx').value, enviarCertificado: $('#fzCert').checked } }),
    }],
  });
  if (r) aviso(`${esc(emp.nome)} pronta para emitir cupom.`);
  return r;
}
async function telaCupom() {
  const el = $('#conteudo');
  el.innerHTML = '<p class="vazio">Carregando…</p>';
  const c = await api('/escritorio/cupom');
  const est = telaCupom.est || (telaCupom.est = { busca: '' });
  const prontas = c.empresas.filter((e) => e.focus.configurada).length;
  el.innerHTML = `
    <div class="cab"><div><h1>Cupom fiscal</h1><p>Escolha a empresa, configure uma vez e emita. Depois é só digitar o produto e o valor.</p></div></div>
    ${!c.focus ? '<div class="faixa atencao">Falta ligar a Focus NFe: crie a conta, gere o token master e coloque no Railway como FOCUS_NFE_TOKEN. Depois disso o botão "Configurar" de cada empresa passa a funcionar.</div>' : ''}
    <div class="card sem-pad">
      <div style="padding:16px 22px;display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap">
        <span class="suave"><b>${prontas}</b> de ${c.empresas.length} empresas prontas para emitir</span>
        <input id="cBusca" placeholder="Buscar empresa ou CNPJ" value="${esc(est.busca)}" style="max-width:280px;margin:0">
      </div>
      <table class="tabela"><thead><tr><th>Empresa</th><th>Situação</th><th class="num">Cupons no mês</th><th></th></tr></thead><tbody id="cLinhas"></tbody></table>
    </div>`;
  const linhas = () => {
    const q = est.busca.toLowerCase().replace(/[./-]/g, '');
    const lista = c.empresas.filter((e) => !q || e.nome.toLowerCase().includes(q) || String(e.cnpj).includes(q));
    $('#cLinhas').innerHTML = lista.map((e) => {
      const f = e.focus;
      const sit = !e.simples ? '<span class="chip neutro">Fora do Simples</span>'
        : !f.configurada ? '<span class="chip atencao">Falta configurar</span>'
        : `<span class="chip ok">Pronta · ${e.ambiente === 'producao' ? 'produção' : 'teste'}</span>${f.certificadoValidoAte ? `<br><small class="suave">certificado até ${dataIso(f.certificadoValidoAte.slice(0, 10))}</small>` : ''}`;
      const acoes = !e.simples ? ''
        : !f.configurada ? `<button class="btn pequeno primario" data-conf="${e.id}" ${c.focus ? '' : 'disabled'}>Configurar</button>`
        : `<a class="btn pequeno primario" href="#/empresa/${e.id}/vendas">Emitir cupom ${icone('seta')}</a> <button class="lnk" data-conf="${e.id}">Ajustar</button>`;
      return `<tr><td><b>${esc(e.nome)}</b><br><small class="suave">${doc(e.cnpj)}${e.uf ? ` · ${esc(e.uf)}` : ''}${e.certificado ? '' : ' · sem certificado A1'}</small></td><td>${sit}</td><td class="num">${e.mes.quantidade ? `${e.mes.quantidade} · ${brl(e.mes.total)}` : '<span class="suave">—</span>'}</td><td class="acoes">${acoes}</td></tr>`;
    }).join('') || '<tr><td colspan="4" class="vazio">Nenhuma empresa encontrada.</td></tr>';
    $$('[data-conf]', el).forEach((b) => b.addEventListener('click', async () => {
      const emp = c.empresas.find((x) => x.id === b.dataset.conf);
      if (await configuraFocus(emp, emp.focus)) location.hash = `#/empresa/${emp.id}/vendas`;
    }));
  };
  $('#cBusca').addEventListener('input', (ev) => { est.busca = ev.target.value; linhas(); });
  linhas();
}

// ----- Obrigações: situação fiscal, parcelamento e calendário -----
const ST_OBR = { ok: ['ok', 'Feito'], guia: ['info', 'Guia gerada'], pendente: ['neutro', 'A fazer'], atrasada: ['erro', 'Atrasada'], conferir: ['atencao', 'A conferir'] };
const linhaObrigacao = (x, comEmpresa) => `<tr data-e="${x.empresaId}" data-c="${esc(x.chave)}" data-r="${esc(x.ref)}">
  <td>${dataIso(x.data)}</td>
  ${comEmpresa ? `<td><a href="#/empresa/${x.empresaId}/obrigacoes"><b class="trunca">${esc(x.empresa)}</b></a></td>` : ''}
  <td><b>${esc(x.titulo)}</b><br><small>${esc(x.detalhe || '')}</small></td>
  <td class="num">${x.valor ? brl(x.valor) : '<span class="suave">—</span>'}</td>
  <td><span class="chip ${ST_OBR[x.status][0]}">${ST_OBR[x.status][1]}</span>${x.manual ? '<br><small class="suave">marcado à mão</small>' : ''}</td>
  <td class="acoes">${x.link ? `<a class="lnk" href="${esc(x.link)}" target="_blank" rel="noopener">${icone('pdf')} PDF</a> ` : ''}${x.status !== 'ok' ? '<button class="lnk" data-feito="1">Marcar feito</button>' : x.manual ? '<button class="lnk" data-feito="0">Desfazer</button>' : ''}</td>
</tr>`;
function ligaMarcar(el, recarrega) {
  $$('[data-feito]', el).forEach((b) => b.addEventListener('click', async () => {
    const tr = b.closest('tr');
    try { await api(`/escritorio/empresas/${tr.dataset.e}/obrigacoes`, { body: { chave: tr.dataset.c, ref: tr.dataset.r, feito: b.dataset.feito === '1' } }); recarrega(); } catch (err) { aviso(esc(err.message), 'erro'); }
  }));
}
async function abaObrigacoes(d) {
  const e = d.empresa;
  const el = $('#abaCorpo');
  el.innerHTML = '<p class="vazio">Carregando obrigações…</p>';
  const o = await api(`/escritorio/empresas/${e.id}/obrigacoes`);
  const sf = o.situacaoFiscal;
  const p = o.parcelamento;
  el.innerHTML = `
    <div class="grade-2">
      <div class="card">
        <h2>Situação fiscal (Receita)</h2>
        ${!sf ? '<p class="suave">Ainda não consultada. O site consulta sozinho uma vez por mês.</p>'
          : sf.erro ? `<p class="msg atencao" style="margin:0">${esc(sf.erro)}</p>`
          : sf.regular ? '<p class="msg ok" style="margin:0">Sem pendências na Receita e na PGFN.</p>'
          : `<p class="msg erro" style="margin:0 0 8px">Pendências encontradas:</p><ul class="lista-pend">${sf.pendencias.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`}
        ${sf ? `<div class="linha-info"><span class="suave">Consultado em</span><span>${data(sf.em)}</span></div>` : ''}
        <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">${sf && sf.pdf ? `<a class="btn" href="${esc(sf.pdf)}" target="_blank" rel="noopener">${icone('pdf')} Relatório (PDF)</a>` : ''}<button class="btn" id="btnSit">${icone('raio')} Consultar agora</button></div>
      </div>
      <div class="card">
        <h2>Parcelamento ${p && p.modalidade === 'PARCMEI' ? 'do MEI' : 'do Simples'}</h2>
        ${!p ? '<p class="suave">Ainda não consultado.</p>'
          : !p.pedidos.length ? '<p class="msg ok" style="margin:0">Nenhum parcelamento na Receita.</p>'
          : `${p.pedidos.map((x) => `<div class="linha-info"><span>Pedido nº ${esc(x.numero)} · ${dataIso(x.pedidoEm)}</span><span class="chip ${/deferido|ativo|parcelamento|consolidado/i.test(x.situacao) ? 'info' : 'neutro'}">${esc(x.situacao)}</span></div>`).join('')}
             ${p.parcelas.length ? `<table class="tabela" style="margin-top:8px"><tbody>${p.parcelas.map((x) => { const g = (p.guias || {})[x.parcela]; return `<tr><td>Parcela ${comp(x.parcela)}</td><td class="num">${brl(x.valor)}</td><td class="acoes">${g ? `<a class="lnk" href="${esc(g.pdf)}" target="_blank" rel="noopener">${icone('pdf')} Guia</a>` : `<button class="lnk" data-parcela="${x.parcela}">Gerar guia</button>`}</td></tr>`; }).join('')}</tbody></table>` : ''}`}
        <p class="suave" style="font-size:.82rem">Com parcelamento ativo, a guia do mês sai sozinha no dia 1º e vai para o cliente pelo WhatsApp.</p>
        <button class="btn" id="btnParc">${icone('raio')} Consultar agora</button>
      </div>
    </div>
    <div class="card" style="margin-top:18px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap"><h2 style="margin:0">Certidões negativas</h2><button class="btn pequeno" id="btnCopiaCnpj">Copiar CNPJ ${doc(e.cnpj)}</button></div>
      <p class="suave" style="font-size:.85rem">${!sf || sf.erro ? 'Os sites oficiais pedem captcha: clique, cole o CNPJ e emita.' : sf.regular ? 'Pela situação fiscal da Receita, a certidão federal deve sair <b>negativa</b>. Os sites pedem captcha: clique, cole o CNPJ e emita.' : `<b style="color:var(--erro)">A certidão federal deve sair positiva</b> enquanto houver pendências (${sf.pendencias.length}). Veja o quadro "Situação fiscal" acima.`}</p>
      ${(() => {
        const c = o.certidoes || { ultimas: {} };
        const NOMES = { federal: 'Federal', estadual: 'Estadual', municipal: 'Municipal', fgts: 'FGTS', trabalhista: 'Trabalhista' };
        const ST = { pendente: ['neutro', 'Na fila'], aguardando: ['atencao', 'Esperando captcha/login'], emitida: ['ok', 'Negativa'], positiva: ['erro', 'Positiva'], indisponivel: ['neutro', 'Não disponível'] };
        const venc = (d) => d && d < new Date().toISOString().slice(0, 10);
        const linhas = Object.keys(NOMES).map((k) => {
          const u = c.ultimas[k]; const p = c.pedido && c.pedido.itens[k];
          return `<tr><td><b>${NOMES[k]}</b>${u && u.tipoCertidao ? `<br><small class="suave">${esc(u.tipoCertidao)}</small>` : ''}</td>
            <td>${u ? `<span class="chip ${venc(u.validade) ? 'erro' : ST[u.status][0]}">${venc(u.validade) ? 'Vencida' : ST[u.status][1]}</span>` : '<span class="suave">—</span>'}${p && p.status !== 'emitida' && p.status !== 'positiva' ? `<br><small>${ST[p.status] ? ST[p.status][1] : ''}${p.obs ? ` · ${esc(p.obs)}` : ''}</small>` : ''}</td>
            <td>${u && u.validade ? `até ${dataIso(u.validade)}` : '<span class="suave">—</span>'}</td>
            <td class="acoes">${u && u.pdf ? `<a class="lnk" href="${esc(u.pdf)}" target="_blank" rel="noopener">${icone('pdf')} PDF</a>` : ''}</td></tr>`;
        }).join('');
        return `${c.pedido ? `<p class="msg info" style="margin:0 0 10px">Pedido de ${esc(c.pedido.pedidoPor)} em ${data(c.pedido.criadoEm)}: na fila do computador do escritório. Federal e FGTS saem sozinhas; as com captcha ficam prontas para o responsável.</p>` : ''}
          <table class="tabela"><thead><tr><th>Certidão</th><th>Situação</th><th>Validade</th><th></th></tr></thead><tbody>${linhas}</tbody></table>
          <div style="display:flex;gap:8px;margin:12px 0;flex-wrap:wrap">${c.pedido ? '' : `<button class="btn primario" id="btnPedeCert">${icone('raio')} Pedir certidões</button>`}</div>
          <details><summary class="suave" style="cursor:pointer;font-size:.85rem">Tirar manualmente (links oficiais)</summary><div class="certidoes" style="margin-top:8px">${certidoesDe(e).map((x) => `<a class="btn" href="${esc(x.url)}" target="_blank" rel="noopener">${icone('link')} ${esc(x.nome)}</a>`).join('')}</div></details>`;
      })()}
    </div>
    <div class="card sem-pad" style="margin-top:18px">
      <div style="padding:18px 22px 6px"><h2 style="margin:0">Calendário</h2><small class="suave">DAS, DEFIS e parcelas o site confere sozinho; as demais você marca como feitas.</small></div>
      <table class="tabela"><thead><tr><th>Vence</th><th>Obrigação</th><th class="num">Valor</th><th>Situação</th><th></th></tr></thead>
      <tbody>${o.itens.map((x) => linhaObrigacao(x, false)).join('') || '<tr><td colspan="5" class="vazio">Nada no período.</td></tr>'}</tbody></table>
    </div>`;
  const recarrega = () => abaObrigacoes(d);
  ligaMarcar(el, recarrega);
  if ($('#btnPedeCert')) $('#btnPedeCert').addEventListener('click', async (ev) => { ev.target.disabled = true; try { await api(`/escritorio/empresas/${e.id}/certidoes/pedido`, { method: 'POST' }); aviso('Pedido de certidões na fila.'); } catch (err) { aviso(esc(err.message), 'erro'); } recarrega(); });
  $('#btnCopiaCnpj').addEventListener('click', async () => { try { await navigator.clipboard.writeText(e.cnpj); aviso('CNPJ copiado.'); } catch { aviso('Não deu para copiar.', 'erro'); } });
  $('#btnSit').addEventListener('click', async (ev) => { ev.target.disabled = true; ev.target.textContent = 'Consultando a Receita…'; try { await api(`/escritorio/empresas/${e.id}/situacao`, { method: 'POST' }); aviso('Situação fiscal atualizada.'); } catch (err) { aviso(esc(err.message), 'erro'); } recarrega(); });
  $('#btnParc').addEventListener('click', async (ev) => { ev.target.disabled = true; try { await api(`/escritorio/empresas/${e.id}/parcelamentos?atualizar=1`); aviso('Parcelamento consultado.'); } catch (err) { aviso(esc(err.message), 'erro'); } recarrega(); });
  $$('[data-parcela]', el).forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try { const r = await api(`/escritorio/empresas/${e.id}/parcelamentos/${b.dataset.parcela}/das`, { method: 'POST' }); aviso(r.whatsapp && r.whatsapp.ok ? 'Guia gerada e enviada ao cliente pelo WhatsApp.' : 'Guia gerada.'); } catch (err) { aviso(esc(err.message), 'erro'); }
    recarrega();
  }));
}

// Visão geral das obrigações: escolha a empresa, o tipo de guia e a situação (abas)
const ABAS_OBR = [
  ['atrasada', 'Em atraso', (s) => s === 'atrasada'],
  ['apagar', 'A pagar', (s) => s === 'pendente' || s === 'guia'],
  ['ok', 'Pagas / feitas', (s) => s === 'ok'],
  ['conferir', 'A conferir', (s) => s === 'conferir'],
  ['todas', 'Todas', () => true],
];
async function telaObrigacoes() {
  const el = $('#conteudo');
  el.innerHTML = '<p class="vazio">Carregando obrigações…</p>';
  const o = await api('/escritorio/obrigacoes');
  const est = telaObrigacoes.est || (telaObrigacoes.est = { empresa: '', tipo: '', aba: 'atrasada' });
  if (est.empresa && !o.empresas.some((x) => x.id === est.empresa)) est.empresa = '';
  const tiposPresentes = Object.keys(o.tipos).filter((t) => o.itens.some((x) => x.tipo === t));
  el.innerHTML = `
    <div class="cab"><div><h1>Impostos e prazos</h1><p>O que vence de ${comp(o.de)} a ${comp(o.ate)}. Escolha a empresa, o tipo de guia e a situação.</p></div></div>
    <div class="filtros-obr">
      <label class="campo"><span>Empresa</span><select id="oEmp"><option value="">Todas as empresas (${o.empresas.length})</option>${o.empresas.map((x) => `<option value="${x.id}" ${est.empresa === x.id ? 'selected' : ''}>${esc(x.nome)}</option>`).join('')}</select></label>
      <div><span class="rotulo">Tipo de guia</span><div class="filtros" id="oTipos"><button class="filtro" data-t="">Todas</button>${tiposPresentes.map((t) => `<button class="filtro" data-t="${t}">${esc(o.tipos[t])}</button>`).join('')}</div></div>
    </div>
    <div class="kpis" id="oKpis"></div>
    <nav class="abas" id="oAbas"></nav>
    <div id="oEmpTopo"></div>
    <div class="card sem-pad"><table class="tabela"><thead><tr><th>Vence</th><th id="oColEmp">Empresa</th><th>Obrigação</th><th class="num">Valor</th><th>Situação</th><th></th></tr></thead><tbody id="linhasObr"></tbody></table></div>`;
  const desenha = () => {
    const base = o.itens.filter((x) => (!est.empresa || x.empresaId === est.empresa) && (!est.tipo || x.tipo === est.tipo));
    const conta = (f) => base.filter((x) => f(x.status)).length;
    const soma = (f) => base.filter((x) => f(x.status) && x.valor).reduce((t, x) => t + x.valor, 0);
    $('#oKpis').innerHTML = `
      <div class="kpi"><span>Em atraso</span><b style="color:var(--erro)">${conta((s) => s === 'atrasada')}</b><small>${soma((s) => s === 'atrasada') ? brl(soma((s) => s === 'atrasada')) : 'precisam de atenção'}</small></div>
      <div class="kpi"><span>A pagar</span><b>${conta((s) => s === 'pendente' || s === 'guia')}</b><small>${soma((s) => s === 'pendente' || s === 'guia') ? brl(soma((s) => s === 'pendente' || s === 'guia')) : 'no período'}</small></div>
      <div class="kpi"><span>Pagas / feitas</span><b style="color:var(--ok)">${conta((s) => s === 'ok')}</b><small>no período</small></div>
      <div class="kpi"><span>A conferir</span><b>${conta((s) => s === 'conferir')}</b><small>sem informação da Receita</small></div>`;
    $('#oAbas').innerHTML = ABAS_OBR.map(([id, nome, f]) => `<a href="#" data-aba="${id}" class="${est.aba === id ? 'ativo' : ''}">${nome} <span class="cont-aba ${id === 'atrasada' && conta(f) ? 'alerta' : ''}">${conta(f)}</span></a>`).join('');
    const emp = est.empresa && o.empresas.find((x) => x.id === est.empresa);
    $('#oEmpTopo').innerHTML = emp ? `<div class="faixa info" style="margin-bottom:12px">${icone('predio')}<span><b>${esc(emp.nome)}</b></span><a class="btn pequeno" href="#/empresa/${emp.id}/obrigacoes">Abrir a empresa</a></div>` : '';
    $('#oColEmp').hidden = !!est.empresa;
    const filtroAba = ABAS_OBR.find((a) => a[0] === est.aba)[2];
    const lista = base.filter((x) => filtroAba(x.status));
    $('#linhasObr').innerHTML = lista.map((x) => linhaObrigacao(x, !est.empresa)).join('') || `<tr><td colspan="6" class="vazio">${est.aba === 'atrasada' ? 'Nada em atraso aqui.' : 'Nada aqui.'}</td></tr>`;
    $$('#oTipos [data-t]').forEach((b) => b.classList.toggle('ativo', b.dataset.t === est.tipo));
    $$('#oAbas [data-aba]').forEach((a) => a.addEventListener('click', (ev) => { ev.preventDefault(); est.aba = a.dataset.aba; desenha(); }));
    ligaMarcar($('#linhasObr'), telaObrigacoes);
  };
  $('#oEmp').addEventListener('change', (ev) => { est.empresa = ev.target.value; desenha(); });
  $$('#oTipos [data-t]').forEach((b) => b.addEventListener('click', () => { est.tipo = b.dataset.t; desenha(); }));
  desenha();
}

// WhatsApp: situação da conexão, modelos a cadastrar na Meta, histórico e teste
async function telaWhatsapp() {
  const el = $('#conteudo');
  el.innerHTML = '<p class="vazio">Carregando…</p>';
  const w = await api('/escritorio/whatsapp');
  const tipos = { guia: 'Guia (DAS e parcelas)', nota: 'Nota emitida', lembrete: 'Lembrete de vencimento' };
  el.innerHTML = `
    <div class="cab"><div><h1>WhatsApp</h1><p>Avisos automáticos para os clientes: guia do DAS, parcela, nota emitida e lembrete de vencimento.</p></div></div>
    <div class="grade-2">
      <div class="card">
        <h2>Conexão</h2>
        <div class="linha-info"><span class="suave">WhatsApp Business (Meta)</span>${w.ativo ? '<span class="chip ok">Conectado</span>' : '<span class="chip erro">Falta conectar</span>'}</div>
        ${w.modelos.map((m) => `<div class="linha-info"><span class="suave">${tipos[m.tipo]}</span>${m.configurado ? '<span class="chip ok">Pronto</span>' : '<span class="chip atencao">Falta o modelo</span>'}</div>`).join('')}
        ${!w.ativo ? `<p class="msg atencao">Para ligar: 1) crie o app do WhatsApp Business em developers.facebook.com com o número do escritório; 2) cadastre os 3 modelos ao lado em "Modelos de mensagem" (categoria Utilidade); 3) no Railway, crie as variáveis WHATSAPP_TOKEN, WHATSAPP_PHONE_ID e os nomes dos modelos (${w.modelos.map((m) => m.variavel).join(', ')}).</p>` : ''}
        <label class="campo" style="margin-top:12px"><span>Enviar um teste para</span><input id="wTeste" inputmode="numeric" placeholder="(11) 99999-9999"></label>
        <button class="btn" id="wEnviar" ${w.ativo ? '' : 'disabled'}>Enviar teste</button>
      </div>
      <div class="card">
        <h2>Modelos para cadastrar na Meta</h2>
        ${w.modelos.map((m) => `<div class="modelo-wa"><b>${esc(m.nome)}</b> <small class="suave">· ${tipos[m.tipo]} · cabeçalho: ${esc(m.cabecalho)} · variável ${esc(m.variavel)}</small><p>${esc(m.texto)}</p></div>`).join('')}
      </div>
    </div>
    <div class="card sem-pad" style="margin-top:18px">
      <div style="padding:18px 22px 6px"><h2 style="margin:0">Últimos envios</h2></div>
      <table class="tabela"><thead><tr><th>Quando</th><th>Empresa</th><th>Aviso</th><th>Para</th><th>Situação</th></tr></thead><tbody>
      ${w.envios.map((x) => `<tr><td>${new Date(x.em).toLocaleString('pt-BR')}</td><td class="trunca">${esc(x.empresa || '—')}</td><td>${esc(x.descricao || x.tipo)}</td><td>${esc(x.para)}</td><td>${x.ok ? '<span class="chip ok">Enviado</span>' : `<span class="chip erro">Não enviado</span><br><small>${esc(x.erro)}</small>`}</td></tr>`).join('') || '<tr><td colspan="5" class="vazio">Nenhum envio ainda.</td></tr>'}
      </tbody></table>
    </div>`;
  $('#wEnviar').addEventListener('click', async () => {
    try { const r = await api('/escritorio/whatsapp/teste', { body: { numero: $('#wTeste').value } }); aviso(r.ok ? 'Mensagem de teste enviada.' : esc(r.erro), r.ok ? 'ok' : 'erro'); } catch (err) { aviso(esc(err.message), 'erro'); }
    telaWhatsapp();
  });
}

// ----- Notas fiscais -----
const STATUS_NOTA = { emitida: ['ok', 'Emitida'], processando: ['info', 'Processando'], fila: ['atencao', 'Com a equipe'], erro: ['erro', 'Recusada'], cancelada: ['neutro', 'Cancelada'] };
function abaNotas(d) {
  const e = d.empresa;
  const faixa = e.emissao === 'producao'
    ? `<div class="faixa ok">${icone('raio')}<span><b>Emissão automática ligada.</b> A nota sai na hora pela Receita (NFS-e Nacional) com o certificado da empresa.</span></div>`
    : e.emissao === 'homologacao'
      ? `<div class="faixa info">${icone('raio')}<span><b>Emissão em teste.</b> As notas vão para a homologação da Receita, sem valor fiscal.</span><a class="btn pequeno" href="#/empresa/${e.id}/config">Configurar</a></div>`
      : `<div class="faixa atencao">${icone('raio')}<span><b>Emissão manual.</b> O pedido fica em "Pedidos de nota" para a equipe emitir no Emissor Nacional.</span><a class="btn pequeno" href="#/empresa/${e.id}/config">Ligar emissão automática</a></div>`;
  $('#abaCorpo').innerHTML = `
    ${faixa}
    <div class="grade-nota">
      <div class="card">
        <h2>Emitir nota fiscal</h2>
        <label class="campo"><span>Cliente</span><select id="nCliente"><option value="">Novo cliente (digitar CNPJ ou CPF)</option>${d.clientes.map((c, i) => `<option value="${i}">${esc(c.nome)} · ${doc(c.documento)}${c.salvo ? '' : ' (das notas)'}</option>`).join('')}</select></label>
        <form id="formNota" novalidate>
          <div class="passo"><span class="n">1</span><div>
            <label class="campo"><span>Para quem? (CNPJ ou CPF do tomador)</span><input id="nDoc" inputmode="numeric" placeholder="00.000.000/0000-00" autocomplete="off"></label>
            <div id="nTomador" class="tomador" hidden></div>
            <div id="nCpf" hidden><label class="campo"><span>Nome do tomador</span><input id="nNome" maxlength="160"></label>
              <div class="form-obra">
                <label class="campo"><span>CEP do cliente <small>(opcional)</small></span><input id="tCep" inputmode="numeric" placeholder="00000-000" autocomplete="off"></label>
                <label class="campo"><span>Número</span><input id="tNum" maxlength="60" placeholder="123"></label>
              </div>
              <div id="tEnd" class="tomador" hidden></div>
              <label class="campo"><span>Complemento <small>(opcional)</small></span><input id="tCpl" maxlength="156"></label>
            </div>
            <label class="campo"><span>E-mail do tomador <small>(opcional, vai na nota)</small></span><input id="nEmail" type="email" maxlength="160" placeholder="financeiro@cliente.com.br"></label>
            <label class="check-salvar" id="nSalvarBox" hidden><input type="checkbox" id="nSalvar" checked> Salvar no cadastro de clientes desta empresa</label>
          </div></div>
          <div class="passo"><span class="n">2</span><div>
            <label class="campo"><span>Quanto?</span><div class="valor-campo"><i>R$</i><input id="nValor" inputmode="numeric" placeholder="0,00" autocomplete="off"></div></label>
          </div></div>
          <div class="passo"><span class="n">3</span><div>
            <label class="campo"><span>O que foi feito?</span><textarea id="nDesc" rows="4" maxlength="2000" placeholder="Ex.: Manutenção corretiva do motor elétrico da linha 2, em 15/11/2026"></textarea></label>
          </div></div>
          ${e.exigeObra ? `<div class="passo"><span class="n">4</span><div>
            <span class="rotulo">Onde foi a obra? <small class="suave">(exigido pela Receita para este serviço)</small></span>
            <div class="form-obra">
              <label class="campo"><span>CEP</span><input id="oCep" inputmode="numeric" placeholder="00000-000" autocomplete="off"></label>
              <label class="campo"><span>Número</span><input id="oNum" maxlength="60" placeholder="123 ou S/N"></label>
            </div>
            <div id="oEnd" class="tomador" hidden></div>
            <div id="oManual" hidden><label class="campo"><span>Rua</span><input id="oRua" maxlength="255"></label><label class="campo"><span>Bairro</span><input id="oBairro" maxlength="60"></label></div>
            <div class="form-obra">
              <label class="campo"><span>Complemento <small>(opcional)</small></span><input id="oCpl" maxlength="156"></label>
              <label class="campo"><span>CNO da obra <small>(opcional)</small></span><input id="oCno" inputmode="numeric" maxlength="18"></label>
            </div>          </div></div>` : ''}
          <button class="btn primario largo">Conferir e emitir ${icone('seta')}</button>
          <p id="nMsg" class="msg erro" hidden></p>
        </form>
      </div>
      <div class="card sem-pad">
        <div style="padding:20px 22px 6px;display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0">Notas da empresa</h2><small>${d.notas.length} no total</small></div>
        <table class="tabela"><thead><tr><th>Data</th><th>Tomador</th><th class="num">Valor</th><th>Situação</th><th></th></tr></thead><tbody>
        ${d.notas.length ? d.notas.map((n) => { const [cls, txt] = STATUS_NOTA[n.status] || ['neutro', n.status]; return `<tr>
          <td>${data(n.enviadaEm)}${n.numero ? `<br><small>Nº ${esc(n.numero)}</small>` : ''}</td>
          <td><b class="trunca" title="${esc(n.tomador.nome || '')}">${esc(n.tomador.nome || '—')}</b><small class="trunca" title="${esc(n.descricao)}">${esc(n.descricao)}</small></td>
          <td class="num"><b>${brl(n.valor)}</b></td>
          <td><span class="chip ${cls}">${txt}</span>${n.erro ? `<br><small style="color:var(--erro)">${esc(n.erro.slice(0, 90))}</small>` : ''}</td>
          <td class="acoes"><div class="acoes-col">${n.pdf ? `<a class="lnk" href="${esc(n.pdf)}" target="_blank" rel="noopener">${icone('pdf')} PDF</a>` : ''}<button class="lnk" data-repetir="${n.id}">Repetir</button>${n.status === 'emitida' && !n.cancelamentoPedido ? `<button class="lnk perigo" data-cancelar="${n.id}">Cancelar</button>` : ''}</div></td>
        </tr>`; }).join('') : '<tr><td colspan="5" class="vazio">Nenhuma nota ainda. Emita a primeira ao lado.</td></tr>'}
        </tbody></table>
      </div>
    </div>`;
  ligaFormNota(d);
}

const mascaraDoc = (v) => { const c = String(v || '').replace(/\D/g, '').slice(0, 14); return c.length <= 11 ? c.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2') : c.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2'); };
const mascaraValor = (v) => { const c = String(v || '').replace(/\D/g, '').replace(/^0+/, ''); return c ? (Number(c) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : ''; };
const numValor = (v) => Number(String(v || '').replace(/\./g, '').replace(',', '.')) || 0;

function ligaFormNota(d) {
  const e = d.empresa;
  let timer;
  const atualiza = () => {
    const c = $('#nDoc').value.replace(/\D/g, '');
    const info = $('#nTomador');
    $('#nCpf').hidden = c.length !== 11;
    $('#nSalvarBox').hidden = !(c.length === 11 || c.length === 14) || d.clientes.some((x) => x.salvo && x.documento === c);
    clearTimeout(timer);
    if (c.length !== 14) { info.hidden = true; return; }
    info.hidden = false; info.className = 'tomador carregando'; info.textContent = 'Buscando na Receita…';
    timer = setTimeout(async () => {
      try {
        const t = await api('/escritorio/tomador/' + c);
        info.className = 'tomador ok';
        info.innerHTML = `${icone('check')}<span><b>${esc(t.nome)}</b><br><small>${esc([t.municipio, t.uf].filter(Boolean).join('/'))}${t.situacao && t.situacao !== 'ATIVA' ? ` · <b style="color:var(--erro)">situação ${esc(t.situacao)}</b>` : ''}</small></span>`;
      } catch (err) { info.className = 'tomador erro'; info.textContent = err.message; }
    }, 300);
  };
  const preenche = (t) => {
    $('#nDoc').value = mascaraDoc(t.documento); $('#nNome').value = t.nome || ''; $('#nDesc').value = t.descricao || ''; $('#nEmail').value = t.email || '';
    const en = t.endereco || {};
    $('#tCep').value = String(en.cep || '').replace(/^(\d{5})(\d)/, '$1-$2'); $('#tNum').value = en.numero || ''; $('#tCpl').value = en.complemento || ''; $('#tEnd').hidden = true;
    $('#nValor').value = t.valor ? mascaraValor(Math.round(t.valor * 100)) : ''; atualiza(); (t.valor ? $('#nDesc') : $('#nValor')).focus();
  };
  $('#nDoc').addEventListener('input', (ev) => { ev.target.value = mascaraDoc(ev.target.value); atualiza(); });
  $('#nValor').addEventListener('input', (ev) => { ev.target.value = mascaraValor(ev.target.value); });
  $('#nCliente').addEventListener('change', (ev) => {
    const cl = d.clientes[+ev.target.value];
    if (!cl) { preenche({ documento: '', nome: '', descricao: '', email: '' }); $('#nDoc').focus(); return; }
    preenche({ documento: cl.documento, nome: cl.nome, email: cl.email, descricao: cl.descricaoPadrao, valor: cl.valorPadrao });
  });
  // Vindo da aba Clientes (botão Emitir nota)
  try {
    const pre = JSON.parse(sessionStorage.getItem('preNota') || 'null');
    sessionStorage.removeItem('preNota');
    if (pre && pre.empresa === e.id) {
      const i = d.clientes.findIndex((x) => x.documento === pre.documento);
      if (i >= 0) { $('#nCliente').value = String(i); $('#nCliente').dispatchEvent(new Event('change')); }
      // Valor e descrição ditos no pedido valem mais que os padrões do cliente
      if (pre.valor) $('#nValor').value = mascaraValor(Math.round(pre.valor * 100));
      if (pre.descricao) $('#nDesc').value = pre.descricao;
      if (i < 0) $('#nDoc').focus();
    }
  } catch { /* ok */ }
  // ----- Endereço da obra (só para empresa com código de obra) -----
  let obraAchada = null;
  const preencheObra = (o) => {
    if (!e.exigeObra || !o) return;
    $('#oCep').value = String(o.cep || '').replace(/^(\d{5})(\d)/, '$1-$2'); $('#oNum').value = o.numero || ''; $('#oCpl').value = o.complemento || ''; $('#oCno').value = o.cno || '';
    $('#oRua').value = o.logradouro || ''; $('#oBairro').value = o.bairro || '';
    obraAchada = o.codigoMunicipio ? { cep: o.cep, logradouro: o.logradouro, bairro: o.bairro, municipio: o.municipio, uf: o.uf, codigoMunicipio: o.codigoMunicipio } : null;
    mostraEnd();
  };
  const mostraEnd = () => {
    const box = $('#oEnd');
    if (!obraAchada) { box.hidden = true; return; }
    box.hidden = false; box.className = 'tomador ok';
    box.innerHTML = `${icone('check')}<span><b>${esc(obraAchada.logradouro || 'Rua não informada pelo CEP')}</b><br><small>${esc([obraAchada.bairro, `${obraAchada.municipio}/${obraAchada.uf}`].filter(Boolean).join(' · '))}</small></span>`;
    $('#oManual').hidden = !!(obraAchada.logradouro && obraAchada.bairro);
  };
  // Endereço do cliente com CPF (opcional): rua e bairro vêm pelo CEP
  let tTimer;
  $('#tCep').addEventListener('input', (ev) => {
    const c = ev.target.value.replace(/\D/g, '').slice(0, 8);
    ev.target.value = c.replace(/^(\d{5})(\d)/, '$1-$2');
    const box = $('#tEnd');
    clearTimeout(tTimer);
    if (c.length !== 8) { box.hidden = true; return; }
    box.hidden = false; box.className = 'tomador carregando'; box.textContent = 'Buscando o endereço…';
    tTimer = setTimeout(async () => {
      try { const a = await api('/escritorio/cep/' + c); box.className = 'tomador ok'; box.innerHTML = `${icone('check')}<span><b>${esc(a.logradouro || 'Endereço do CEP')}</b><br><small>${esc([a.bairro, `${a.municipio}/${a.uf}`].filter(Boolean).join(' · '))}</small></span>`; $('#tNum').focus(); } catch (err) { box.className = 'tomador erro'; box.textContent = err.message; }
    }, 250);
  });
  if (e.exigeObra) {
    let tCep;
    $('#oCep').addEventListener('input', (ev) => {
      const c = ev.target.value.replace(/\D/g, '').slice(0, 8);
      ev.target.value = c.replace(/^(\d{5})(\d)/, '$1-$2');
      obraAchada = null; $('#oEnd').hidden = true; $('#oManual').hidden = true;
      clearTimeout(tCep);
      if (c.length !== 8) return;
      $('#oEnd').hidden = false; $('#oEnd').className = 'tomador carregando'; $('#oEnd').textContent = 'Buscando o endereço…';
      tCep = setTimeout(async () => {
        try { obraAchada = await api('/escritorio/cep/' + c); $('#oRua').value = obraAchada.logradouro; $('#oBairro').value = obraAchada.bairro; mostraEnd(); $('#oNum').focus(); } catch (err) { $('#oEnd').className = 'tomador erro'; $('#oEnd').textContent = err.message; }
      }, 250);
    });
  }
  $$('[data-repetir]').forEach((b) => b.addEventListener('click', () => { const n = d.notas.find((x) => x.id === b.dataset.repetir); preenche({ documento: n.tomador.cnpj || n.tomador.cpf, nome: n.tomador.nome, email: n.tomador.email, descricao: n.descricao, valor: n.valor, endereco: n.tomador.cpf ? n.tomador.endereco : null }); preencheObra(n.obra); window.scrollTo({ top: 0, behavior: 'smooth' }); }));
  $$('[data-cancelar]').forEach((b) => b.addEventListener('click', () => cancelaNota(e, d.notas.find((x) => x.id === b.dataset.cancelar))));
  $('#formNota').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const msg = (t) => { $('#nMsg').textContent = t; $('#nMsg').hidden = !t; };
    const c = $('#nDoc').value.replace(/\D/g, '');
    if (c.length !== 11 && c.length !== 14) return msg('Informe o CNPJ ou CPF do tomador.');
    if (!(numValor($('#nValor').value) > 0)) return msg('Informe o valor da nota.');
    if ($('#nDesc').value.trim().length < 5) return msg('Descreva o serviço prestado.');
    let obra;
    if (e.exigeObra) {
      if ($('#oCep').value.replace(/\D/g, '').length !== 8) return msg('Informe o CEP da obra.');
      if (!$('#oNum').value.trim()) return msg('Informe o número da obra (use S/N se não tiver).');
      obra = { ...(obraAchada || {}), cep: $('#oCep').value, numero: $('#oNum').value, complemento: $('#oCpl').value, cno: $('#oCno').value, logradouro: $('#oRua').value || (obraAchada && obraAchada.logradouro), bairro: $('#oBairro').value || (obraAchada && obraAchada.bairro) };
    }
    msg('');
    let rasc;
    const endereco = c.length === 11 && $('#tCep').value.replace(/\D/g, '').length === 8 ? { cep: $('#tCep').value, numero: $('#tNum').value, complemento: $('#tCpl').value } : undefined;
    try { rasc = (await api(`/escritorio/empresas/${e.id}/notas`, { body: { documento: c, valor: String(numValor($('#nValor').value)), descricao: $('#nDesc').value, nome: $('#nNome').value, email: $('#nEmail').value, obra, endereco, salvarCliente: !$('#nSalvarBox').hidden && $('#nSalvar').checked } })).nota; } catch (err) { return msg(err.message); }
    const destino = { producao: 'A nota será emitida <b>agora</b> na Receita, com valor fiscal.', homologacao: 'A nota irá para a <b>homologação</b> da Receita (teste, sem valor fiscal).' }[e.emissao] || 'O pedido irá para a <b>fila da equipe</b>, para emissão no Emissor Nacional.';
    const r = await dialogo({
      titulo: 'Conferir nota fiscal', sub: destino,
      corpo: `<dl class="confere"><dt>Prestador</dt><dd><b>${esc(e.nome)}</b><br><small>${doc(e.cnpj)}</small></dd>
        <dt>Tomador</dt><dd><b>${esc(rasc.tomador.nome || '—')}</b><br><small>${doc(rasc.tomador.cnpj || rasc.tomador.cpf)}${rasc.tomador.municipio ? ` · ${esc(rasc.tomador.municipio)}/${esc(rasc.tomador.uf)}` : ''}</small>${rasc.tomador.endereco ? `<br><small>${esc(rasc.tomador.endereco.logradouro)}, ${esc(rasc.tomador.endereco.numero)}${rasc.tomador.endereco.complemento ? ` · ${esc(rasc.tomador.endereco.complemento)}` : ''} · ${esc(rasc.tomador.endereco.bairro)} · CEP ${esc(rasc.tomador.endereco.cep.replace(/^(\d{5})/, '$1-'))}</small>` : '<br><small style="color:var(--atencao)">Sem endereço do tomador na nota</small>'}</dd>
        <dt>Serviço</dt><dd>${esc(rasc.descricao)}</dd>
        ${rasc.obra ? `<dt>Obra</dt><dd>${esc(rasc.obra.logradouro)}, ${esc(rasc.obra.numero)}${rasc.obra.complemento ? ` · ${esc(rasc.obra.complemento)}` : ''}<br><small>${esc(rasc.obra.bairro)} · ${esc(rasc.obra.municipio)}/${esc(rasc.obra.uf)}${rasc.obra.cno ? ` · CNO ${esc(rasc.obra.cno)}` : ''}</small>${rasc.obra.codigoMunicipio !== String(e.fiscal.codigoMunicipio) ? '<br><small style="color:var(--atencao)">ISS devido no município da obra</small>' : ''}</dd>` : ''}
        <dt>Valor</dt><dd class="valor">${brl(rasc.valor)}</dd></dl>`,
      botoes: [{ texto: 'Voltar e corrigir', valor: 'voltar' }, { texto: `${e.emissao === 'producao' ? 'Emitir nota' : 'Enviar'} ${icone('seta')}`, classe: 'ouro', acao: async () => (await api(`/escritorio/empresas/${e.id}/notas/${rasc.id}/emitir`, { method: 'POST' })).nota }],
    });
    if (!r || r === 'voltar') { await api(`/escritorio/empresas/${e.id}/notas/${rasc.id}`, { method: 'DELETE' }).catch(() => {}); return; }
    const txt = { emitida: `Nota ${r.numero ? 'nº ' + esc(r.numero) + ' ' : ''}emitida pela Receita.`, processando: 'Enviada. A Receita ainda está processando.', fila: 'Pedido enviado para a fila da equipe.', erro: `A Receita recusou: ${esc(r.erro || '')}` }[r.status] || 'Enviada.';
    if (r.status === 'emitida') await notaPronta(e, r);
    else if (r.status === 'erro') await dialogo({ titulo: 'A Receita recusou a nota', sub: 'Nada foi emitido e o pedido não ficou no sistema. Corrija e emita de novo.', corpo: `<p class="msg erro" style="margin:0">${esc(r.erro || 'Motivo não informado.')}</p>`, botoes: [{ texto: 'Entendi', classe: 'primario', valor: true }] });
    else aviso(txt, 'ok');
    telaEmpresa(e.id, 'notas'); contaPedidos();
  });
}

async function cancelaNota(e, n) {
  const r = await dialogo({
    titulo: `Cancelar nota${n.numero ? ' nº ' + esc(n.numero) : ''}`, sub: `${esc(n.tomador.nome)} · ${brl(n.valor)}`,
    corpo: '<label class="campo"><span>Motivo do cancelamento (mínimo 15 caracteres)</span><textarea id="dMotivo" rows="3" maxlength="255"></textarea></label>',
    botoes: [{ texto: 'Voltar', valor: null }, { texto: 'Cancelar nota', classe: 'primario', acao: async (d) => (await api(`/escritorio/empresas/${e.id}/notas/${n.id}/cancelar`, { body: { justificativa: $('#dMotivo', d).value } })).nota }],
  });
  if (r) { aviso(r.status === 'cancelada' ? 'Nota cancelada na Receita.' : 'Pedido de cancelamento registrado.'); telaEmpresa(e.id, 'notas'); }
}

// Nota saiu: entrega na hora (PDF, WhatsApp, link) e mostra para quem o e-mail foi
async function notaPronta(e, n) {
  const texto = `Olá! Segue a nota fiscal${n.numero ? ` nº ${n.numero}` : ''} de ${e.nome} no valor de ${brl(n.valor)}: ${n.pdf}`;
  const email = n.entrega ? (n.entrega.ok ? `<p class="msg ok">${icone('check')} Enviada por e-mail para ${esc(n.entrega.para.join(', '))}.</p>` : `<p class="msg atencao">E-mail automático não enviado (${esc(n.entrega.erro)}).</p>`) : '';
  await dialogo({
    titulo: `${icone('check')} Nota${n.numero ? ' nº ' + esc(n.numero) : ''} emitida`, sub: `${esc(n.tomador.nome)} · ${brl(n.valor)}`,
    corpo: `<div style="display:grid;gap:10px">
      <a class="btn primario largo" href="${esc(n.pdf)}" target="_blank" rel="noopener">${icone('pdf')} Abrir a nota (PDF)</a>
      <a class="btn largo" href="https://wa.me/?text=${encodeURIComponent(texto)}" target="_blank" rel="noopener">Enviar no WhatsApp</a>
      <button type="button" class="btn largo" id="copiaLink">${icone('link')} Copiar link da nota</button></div>${email}`,
    botoes: [{ texto: 'Fechar', valor: true }],
  }).then(() => {});
}
document.addEventListener('click', async (ev) => {
  if (ev.target.closest('#copiaLink')) { const a = $('#dlg a.btn.primario'); try { await navigator.clipboard.writeText(a.href); aviso('Link copiado.'); } catch { aviso('Não deu para copiar.', 'erro'); } }
});

// ----- Clientes (tomadores) da empresa -----
function abaClientes(d) {
  const e = d.empresa;
  const salvos = d.clientes.filter((c) => c.salvo);
  const total = d.clientes.reduce((t, c) => t + c.notas.total, 0);
  $('#abaCorpo').innerHTML = `
    <div class="kpis">
      <div class="kpi"><span>Clientes cadastrados</span><b>${salvos.length}</b><small>${d.clientes.length - salvos.length ? `+ ${d.clientes.length - salvos.length} só nas notas` : 'todos cadastrados'}</small></div>
      <div class="kpi"><span>Faturado para clientes</span><b>${brl(total)}</b><small>notas emitidas e na fila</small></div>
      <div class="kpi"><span>Maior cliente</span><b style="font-size:1.05rem">${esc((d.clientes.slice().sort((a, b) => b.notas.total - a.notas.total)[0] || {}).nome || '—')}</b><small>${brl((d.clientes.slice().sort((a, b) => b.notas.total - a.notas.total)[0] || { notas: { total: 0 } }).notas.total)}</small></div>
      <div class="kpi"><span>Ticket médio</span><b>${brl(total / Math.max(1, d.clientes.reduce((t, c) => t + c.notas.quantidade, 0)))}</b><small>por nota</small></div>
    </div>
    <div class="ferramentas">
      <div class="busca">${icone('busca')}<input id="buscaCli" placeholder="Buscar cliente por nome, CNPJ ou cidade"></div>
      <button class="btn primario" id="novoCli" style="margin-left:auto">${icone('mais')} Novo cliente</button>
    </div>
    <div class="card sem-pad"><table class="tabela"><thead><tr><th>Cliente</th><th class="ocultar-cel">Cidade</th><th class="ocultar-cel">Contato</th><th class="num">Notas</th><th class="num">Faturado</th><th class="ocultar-cel">Última nota</th><th></th></tr></thead><tbody id="linhasCli"></tbody></table></div>`;
  const desenha = () => {
    const q = $('#buscaCli').value.trim().toLowerCase().replace(/[./-]/g, '');
    const lista = d.clientes.filter((c) => !q || `${c.nome} ${c.fantasia || ''} ${c.municipio || ''}`.toLowerCase().includes(q) || c.documento.includes(q));
    $('#linhasCli').innerHTML = lista.length ? lista.map((c) => `<tr>
      <td><div class="empresa-cel"><span class="avatar">${esc(iniciais(c.fantasia || c.nome))}</span><div><b class="trunca" style="max-width:220px" title="${esc(c.nome)}">${esc(c.nome)}</b><small>${doc(c.documento)}${c.salvo ? '' : ' · <span class="chip neutro" style="padding:1px 7px">só nas notas</span>'}</small></div></div></td>
      <td class="ocultar-cel">${esc([c.municipio, c.uf].filter(Boolean).join('/') || '—')}</td>
      <td class="ocultar-cel"><small class="trunca" style="max-width:170px" title="${esc(c.email || '')}">${esc(c.email || '—')}</small><small>${esc(c.telefone || '')}</small></td>
      <td class="num">${c.notas.quantidade}</td>
      <td class="num"><b>${brl(c.notas.total)}</b></td>
      <td class="ocultar-cel">${data(c.notas.ultima)}</td>
      <td class="acoes"><div class="acoes-col"><button class="lnk" data-emitir="${esc(c.documento)}">${icone('nota')} Emitir nota</button>${c.salvo ? `<button class="lnk" data-editar="${esc(c.id)}">Editar</button><button class="lnk perigo" data-excluir="${esc(c.id)}">Excluir</button>` : `<button class="lnk" data-salvar="${esc(c.documento)}">Salvar no cadastro</button>`}</div></td>
    </tr>`).join('') : '<tr><td colspan="7" class="vazio">Nenhum cliente ainda. Cadastre o primeiro ou emita uma nota.</td></tr>';
    $$('[data-emitir]').forEach((b) => b.addEventListener('click', () => {
      try { sessionStorage.setItem('preNota', JSON.stringify({ empresa: e.id, documento: b.dataset.emitir })); } catch { /* ok */ }
      location.hash = `#/empresa/${e.id}/notas`;
    }));
    $$('[data-editar]').forEach((b) => b.addEventListener('click', () => formCliente(e, d.clientes.find((c) => c.id === b.dataset.editar))));
    $$('[data-salvar]').forEach((b) => b.addEventListener('click', () => formCliente(e, { ...d.clientes.find((c) => c.documento === b.dataset.salvar), salvo: false, novoDeNota: true })));
    $$('[data-excluir]').forEach((b) => b.addEventListener('click', async () => {
      const c = d.clientes.find((x) => x.id === b.dataset.excluir);
      const ok = await dialogo({ titulo: 'Excluir cliente?', sub: `${esc(c.nome)} · ${doc(c.documento)}`, corpo: '<p class="suave" style="margin:0">As notas já emitidas para ele continuam no histórico.</p>', botoes: [{ texto: 'Voltar', valor: false }, { texto: 'Excluir', classe: 'primario', acao: async () => api(`/escritorio/empresas/${e.id}/clientes/${c.id}`, { method: 'DELETE' }) }] });
      if (ok) { aviso('Cliente excluído.'); telaEmpresa(e.id, 'clientes'); }
    }));
  };
  $('#buscaCli').addEventListener('input', desenha);
  $('#novoCli').addEventListener('click', () => formCliente(e, null));
  desenha();
}

async function formCliente(e, c) {
  const editando = c && c.salvo;
  const v = c || {};
  const r = await dialogo({
    titulo: editando ? 'Editar cliente' : 'Novo cliente', sub: editando ? `${doc(v.documento)}` : 'Com CNPJ, a razão social e a cidade vêm da Receita.',
    corpo: `${editando ? '' : `<label class="campo"><span>CNPJ ou CPF</span><input id="kDoc" inputmode="numeric" value="${esc(mascaraDoc(v.documento || ''))}" placeholder="00.000.000/0000-00"></label><div id="kInfo" class="tomador" hidden></div>`}
      <label class="campo"><span>Nome / razão social</span><input id="kNome" value="${esc(v.nome || '')}" placeholder="${editando ? '' : 'Preenchido pela Receita quando for CNPJ'}"></label>
      <div class="form-2"><label class="campo"><span>E-mail</span><input id="kEmail" type="email" value="${esc(v.email || '')}"></label>
      <label class="campo"><span>Telefone / WhatsApp</span><input id="kTel" value="${esc(v.telefone || '')}"></label></div>
      <label class="campo"><span>Descrição padrão do serviço</span><textarea id="kDesc" rows="2">${esc(v.descricaoPadrao || '')}</textarea></label>
      <div class="form-2"><label class="campo"><span>Valor padrão (R$)</span><input id="kValor" inputmode="numeric" value="${v.valorPadrao ? esc(mascaraValor(Math.round(v.valorPadrao * 100))) : ''}"></label>
      <label class="campo"><span>Observações</span><input id="kObs" value="${esc(v.observacoes || '')}"></label></div>`,
    botoes: [{ texto: 'Cancelar', valor: null }, { texto: editando ? 'Salvar' : 'Cadastrar cliente', classe: 'primario', acao: async (dl) => {
      const corpo = { documento: editando ? v.documento : $('#kDoc', dl).value, nome: $('#kNome', dl).value, email: $('#kEmail', dl).value, telefone: $('#kTel', dl).value, descricaoPadrao: $('#kDesc', dl).value, valorPadrao: $('#kValor', dl).value, observacoes: $('#kObs', dl).value };
      return editando ? api(`/escritorio/empresas/${e.id}/clientes/${v.id}`, { method: 'PUT', body: corpo }) : api(`/escritorio/empresas/${e.id}/clientes`, { body: corpo });
    } }],
  });
  if (r) { aviso(editando ? 'Cliente atualizado.' : 'Cliente cadastrado.'); telaEmpresa(e.id, 'clientes'); }
}
// Busca na Receita enquanto digita o CNPJ no cadastro de cliente
document.addEventListener('input', async (ev) => {
  if (ev.target.id === 'kValor') { ev.target.value = mascaraValor(ev.target.value); return; }
  if (ev.target.id !== 'kDoc') return;
  ev.target.value = mascaraDoc(ev.target.value);
  const c = ev.target.value.replace(/\D/g, '');
  const info = $('#kInfo');
  if (c.length !== 14) { info.hidden = true; return; }
  info.hidden = false; info.className = 'tomador carregando'; info.textContent = 'Buscando na Receita…';
  try {
    const t = await api('/escritorio/tomador/' + c);
    info.className = 'tomador ok'; info.innerHTML = `${icone('check')}<span><b>${esc(t.nome)}</b><br><small>${esc([t.municipio, t.uf].filter(Boolean).join('/'))}</small></span>`;
    if (!$('#kNome').value) $('#kNome').value = t.nome;
  } catch (err) { info.className = 'tomador erro'; info.textContent = err.message; }
});

// ----- Integra Contador: puxar guia e comandos -----
let INTEGRA = { ativo: false };
async function carregaIntegra() { try { INTEGRA = await api('/escritorio/integra'); } catch { INTEGRA = { ativo: false }; } }

// Puxa o DAS da Receita e entrega: PDF, WhatsApp do cliente e link
async function puxaGuia(e, competencia) {
  const r = await api(`/apuracoes/${e.id}/${competencia}/puxar`, { method: 'POST' });
  const d = r.das;
  const texto = `Olá! Segue a guia do DAS de ${comp(competencia)} da ${e.nome}: ${brl(d.valor)}, pagar até ${dataIso(d.vencimento)}. ${d.pdf}`;
  const zap = `https://wa.me/${String(r.telefone || e.telefone || '').replace(/\D/g, '').replace(/^(?!55)(\d{10,11})$/, '55$1')}?text=${encodeURIComponent(texto)}`;
  await dialogo({
    titulo: `${icone('check')} Guia de ${comp(competencia)} pronta`, sub: `${esc(e.nome)}${INTEGRA.modo === 'demonstracao' ? ' · <b>demonstração (dados fictícios)</b>' : ''}`,
    corpo: `<dl class="confere" style="margin-bottom:14px"><dt>Total</dt><dd class="valor">${brl(d.valor)}</dd>${d.multa || d.juros ? `<dt>Composição</dt><dd><small>principal ${brl(d.principal)} + multa ${brl(d.multa)} + juros ${brl(d.juros)}</small></dd>` : ''}<dt>Pagar até</dt><dd><b>${dataIso(d.vencimento)}</b></dd></dl>
      <div style="display:grid;gap:10px">
        <a class="btn primario largo" href="${esc(d.pdf)}" target="_blank" rel="noopener">${icone('pdf')} Abrir a guia (PDF)</a>
        <a class="btn largo" href="${esc(zap)}" target="_blank" rel="noopener">Enviar ao cliente no WhatsApp</a>
      </div>
      ${r.envio && r.envio.ok ? `<p class="msg ok">${icone('check')} Enviada por e-mail ao cliente.</p>` : '<p class="msg info">O cliente também vê a guia na Área do Cliente.</p>'}`,
    botoes: [{ texto: 'Fechar', valor: true }],
  });
}

/// ---------- Aba Pedidos: tudo por mensagem ----------
// Exemplos: "puxar guia da AGEN", "puxar DAS de outubro da LH Motos",
// "emitir nota da AGEN para VIMARI de 2.750,00 manutenção do motor", "cadastrar empresa 12.345.678/0001-90"
const MESES_NOME = { jan: '01', fev: '02', mar: '03', abr: '04', mai: '05', jun: '06', jul: '07', ago: '08', set: '09', out: '10', nov: '11', dez: '12' };
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const IGNORAR = ['puxar', 'puxa', 'puxe', 'guia', 'gerar', 'emitir', 'emite', 'nota', 'fiscal', 'cliente', 'empresa', 'para', 'pagar', 'mandar', 'manda', 'enviar', 'envia', 'vencida', 'ltda', 'das', 'servicos', 'servico', 'referente', 'valor', 'reais', 'cadastrar',
  'de', 'da', 'do', 'em', 'no', 'na', 'os', 'as', 'me', 'ao', 'nf', 'pf', 'pj',
  'preciso', 'quero', 'favor', 'todas', 'todos', 'certidao', 'certidoes', 'negativa', 'negativas', 'municipal', 'estadual', 'federal', 'trabalhista', 'fgts', 'tirar', 'pedir', 'cnd', 'por', 'que', 'com', 'dos', 'das', 'uma'];
// Palavras comuns em razão social: sozinhas não bastam para escolher a empresa
const GENERICAS = ['comercio', 'demolidora', 'engenharia', 'construcao', 'construtora', 'locacao', 'maquinas', 'equipamentos', 'administrativos', 'tecnicos', 'solucoes', 'comerciais', 'acessorios', 'sociedade', 'individual', 'advocacia', 'logistica', 'qualidade', 'clinic', 'academy', 'odontologicos', 'fisioterapia', 'contabilidade', 'data', 'tech', 'pecas', 'motos', 'terra'];
const palavrasDe = (q) => q.split(/[^a-z0-9]+/).filter((p) => p.length >= 2 && !IGNORAR.includes(p) && !MESES_NOME[p.slice(0, 3)]);
const melhor = (lista, nomeDe, palavras) => lista.map((x) => { const achou = palavras.filter((p) => semAcento(nomeDe(x)).split(/[^a-z0-9]+/).includes(p) || (p.length >= 5 && semAcento(nomeDe(x)).includes(p))); return [x, achou.length, achou.some((p) => !GENERICAS.includes(p))]; }).filter(([, n, forte]) => n > 0 && forte).sort((a, b) => b[1] - a[1])[0];

// Certidões: links oficiais por esfera (todas pedem captcha; quem tira é a pessoa)
function certidoesDe(e) {
  const uf = String(e.uf || '').toUpperCase();
  const cidade = String(e.municipio || '');
  const busca = (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`;
  const estadual = uf === 'SP'
    ? [{ nome: 'Estadual: débitos não inscritos (SEFAZ-SP)', url: 'https://www10.fazenda.sp.gov.br/CertidaoNegativaDeb/Pages/EmissaoCertidaoNegativa.aspx' }, { nome: 'Estadual: dívida ativa (PGE-SP)', url: 'https://www.dividaativa.pge.sp.gov.br/sc/pages/crda/emitirCrda.jsf' }]
    : [{ nome: `Estadual (${uf || 'UF'})`, url: busca(`certidão negativa de débitos estaduais ${uf} sefaz`) }];
  const municipal = /^S[AÃ]O PAULO$/i.test(cidade) && uf === 'SP'
    ? { nome: 'Municipal (Prefeitura de São Paulo)', url: 'https://duc.prefeitura.sp.gov.br/certidoes/forms_anonimo/frmConsultaEmissaoCertificado.aspx' }
    : { nome: `Municipal (${cidade || 'prefeitura'}${uf ? '/' + uf : ''})`, url: busca(`certidão negativa de débitos tributários prefeitura ${cidade} ${uf}`) };
  return [
    { nome: 'Federal: Receita Federal e PGFN (CND/CPEN)', url: 'https://servicos.receitafederal.gov.br/servico/certidoes/#/home/cnpj' },
    ...estadual, municipal,
    { nome: 'FGTS (CRF, Caixa)', url: 'https://consulta-crf.caixa.gov.br/consultacrf/pages/consultaEmpregador.jsf' },
    { nome: 'Trabalhista (CNDT, TST)', url: 'https://cndt-certidao.tst.jus.br/inicio.faces' },
  ];
}

// Executa o pedido e devolve { texto, link? } para o histórico
async function executaPedido(texto) {
  const q = semAcento(texto);
  const { empresas } = await api('/escritorio/empresas');
  // Cadastrar empresa pelo CNPJ
  const cnpj = (texto.match(/\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}/) || [])[0];
  if (/cadastr/.test(q) && cnpj) {
    const r = await api('/empresas', { body: { cnpj } });
    return { texto: `Empresa ${r.usuario.empresa ? r.usuario.empresa.razaoSocial : doc(r.usuario.cnpj)} cadastrada${r.preenchidos && r.preenchidos.length ? ' com ' + r.preenchidos.join(', ') : ''}.`, link: `#/empresa/${r.usuario.id}/config` };
  }
  // Empresa: o que vem antes de "para" (depois é o tomador da nota)
  const [antes, depois = ''] = q.split(/\bpara\b/);
  const porCnpj = cnpj && empresas.find((x) => x.cnpj === cnpj.replace(/\D/g, ''));
  const alvo = porCnpj ? [porCnpj] : melhor(empresas, (e) => `${e.nome} ${e.fantasia} ${e.cnpj}`, palavrasDe(antes)) || melhor(empresas, (e) => `${e.nome} ${e.fantasia}`, palavrasDe(q));
  if (!alvo) throw new Error('Não achei essa empresa no cadastro. Confira o nome (ou mande o CNPJ), por exemplo "puxar guia da AGEN".');
  const e = alvo[0];
  // Certidões negativas: abre a lista oficial da empresa (não é guia de DAS)
  if (/certid|\bcnd\b|negativa/.test(q)) {
    const r = await api(`/escritorio/empresas/${e.id}/certidoes/pedido`, { method: 'POST' });
    location.hash = `#/empresa/${e.id}/obrigacoes`;
    return { texto: `${r.jaExistia ? 'Já havia um pedido' : 'Pedido'} de certidões da ${e.nome} na fila. Federal e FGTS saem sozinhas pelo computador do escritório; estadual, municipal e trabalhista ficam prontas para o responsável resolver o captcha.`, link: `#/empresa/${e.id}/obrigacoes` };
  }
  const d = await api(`/escritorio/empresas/${e.id}`);
  // Emitir nota: cliente (tomador), valor e descrição; abre a conferência
  if (/\bnota|\bnf/.test(q) && !/\bguia|\bdas\b/.test(q)) {
    const cli = depois ? melhor(d.clientes, (c) => `${c.nome} ${c.fantasia || ''} ${c.documento}`, palavrasDe(depois)) : null;
    const valorTxt = (texto.match(/(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}|\d{2,})(?![\d/.])/) || [])[1];
    const valor = valorTxt ? Number(valorTxt.replace(/\./g, '').replace(',', '.')) : 0;
    const desc = valorTxt ? texto.slice(texto.indexOf(valorTxt) + valorTxt.length).replace(/^\s*(reais|,|-|de|referente a|ref\.?)\s*/i, '').trim() : '';
    try { sessionStorage.setItem('preNota', JSON.stringify({ empresa: e.id, documento: cli ? cli[0].documento : '', valor, descricao: desc.length >= 5 ? desc : '' })); } catch { /* ok */ }
    location.hash = `#/empresa/${e.id}/notas`;
    return { texto: `Nota da ${e.nome}${cli ? ' para ' + cli[0].nome : ''}${valor ? ' de ' + brl(valor) : ''} aberta para conferir e emitir.`, link: `#/empresa/${e.id}/notas` };
  }
  // Entregar PGDAS-D sem movimento ("entregar PGDAS da X zerado", "declarar sem movimento outubro da X")
  if (/entreg|declar|transmit/.test(q) && /zerad|sem movimento|pgdas|das\b/.test(q)) {
    if (!d.apuracao) throw new Error(`${e.nome} não está no Simples Nacional.`);
    if (!INTEGRA.ativo) throw new Error('O Integra Contador ainda não está ligado.');
    const mesTxtZ = Object.keys(MESES_NOME).find((m) => new RegExp(`\\b${m}`).test(q));
    const anoZ = (q.match(/\b(20\d{2})\b/) || [])[1];
    // Meses ainda não entregues na Receita (sem guia paga nem declaração registrada)
    const naoEntregue = (m) => !['paga', 'entregue', 'das_disponivel'].includes(m.status) && !(m.conferencia && m.conferencia.declarada);
    let meses = d.apuracao.meses.filter((m) => (mesTxtZ ? m.competencia.slice(5) === MESES_NOME[mesTxtZ] && (!anoZ || m.competencia.startsWith(anoZ)) : naoEntregue(m)));
    if (!meses.length) throw new Error(mesTxtZ ? `Não achei ${mesTxtZ}${anoZ ? '/' + anoZ : ''} na apuração da ${e.nome}.` : `${e.nome} não tem PGDAS-D pendente de entrega no período.`);
    meses = meses.sort((a, b) => a.competencia.localeCompare(b.competencia));
    const ok = []; const falhou = [];
    for (const m of meses) {
      try { await api(`/apuracoes/${e.id}/${m.competencia}/zerada`, { method: 'POST' }); ok.push(comp(m.competencia)); } catch (err) {
        if (/AcessoNegado|procura/i.test(err.message)) throw new Error(`A ${e.nome} não deu procuração no e-CAC para a VIMARI nem para o procurador. Sem ela a Receita não aceita a entrega pelo site; peça a procuração (Simples Nacional) e tente de novo.`);
        falhou.push(`${comp(m.competencia)}: ${err.message}`);
        if (/MSG_E0132|DEFIS|regime de apura/i.test(err.message)) break; // a Receita exige outra coisa antes
      }
    }
    if (!ok.length) throw new Error(`Nada entregue. ${falhou.join(' | ')}`);
    return { texto: `PGDAS-D sem movimento entregue da ${e.nome}: ${ok.join(', ')}.${falhou.length ? ` Não entregue: ${falhou.join(' | ')}` : ''} Recibos e multas por atraso ficam no PGDAS-D e DAS.`, link: `#/empresa/${e.id}/das` };
  }
  // Puxar guia do DAS (só quando o pedido fala de guia/DAS)
  if (!/\bguia|\bdas\b|\bdarf|\bboleto|\bimposto|\bpagar/.test(q)) throw new Error('Não entendi o pedido. Use, por exemplo: "puxar guia da AGEN", "emitir nota da AGEN para VIMARI de 500,00", "certidões da AGEN" ou "cadastrar empresa 00.000.000/0000-00".');
  if (!d.apuracao) throw new Error(`${e.nome} não está no Simples Nacional.`);
  const mesTxt = Object.keys(MESES_NOME).find((m) => new RegExp(`\\b${m}`).test(q));
  const ano = (q.match(/\b(20\d{2})\b/) || [])[1];
  let m = mesTxt ? d.apuracao.meses.find((x) => x.competencia.slice(5) === MESES_NOME[mesTxt] && (!ano || x.competencia.startsWith(ano))) : null;
  if (!m) m = d.apuracao.meses.slice().reverse().find((x) => !['paga', 'entregue'].includes(x.status) && (x.das ? x.das.valor : x.valor) > 0);
  if (!m) throw new Error(`${e.nome} não tem DAS em aberto.`);
  if (!INTEGRA.ativo) throw new Error(`O Integra Contador ainda não está ligado. A guia de ${comp(m.competencia)} da ${e.nome} precisa ser gerada em PGDAS-D e DAS.`);
  await puxaGuia(d.empresa, m.competencia);
  return { texto: `Guia de ${comp(m.competencia)} da ${e.nome} puxada e enviada ao cliente.`, link: `#/empresa/${e.id}/das` };
}

// Histórico de cada pessoa separado (o responsável herda o histórico antigo do painel)
const HIST = 'vj-pedidos';
const chaveHist = () => (EU.usuario ? `${HIST}-${EU.usuario.id}` : HIST);
const leHist = () => {
  try {
    const meu = localStorage.getItem(chaveHist());
    return JSON.parse(meu || (EU.gestor ? localStorage.getItem(HIST) : null) || '[]');
  } catch { return []; }
};
const gravaHist = (h) => { try { localStorage.setItem(chaveHist(), JSON.stringify(h.slice(0, 50))); } catch { /* ok */ } };

function telaAssistente() {
  const el = $('#conteudo');
  // Atalhos: começam o pedido e você completa com a empresa
  const atalhos = [['Puxar guia', 'Puxar guia da ', 'calc'], ['Emitir NF', 'Emitir NF da ', 'nota'], ['Cadastrar empresa', 'Cadastrar empresa ', 'predio']];
  const desenha = () => {
    const h = leHist();
    $('#histPedidos').innerHTML = h.length ? h.map((p) => `<li class="ped ${p.ok ? 'ok' : 'erro'}"><div class="ped-q">${esc(p.pedido)}<small>${new Date(p.em).toLocaleString('pt-BR')}</small></div><div class="ped-r">${p.ok ? icone('check') : '⚠'} <span>${esc(p.resposta)}</span>${p.link ? ` <a href="${esc(p.link)}">Abrir</a>` : ''}</div></li>`).join('') : '<li class="vazio">Seus pedidos aparecem aqui.</li>';
  };
  el.innerHTML = `
    <div class="cab"><div><h1>Pedidos</h1><p>Escreva o que precisa, como numa mensagem. O painel faz.</p></div></div>
    <form class="card pedido" id="formPedido">
      <textarea id="pedido" rows="3" placeholder="O que você precisa?"></textarea>
      <div class="pedido-pe"><div class="atalhos">${atalhos.map(([rotulo, inicio, ic]) => `<button type="button" class="btn pequeno" data-ex="${esc(inicio)}">${icone(ic)} ${rotulo}</button>`).join('')}</div><button class="btn ouro">${icone('raio')} Fazer</button></div>
    </form>
    <div class="card"><h2>Histórico</h2><ul class="hist" id="histPedidos"></ul></div>`;
  $$('[data-ex]').forEach((b) => b.addEventListener('click', () => { const p = $('#pedido'); p.value = b.dataset.ex; p.focus(); p.setSelectionRange(p.value.length, p.value.length); }));
  $('#pedido').addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); $('#formPedido').requestSubmit(); } });
  $('#formPedido').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const pedido = $('#pedido').value.trim();
    if (!pedido) return;
    const btn = ev.target.querySelector('button.ouro'); btn.disabled = true; btn.textContent = 'Fazendo…';
    let reg;
    try { const r = await executaPedido(pedido); reg = { pedido, ok: true, resposta: r.texto, link: r.link }; } catch (err) { reg = { pedido, ok: false, resposta: err.message }; }
    gravaHist([{ ...reg, em: new Date().toISOString() }, ...leHist()]);
    if (location.hash.startsWith('#/assistente')) { $('#pedido').value = ''; desenha(); btn.disabled = false; btn.innerHTML = `${icone('raio')} Fazer`; if (!reg.ok) aviso(esc(reg.resposta), 'erro'); }
  });
  desenha();
  $('#pedido').focus();
}

async function telaIntegra() {
  const el = $('#conteudo');
  await carregaIntegra();
  const s = INTEGRA;
  el.innerHTML = `
    <div class="cab"><div><h1>Integra Contador</h1><p>Conexão com a Receita (SERPRO) para puxar as guias do DAS sozinho.</p></div></div>
    <div class="grade-2">
      <div class="card">
        <h2>Situação</h2>
        <div class="linha-info"><span class="suave">Conexão</span>${s.ativo ? (s.modo === 'demonstracao' ? '<span class="chip info">Demonstração</span>' : '<span class="chip ok">Ligada</span>') : '<span class="chip erro">Desligada</span>'}</div>
        <div class="linha-info"><span class="suave">Contratante</span><b>${doc(s.contratante || '')}</b></div>
        ${s.modo === 'producao' ? `<div class="linha-info"><span class="suave">Chaves do SERPRO</span>${s.chaves ? '<span class="chip ok">Configuradas</span>' : '<span class="chip erro">Faltam</span>'}</div>
        <div class="linha-info"><span class="suave">e-CNPJ do escritório</span>${s.certificado ? '<span class="chip ok">Conectado</span>' : '<span class="chip erro">Falta</span>'}</div>` : ''}
        ${!s.ativo ? `<p class="msg atencao">Para ligar: 1) contrato ativo na Área do Cliente SERPRO; 2) Consumer Key e Secret nas variáveis do Railway (INTEGRA_CONSUMER_KEY e INTEGRA_CONSUMER_SECRET); 3) e-CNPJ do escritório aqui ao lado.</p>` : ''}
      </div>
      <div class="card">
        <h2>e-CNPJ do escritório</h2>
        <p class="suave" style="margin-top:0">O certificado do contratante (VIMARI) autentica o site no SERPRO. Fica guardado criptografado.</p>
        <label class="campo"><span>Arquivo (.pfx ou .p12)</span><input type="file" id="iArq" accept=".pfx,.p12"></label>
        <label class="campo"><span>Senha do certificado</span><input type="password" id="iSenha" autocomplete="off"></label>
        <button class="btn primario" id="iEnviar">${icone('chave')} Conectar</button>
        <p id="iMsg" class="msg" hidden></p>
      </div>
    </div>
    ${s.modo === 'producao' && EU.gestor ? `<div class="card" style="margin-top:18px">
      <h2>Procurador (e-CPF)</h2>
      <p class="suave" style="margin-top:0">Para as empresas que não deram procuração ao CNPJ do escritório, o site usa o e-CPF de quem tem a procuração delas no e-CAC. Ele assina sozinho um termo de autorização do SERPRO, renovado todo dia. O certificado fica guardado criptografado.</p>
      ${s.procurador ? `<div class="linha-info"><span class="suave">Procurador</span><b>${esc(s.procurador.nome || '')} ${esc(s.procurador.cpf || '')}</b></div>
        <div class="linha-info"><span class="suave">Certificado válido até</span><span>${data(s.procurador.validoAte)}</span></div>
        <div class="linha-info"><span class="suave">Autorização do dia</span>${s.procurador.token ? '<span class="chip ok">Ativa</span>' : '<span class="chip neutro">Gera no próximo uso</span>'}</div>` : '<p class="msg atencao">Nenhum procurador conectado.</p>'}
      <div class="form-2" style="margin-top:12px">
        <label class="campo"><span>Arquivo do e-CPF (.pfx ou .p12)</span><input type="file" id="pArq" accept=".pfx,.p12"></label>
        <label class="campo"><span>Senha do certificado</span><input type="password" id="pSenha" autocomplete="off"></label>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn primario" id="pEnviar">${icone('chave')} ${s.procurador ? 'Trocar procurador' : 'Conectar procurador'}</button>${s.procurador ? '<button class="btn perigo" id="pRemover">Remover</button>' : ''}</div>
      <p id="pMsg" class="msg" hidden></p>
    </div>` : ''}`;
  if ($('#pEnviar')) {
    const pmsg = (t, c) => { $('#pMsg').className = `msg ${c}`; $('#pMsg').textContent = t; $('#pMsg').hidden = false; };
    $('#pEnviar').addEventListener('click', async (ev) => {
      const arq = $('#pArq').files[0];
      if (!arq) return pmsg('Escolha o arquivo do e-CPF.', 'erro');
      ev.target.disabled = true;
      const b64 = await new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1]); fr.readAsDataURL(arq); });
      try {
        const r = await api('/escritorio/integra/procurador', { body: { pfx: b64, senha: $('#pSenha').value } });
        if (r.teste && !r.teste.ok) { pmsg(`Certificado guardado, mas o SERPRO não aceitou o termo: ${r.teste.erro}`, 'erro'); ev.target.disabled = false; return; }
        aviso('Procurador conectado.'); telaIntegra();
      } catch (err) { pmsg(err.message, 'erro'); ev.target.disabled = false; }
    });
    if ($('#pRemover')) $('#pRemover').addEventListener('click', async () => { await api('/escritorio/integra/procurador', { method: 'DELETE' }); aviso('Procurador removido.'); telaIntegra(); });
  }
  $('#iEnviar').addEventListener('click', async () => {
    const arq = $('#iArq').files[0];
    const msg = (t, c) => { $('#iMsg').className = `msg ${c}`; $('#iMsg').textContent = t; $('#iMsg').hidden = false; };
    if (!arq) return msg('Escolha o arquivo do certificado.', 'erro');
    const b64 = await new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1]); fr.readAsDataURL(arq); });
    try { await api('/escritorio/integra/certificado', { body: { pfx: b64, senha: $('#iSenha').value } }); aviso('Certificado do escritório conectado.'); telaIntegra(); } catch (err) { msg(err.message, 'erro'); }
  });
}

// ---------- Equipe ----------
// A senha provisória aparece uma única vez, para o responsável repassar à pessoa
function mostraSenhaProvisoria(m, s) {
  return dialogo({
    titulo: 'Acesso pronto',
    sub: `Repasse para ${esc(m.nome)}. Esta senha aparece só agora; no primeiro acesso a pessoa cria a própria.`,
    corpo: `<div class="cred"><div><span>Endereço</span><b>${esc(location.origin)}/escritorio</b></div><div><span>E-mail</span><b>${esc(m.email)}</b></div><div><span>Senha provisória</span><b class="mono-txt">${esc(s)}</b></div></div>`,
    botoes: [{ texto: 'Copiar dados', classe: 'secundario', acao: async () => { try { await navigator.clipboard.writeText(`Painel do escritório: ${location.origin}/escritorio\nE-mail: ${m.email}\nSenha provisória: ${s}`); aviso('Dados copiados.'); } catch { aviso('Não deu para copiar; anote a senha.', 'erro'); } return false; } }, { texto: 'Pronto', classe: 'primario', valor: true }],
  });
}

async function telaEquipe() {
  const el = $('#conteudo');
  el.innerHTML = '<p class="vazio">Carregando equipe…</p>';
  const { equipe, empresas } = await api('/equipe');
  const ativos = equipe.filter((m) => m.ativo).length;
  const semDono = empresas.filter((e) => !equipe.some((m) => m.ativo && m.papel === 'equipe' && m.empresas.includes(e.id))).length;
  const carteira = (m) => (m.papel === 'dono' ? '<span class="suave">Todas</span>'
    : `${m.empresas.length ? `<b>${m.empresas.length}</b> <span class="suave">de ${empresas.length}</span>` : (m.privadas ? '' : '<span class="chip atencao">Nenhuma</span>')}${m.privadas ? `${m.empresas.length ? '<br>' : ''}<small class="suave">+ ${m.privadas} privada(s)</small>` : ''}${m.carteiraPrivada ? '<br><span class="chip neutro">Carteira privada</span>' : ''}`);
  el.innerHTML = `
    <div class="cab">
      <div><h1>Equipe</h1><p>Quem entra no painel e quais empresas cada funcionário cuida.</p></div>
      <button class="btn primario" id="novoMembro">${icone('mais')} Adicionar pessoa</button>
    </div>
    <div class="kpis tres">
      <div class="kpi"><span>Acessos ativos</span><b>${ativos}</b><small>${equipe.length - ativos ? `${equipe.length - ativos} desativado(s)` : 'nenhum desativado'}</small></div>
      <div class="kpi"><span>Funcionários</span><b>${equipe.filter((m) => m.ativo && m.papel === 'equipe').length}</b><small>cada um com a sua carteira</small></div>
      <div class="kpi"><span>Empresas sem funcionário</span><b>${semDono}</b><small>${semDono ? 'só o responsável cuida' : 'todas distribuídas'}</small></div>
    </div>
    <div class="card sem-pad"><table class="tabela"><thead><tr><th>Pessoa</th><th>Função</th><th>Empresas</th><th>Situação</th><th class="ocultar-cel">Último acesso</th><th></th></tr></thead><tbody>
      ${equipe.map((m) => `
        <tr data-id="${m.id}">
          <td><div class="empresa-cel"><span class="avatar">${esc(iniciais(m.nome))}</span><div><b>${esc(m.nome)}${EU.usuario && EU.usuario.id === m.id ? ' <small class="suave">(você)</small>' : ''}</b><small>${esc(m.email)}</small></div></div></td>
          <td>${m.papel === 'dono' ? '<span class="chip info">Responsável</span>' : '<span class="chip neutro">Funcionário</span>'}</td>
          <td>${carteira(m)}</td>
          <td>${!m.ativo ? '<span class="chip erro">Desativado</span>' : m.trocarSenha ? '<span class="chip atencao">Aguardando 1º acesso</span>' : '<span class="chip ok">Ativo</span>'}</td>
          <td class="ocultar-cel">${m.ultimoAcesso ? data(m.ultimoAcesso) : '<span class="suave">—</span>'}</td>
          <td class="acoes">
            ${m.papel === 'equipe' ? '<button class="btn pequeno" data-acao="carteira">Empresas</button>' : ''}
            <button class="btn pequeno" data-acao="editar">Editar</button>
            <button class="btn pequeno" data-acao="senha">Nova senha</button>
            ${EU.usuario && EU.usuario.id === m.id ? '' : `<button class="btn pequeno ${m.ativo ? 'perigo' : ''}" data-acao="ativo">${m.ativo ? 'Desativar' : 'Reativar'}</button>`}
          </td>
        </tr>`).join('') || '<tr><td colspan="6" class="vazio">Ninguém cadastrado ainda.</td></tr>'}
    </tbody></table></div>
    <div class="card"><h2>O que cada função pode fazer</h2>
      <div class="linha-info"><span><b>Funcionário</b></span><span class="suave">Só as empresas dele: notas fiscais, clientes, PGDAS-D/DAS e pedidos. Empresa que ele cadastrar já entra na carteira dele.</span></div>
      <div class="linha-info"><span><b>Responsável</b></span><span class="suave">Todas as empresas, a equipe e as ferramentas do escritório.</span></div>
    </div>`;

  // Lista de empresas com busca e marcar/desmarcar todas
  const escolhaEmpresas = (marcadas = []) => `
    <div class="escolha-emp">
      <div class="escolha-topo"><input id="eBusca" placeholder="Buscar empresa"><span class="suave" id="eCont"></span><button type="button" class="lnk" id="eTodas">Marcar todas</button></div>
      <div class="escolha-lista">${empresas.map((e) => `<label data-txt="${esc((e.nome + ' ' + e.cnpj).toLowerCase())}"><input type="checkbox" value="${e.id}" ${marcadas.includes(e.id) ? 'checked' : ''}><span><b>${esc(e.nome)}</b><small>${doc(e.cnpj)}</small></span></label>`).join('') || '<p class="vazio">Nenhuma empresa cadastrada.</p>'}</div>
    </div>`;
  const ligaEscolha = () => {
    const caixas = () => $$('.escolha-lista input', $('#dlg'));
    const conta = () => { $('#eCont').textContent = `${caixas().filter((c) => c.checked).length} marcada(s)`; };
    $('#eBusca').addEventListener('input', () => { const q = $('#eBusca').value.trim().toLowerCase().replace(/[./-]/g, ''); $$('.escolha-lista label', $('#dlg')).forEach((l) => { l.hidden = !!q && !l.dataset.txt.replace(/[./-]/g, '').includes(q); }); });
    $('#eTodas').addEventListener('click', () => { const vis = caixas().filter((c) => !c.closest('label').hidden); const todas = vis.every((c) => c.checked); vis.forEach((c) => { c.checked = !todas; }); conta(); });
    caixas().forEach((c) => c.addEventListener('change', conta));
    conta();
  };
  const marcadas = () => $$('.escolha-lista input', $('#dlg')).filter((c) => c.checked).map((c) => c.value);
  const campos = (m = {}) => `
    <label class="campo"><span>Nome</span><input id="mNome" value="${esc(m.nome || '')}" maxlength="120"></label>
    ${m.id ? '' : '<label class="campo"><span>E-mail</span><input id="mEmail" type="email" maxlength="160"></label>'}
    <label class="campo"><span>Função</span><select id="mPapel"><option value="equipe">Funcionário (só as empresas dele)</option><option value="dono" ${m.papel === 'dono' ? 'selected' : ''}>Responsável (vê tudo)</option></select></label>
    ${m.id && m.papel === 'equipe' ? `<label class="check-salvar"><input type="checkbox" id="mPrivada" ${m.carteiraPrivada ? 'checked' : ''}> Carteira privada: as empresas que ${esc(m.nome)} cadastrar ficam só com ele (não aparecem para você)</label>` : ''}
    ${m.id ? '' : `<div id="mCarteira"><span class="rotulo">Empresas que vai cuidar</span>${escolhaEmpresas()}</div>`}`;

  $('#novoMembro').addEventListener('click', async () => {
    const p = dialogo({ titulo: 'Adicionar pessoa', sub: 'O site cria uma senha provisória para o primeiro acesso.', corpo: campos(), botoes: [{ texto: 'Cancelar', valor: null }, { texto: 'Criar acesso', classe: 'primario', acao: () => api('/equipe', { body: { nome: $('#mNome').value, email: $('#mEmail').value, papel: $('#mPapel').value, empresas: $('#mPapel').value === 'equipe' ? marcadas() : [] } }) }] });
    ligaEscolha();
    $('#mPapel').addEventListener('change', () => { $('#mCarteira').hidden = $('#mPapel').value !== 'equipe'; });
    const r = await p;
    if (r) { await mostraSenhaProvisoria(r.membro, r.senhaProvisoria); telaEquipe(); }
  });
  $$('[data-acao]', el).forEach((b) => b.addEventListener('click', async () => {
    const m = equipe.find((x) => x.id === b.closest('tr').dataset.id);
    if (b.dataset.acao === 'carteira') {
      const p = dialogo({ titulo: `Empresas de ${esc(m.nome)}`, sub: 'Marque as empresas que essa pessoa cuida. Ela só vê essas no painel.', corpo: `${escolhaEmpresas(m.empresas)}<label class="check-salvar" style="margin-top:12px"><input type="checkbox" id="ePrivar"> Passar as marcadas só para ${esc(m.nome)} (somem do seu painel)</label>`, botoes: [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'primario', acao: () => api(`/equipe/${m.id}`, { body: { empresas: marcadas(), ...($('#ePrivar').checked ? { privadas: marcadas() } : {}) } }) }] });
      ligaEscolha();
      const r = await p;
      if (r) { aviso(`${esc(m.nome)} agora cuida de ${r.membro.empresas.length} empresa(s).`); telaEquipe(); }
    } else if (b.dataset.acao === 'editar') {
      const r = await dialogo({ titulo: `Editar ${esc(m.nome)}`, sub: esc(m.email), corpo: campos(m), botoes: [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'primario', acao: () => api(`/equipe/${m.id}`, { body: { nome: $('#mNome').value, papel: $('#mPapel').value, ...($('#mPrivada') ? { carteiraPrivada: $('#mPrivada').checked } : {}) } }) }] });
      if (r) { aviso('Alterações salvas.'); telaEquipe(); }
    } else if (b.dataset.acao === 'senha') {
      const r = await dialogo({ titulo: 'Gerar nova senha?', sub: `${esc(m.nome)} sai do painel e entra de novo com a senha provisória.`, botoes: [{ texto: 'Cancelar', valor: null }, { texto: 'Gerar senha', classe: 'primario', acao: () => api(`/equipe/${m.id}/senha`, { method: 'POST' }) }] });
      if (r) { await mostraSenhaProvisoria(r.membro, r.senhaProvisoria); telaEquipe(); }
    } else {
      try { await api(`/equipe/${m.id}`, { body: { ativo: !m.ativo } }); aviso(m.ativo ? `${esc(m.nome)} não entra mais no painel.` : `${esc(m.nome)} pode entrar de novo.`); telaEquipe(); } catch (err) { aviso(esc(err.message), 'erro'); }
    }
  }));
}

function telaConta() {
  const u = EU.usuario;
  $('#conteudo').innerHTML = `
    <div class="cab"><div><h1>Minha conta</h1><p>${esc(u.nome)} · ${esc(u.email)} · ${PAPEL[u.papel] || ''}</p></div></div>
    ${u.trocarSenha ? '<p class="msg atencao" style="margin:0 0 16px">Você entrou com uma senha provisória. Crie a sua senha para continuar usando o painel.</p>' : ''}
    <div class="grade-2"><form class="card" id="formSenha">
      <h2>Trocar senha</h2>
      <label class="campo"><span>Senha atual</span><input type="password" id="sAtual" autocomplete="current-password" required></label>
      <label class="campo"><span>Nova senha (mínimo 8 caracteres)</span><input type="password" id="sNova" autocomplete="new-password" minlength="8" required></label>
      <label class="campo"><span>Repita a nova senha</span><input type="password" id="sNova2" autocomplete="new-password" minlength="8" required></label>
      <button class="btn primario">Salvar senha</button>
      <p id="sMsg" class="msg erro" hidden></p>
    </form></div>`;
  $('#formSenha').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const erro = (t) => { $('#sMsg').textContent = t; $('#sMsg').hidden = !t; };
    if ($('#sNova').value !== $('#sNova2').value) return erro('As duas senhas novas não são iguais.');
    try {
      await api('/equipe-minha-senha', { body: { atual: $('#sAtual').value, nova: $('#sNova').value } });
      EU.usuario.trocarSenha = false;
      aviso('Senha trocada.');
      location.hash = '#/inicio';
    } catch (err) { erro(err.message); }
  });
}

// ----- PGDAS-D e DAS -----
// Um botão por mês, no passo certo: sem movimento -> declarar; com valor -> gerar guia; guia enviada -> marcar paga
const PORTAL_PGDAS = 'https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/pgdasd2018.app/';
const zerado = (m) => !(m.das ? m.das.valor : m.valor);
function situacaoDas(m) {
  if (m.status === 'paga') return ['ok', 'Paga'];
  if (m.status === 'entregue') return ['ok', 'Entregue sem movimento'];
  if (m.status === 'das_disponivel') return ['info', 'Guia com o cliente'];
  if (m.semDados) return ['neutro', 'Sem notas no sistema'];
  return zerado(m) ? ['atencao', 'Declarar sem movimento'] : ['atencao', 'Gerar guia'];
}
// Coluna "Declarado na Receita" (resultado da conferência pelo Integra Contador)
function celulaDeclarado(m) {
  const c = m.conferencia;
  if (!c) return '<span class="suave">—</span>';
  const v = c.receitaDeclarada != null ? brl(c.receitaDeclarada) : '';
  const extra = `${c.retificada ? ' · retificada' : ''}${c.dasPago ? ' · DAS pago' : ''}${c.malha ? ' · em malha' : ''}`;
  if (c.situacao === 'ok') return `<span class="chip ok">${v || 'Declarado'}</span><br><small>confere${extra}</small>`;
  if (c.situacao === 'divergente') return `<span class="chip erro">${v}</span><br><small style="color:var(--erro)">diferença ${brl(c.diferenca)}${extra}</small>`;
  if (c.situacao === 'nao_declarada') return '<span class="chip erro">Não declarado</span><br><small style="color:var(--erro)">tem notas no mês</small>';
  if (c.situacao === 'sem_declaracao') return '<span class="chip neutro">Não declarado</span>';
  return `<span class="chip atencao">Declarado</span><br><small>valor não lido${extra}</small>`;
}

async function conferirEmpresa(e) {
  const r = await api(`/escritorio/empresas/${e.id}/conferir`, { method: 'POST' });
  aviso(r.problemas ? `${r.problemas} mês(es) com diferença entre o PGDAS-D e as notas.` : 'Tudo confere com a Receita.', r.problemas ? 'erro' : 'ok');
  return r;
}

function abaDas(d) {
  const e = d.empresa;
  if (!d.apuracao) { $('#abaCorpo').innerHTML = `<div class="card vazio">${e.regime === 'MEI' ? 'Empresa MEI: o DAS-MEI é fixo e não passa pelo PGDAS-D.' : 'Esta empresa não está no Simples Nacional.'}</div>`; return; }
  const meses = d.apuracao.meses;
  const hoje = new Date().toISOString().slice(0, 10);
  const pendentes = meses.filter((m) => ['calculada', 'aprovada'].includes(m.status) && !m.semDados);
  const aPagar = meses.filter((m) => m.status === 'das_disponivel').reduce((t, m) => t + (m.das ? m.das.valor : 0), 0);
  const prox = meses[0];
  const divergentes = meses.filter((m) => m.conferencia && ['divergente', 'nao_declarada'].includes(m.conferencia.situacao));
  const ultimaConf = meses.map((m) => m.conferencia && m.conferencia.em).filter(Boolean).sort().pop();
  $('#abaCorpo').innerHTML = `
    <div class="kpis">
      <div class="kpi"><span>Mês a declarar</span><b>${comp(prox.competencia)}</b><small>${situacaoDas(prox)[1]}</small></div>
      <div class="kpi"><span>Faturamento</span><b>${brl(prox.receita)}</b><small>${prox.notas.length} nota(s) no mês</small></div>
      <div class="kpi"><span>DAS do mês</span><b>${brl(prox.das ? prox.das.valor : prox.valor)}</b><small>vence ${dataIso((prox.das && prox.das.vencimento) || prox.vencimento)}</small></div>
      <div class="kpi"><span>Pendências</span><b>${pendentes.length}</b><small>${aPagar ? `${brl(aPagar)} em guias a pagar` : 'mês(es) para declarar'}</small></div>
    </div>
    ${INTEGRA.ativo ? `<div class="faixa ${divergentes.length ? 'atencao' : 'info'}">${icone('raio')}<span>${divergentes.length ? `<b>${divergentes.length} mês(es) com o PGDAS-D diferente das notas:</b> ${divergentes.map((m) => comp(m.competencia)).join(', ')}. Retifique e depois puxe a guia.` : (ultimaConf ? `Conferido com a Receita em ${new Date(ultimaConf).toLocaleString('pt-BR')}.` : '<b>Confira com a Receita</b> o que foi declarado no PGDAS-D em cada mês.')}</span><button class="btn pequeno" id="btnConferir">Conferir com a Receita</button></div>` : ''}
    <div class="card sem-pad"><table class="tabela"><thead><tr><th>Mês</th><th class="num">Faturamento (notas)</th><th>Declarado na Receita</th><th class="num">DAS</th><th>Vencimento</th><th>Situação</th><th></th></tr></thead><tbody>
    ${meses.map((m) => {
      const venc = (m.das && m.das.vencimento) || m.vencimento;
      const [cls, txt] = situacaoDas(m);
      const atrasado = !['paga', 'entregue'].includes(m.status) && !zerado(m) && venc < hoje;
      const calc = m.partes.map((p) => `${p.rotulo}: Anexo ${p.anexo} · ${pct(p.aliquota)}`).join(' | ');
      let acao = '';
      if (['calculada', 'aprovada'].includes(m.status)) acao = zerado(m) ? `<button class="btn pequeno primario" data-apu="zerada" data-c="${m.competencia}">Declarar sem movimento</button>` : (INTEGRA.ativo ? `<button class="btn pequeno ouro" data-apu="puxar" data-c="${m.competencia}">${icone('raio')} Puxar guia</button>` : `<button class="btn pequeno ouro" data-apu="guia" data-c="${m.competencia}">Gerar guia</button>`);
      if (m.status === 'das_disponivel') acao = (INTEGRA.ativo && venc < hoje ? `<button class="btn pequeno" data-apu="puxar" data-c="${m.competencia}">Atualizar guia vencida</button><br>` : '') + `${m.das && m.das.pdf ? `<a class="lnk" href="${esc(m.das.pdf)}" target="_blank" rel="noopener">${icone('pdf')} Ver guia</a> ` : ''}<button class="btn pequeno" data-apu="pago" data-c="${m.competencia}">Marcar paga</button>`;
      if (['paga', 'entregue'].includes(m.status)) acao = `<span class="suave">${icone('check')}</span>`;
      return `<tr title="${esc(calc)}">
        <td><b>${comp(m.competencia)}</b>${m.avisos.length ? `<br><small style="color:var(--atencao)" title="${esc(m.avisos.join(' '))}">⚠ conferir</small>` : ''}</td>
        <td class="num">${brl(m.receita)}<br><small>${m.notas.length} nota(s)${m.ajuste && m.ajuste.extra ? ' + ajuste' : ''}</small></td>
        <td>${celulaDeclarado(m)}</td>
        <td class="num"><b>${brl(m.das ? m.das.valor : m.valor)}</b></td>
        <td style="${atrasado ? 'color:var(--erro);font-weight:700' : ''}">${dataIso(venc)}${atrasado ? '<br><small>vencido</small>' : ''}</td>
        <td><span class="chip ${cls}">${txt}</span></td>
        <td class="acoes">${acao}${['calculada', 'aprovada'].includes(m.status) ? `<br><button class="lnk" data-apu="ajuste" data-c="${m.competencia}" style="margin-top:6px">Ajustar faturamento</button>` : ''}</td>
      </tr>`;
    }).join('')}
    </tbody></table></div>
    <p class="suave" style="font-size:.85rem;margin-top:12px">${INTEGRA.ativo ? 'Puxar guia: o site busca o DAS na Receita (vencido já sai com multa e juros até hoje) e envia ao cliente.' : 'Quando o Integra Contador estiver ligado, aparece o botão "Puxar guia": o site busca o DAS na Receita sozinho. Até lá, use "Gerar guia" e anexe o PDF.'}</p>`;
  if ($('#btnConferir')) $('#btnConferir').addEventListener('click', async (ev) => {
    ev.target.disabled = true; ev.target.textContent = 'Consultando a Receita…';
    try { await conferirEmpresa(e); } catch (err) { aviso(esc(err.message), 'erro'); }
    telaEmpresa(e.id, 'das');
  });
  $$('[data-apu]').forEach((b) => b.addEventListener('click', async () => {
    const m = meses.find((x) => x.competencia === b.dataset.c);
    const base = `/apuracoes/${e.id}/${m.competencia}`;
    try {
      if (b.dataset.apu === 'pago') { await api(base + '/pago', { body: {} }); aviso('DAS marcado como pago.'); }
      if (b.dataset.apu === 'conferir') { await conferirEmpresa(e); }
      if (b.dataset.apu === 'puxar') { b.disabled = true; b.textContent = 'Buscando na Receita…'; await puxaGuia(e, m.competencia); }
      if (b.dataset.apu === 'zerada') {
        const ok = await dialogo({ titulo: `Declarar ${comp(m.competencia)} sem movimento`, sub: 'Mês sem faturamento: não há guia para pagar.',
          corpo: `<p style="margin:0 0 12px">Transmita o PGDAS-D de <b>${comp(m.competencia)}</b> com receita <b>R$ 0,00</b> e marque aqui como entregue.</p><a class="btn" href="${PORTAL_PGDAS}" target="_blank" rel="noopener">Abrir o PGDAS-D ${icone('seta')}</a>`,
          botoes: [{ texto: 'Voltar', valor: null }, { texto: 'Marcar como entregue', classe: 'primario', acao: async () => api(base + '/zerada', { method: 'POST' }) }] });
        if (ok) aviso(`${comp(m.competencia)} entregue sem movimento.`);
      }
      if (b.dataset.apu === 'ajuste') {
        const ok = await dialogo({ titulo: `Ajustar ${comp(m.competencia)}`, sub: 'Para faturamento que não passou pelo sistema ou RBT12 diferente.',
          corpo: `<label class="campo"><span>Faturamento a somar (R$)</span><input id="aExtra" placeholder="0,00"></label>
            <div class="form-2"><label class="campo"><span>RBT12 correto</span><input id="aRbt" placeholder="vazio = calculado"></label>
            <label class="campo"><span>Anexo dos serviços</span><select id="aAnexo"><option value="">Manter</option><option>III</option><option>IV</option><option>V</option></select></label></div>`,
          botoes: [{ texto: 'Cancelar', valor: null }, { texto: 'Recalcular', classe: 'primario', acao: async (dl) => api(base + '/ajuste', { body: { extra: { servicos: $('#aExtra', dl).value }, rbt12: $('#aRbt', dl).value, anexos: $('#aAnexo', dl).value ? { servicos: $('#aAnexo', dl).value } : {} } }) }] });
        if (ok) aviso('Faturamento ajustado e DAS recalculado.');
      }
      if (b.dataset.apu === 'guia') {
        const venc = (m.das && m.das.vencimento) || m.vencimento;
        const ok = await dialogo({ titulo: `Gerar guia · ${comp(m.competencia)}`, sub: 'Confira, transmita no PGDAS-D e anexe a guia. O cliente recebe na hora.',
          corpo: `<dl class="confere" style="margin-bottom:16px"><dt>Faturamento</dt><dd><b>${brl(m.receita)}</b> <small>(${m.notas.length} nota(s))</small></dd>
              <dt>RBT12</dt><dd>${brl(m.rbt12)}</dd><dt>Cálculo</dt><dd><small>${esc(m.partes.map((p) => `${p.rotulo}: Anexo ${p.anexo} · ${pct(p.aliquota)}`).join(' | ') || '—')}</small></dd>
              <dt>DAS</dt><dd class="valor">${brl(m.valor)}</dd></dl>
            <a class="btn" href="${PORTAL_PGDAS}" target="_blank" rel="noopener" style="margin-bottom:16px">1. Abrir o PGDAS-D ${icone('seta')}</a>
            <label class="campo"><span>2. PDF da guia (DAS)</span><input type="file" id="gArq" accept="application/pdf,.pdf"></label>
            <div class="form-2"><label class="campo"><span>Valor da guia</span><input id="gValor" value="${Number(m.valor).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}"></label>
            <label class="campo"><span>Vencimento</span><input id="gVenc" type="date" value="${esc(venc || '')}"></label></div>
            <label class="campo"><span>Código de barras <small>(opcional)</small></span><input id="gLinha" placeholder="Para o cliente copiar e pagar"></label>`,
          botoes: [{ texto: 'Cancelar', valor: null }, { texto: 'Enviar guia ao cliente', classe: 'ouro', acao: async (dl) => {
            const arq = $('#gArq', dl).files[0];
            if (!arq && !$('#gLinha', dl).value.trim()) throw new Error('Anexe o PDF da guia ou informe o código de barras.');
            const pdfArquivo = arq ? await new Promise((ok2) => { const fr = new FileReader(); fr.onload = () => ok2(String(fr.result).split(',')[1]); fr.readAsDataURL(arq); }) : undefined;
            return api(base + '/das', { body: { pdfArquivo, linhaDigitavel: $('#gLinha', dl).value, valor: $('#gValor', dl).value, vencimento: $('#gVenc', dl).value } });
          } }] });
        if (ok) aviso('Guia enviada ao cliente.');
      }
    } catch (err) { aviso(esc(err.message), 'erro'); }
    telaEmpresa(e.id, 'das');
  }));
}

// ----- Configuração -----
function abaConfig(d) {
  const e = d.empresa;
  const f = e.fiscal || {};
  const t = e.ultimoTeste;
  $('#abaCorpo').innerHTML = `
    <div class="grade-2">
      <form class="card" id="formFiscal">
        <h2>Emissão de nota fiscal</h2>
        <div class="segmentos">
          <label><input type="radio" name="emissao" value="desligada" ${e.emissao === 'desligada' ? 'checked' : ''}><b>Manual</b><small>Pedido vai para a fila da equipe</small></label>
          <label><input type="radio" name="emissao" value="homologacao" ${e.emissao === 'homologacao' ? 'checked' : ''}><b>Teste</b><small>Homologação, sem valor fiscal</small></label>
          <label><input type="radio" name="emissao" value="producao" ${e.emissao === 'producao' ? 'checked' : ''}><b>Automática</b><small>Sai na hora pela Receita</small></label>
        </div>
        <div class="form-2">
          <label class="campo"><span>Município (código IBGE)</span><input id="fMun" maxlength="7" value="${esc(f.codigoMunicipio || '')}" placeholder="Ex.: 3534401"></label>
          <label class="campo"><span>Código do serviço (nacional)</span><input id="fServ" maxlength="60" list="listaServ" value="${esc(f.codigoServico || '')}" placeholder="${f.codigoServico ? '' : 'Só se a empresa prestar serviço'}" autocomplete="off"><datalist id="listaServ"></datalist>${f.codigoServico ? '' : '<small class="suave">Atividade de comércio não tem código de serviço: as vendas saem por NF-e/NFC-e. Deixe em branco se a empresa não presta serviço.</small>'}</label>
          <label class="campo"><span>Série da DPS</span><input id="fSerie" value="${esc(f.serieDps || 900)}"></label>
          <label class="campo"><span>Próximo número</span><input id="fNum" value="${esc(e.proximoDps || 1)}"></label>
          ${e.regime === 'Simples Nacional' || e.regime === 'MEI' ? `<label class="campo"><span>Alíquota do Simples (%)</span><input id="fAliq" value="${esc(String(f.aliquotaSN || 6).replace('.', ','))}"></label>` : `
          <label class="campo"><span>Tributos federais aprox. (%)</span><input id="fFed" value="${esc(String(f.pTribFed != null ? f.pTribFed : 11.33).replace('.', ','))}" title="IRPJ + CSLL + PIS + COFINS sobre o serviço"></label>
          <label class="campo"><span>ISS aprox. (%)</span><input id="fIss" value="${esc(String(f.pTribMun != null ? f.pTribMun : 5).replace('.', ','))}"></label>`}
        </div>
        <p id="descServ" class="suave" style="font-size:.82rem;margin:-6px 0 14px"></p>
        <div class="reforma-box">
          <b>Avisos ao cliente pelo WhatsApp</b>
          <div class="form-2">
            <label class="campo"><span>WhatsApp do cliente (DDD + número)</span><input id="fWhats" inputmode="numeric" value="${esc(f.whatsapp || e.telefone || '')}" placeholder="(11) 99999-9999"></label>
            <label class="campo"><span>Enviar avisos</span><select id="fAvisos"><option value="1">Sim: guias, notas e lembretes</option><option value="0" ${f.avisosWhatsapp === false ? 'selected' : ''}>Não enviar</option></select></label>
          </div>
        </div>
        ${e.regime === 'Simples Nacional' ? `<div class="reforma-box">
          <b>Rotina do dia 05 (PGDAS-D, DAS e DCTFWeb)</b>
          <div class="form-2">
            <label class="campo"><span>Fazer sozinho todo mês</span><select id="fAuto"><option value="1">Sim: declara, emite e manda ao cliente</option><option value="0" ${f.automatico === false ? 'selected' : ''}>Não: o escritório faz</option></select></label>
            <label class="campo"><span>Vendas de mercadorias no PGDAS-D</span><select id="fMerc">
              <option value="">Conferir antes de declarar</option>
              ${[[1, 'Revenda sem ST'], [2, 'Revenda com ST / monofásico'], [4, 'Fabricação própria sem ST'], [5, 'Fabricação própria com ST']].map(([v, t]) => `<option value="${v}" ${Number(f.pgdasMercadorias) === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
            <label class="campo"><span>Notas de serviço sem a informação de ISS retido</span><select id="fServPad"><option value="">Conferir antes de declarar</option><option value="proprio" ${f.pgdasServicos === 'proprio' ? 'selected' : ''}>Sem retenção, ISS no município da empresa</option></select></label>
          </div>
          <small class="suave">A Receita calcula o imposto antes: só transmite se bater com a apuração do site. O que não bater fica para conferir.</small>
        </div>` : ''}
        <div class="reforma-box">
          <b>Reforma tributária (IBS/CBS na nota)</b>
          <div class="form-2">
            <label class="campo"><span>Enviar o grupo IBS/CBS</span><select id="fIbs">
              <option value="auto" ${(f.ibscbs || 'auto') === 'auto' ? 'selected' : ''}>Automático (fora do Simples já; Simples a partir de 2027)</option>
              <option value="sempre" ${f.ibscbs === 'sempre' ? 'selected' : ''}>Sempre</option>
              <option value="nunca" ${f.ibscbs === 'nunca' ? 'selected' : ''}>Não enviar</option></select></label>
            <label class="campo"><span>Tipo de operação (cIndOp)</span><select id="fIndOp"><option value="">Automático pelo serviço</option>${Object.entries(INDOP).map(([c, t]) => `<option value="${c}" ${f.cIndOp === c ? 'selected' : ''}>${c} · ${esc(t)}</option>`).join('')}</select></label>
            <label class="campo"><span>NBS do serviço</span><select id="fNbs" data-atual="${esc(f.codigoNbs || '')}"><option value="">Automático (1º da lista oficial)</option></select></label>
            <label class="campo"><span>Classificação (cClassTrib)</span><select id="fClass" data-atual="${esc(f.cClassTrib || '')}"><option value="000001">000001 · Tributação integral (padrão)</option></select></label>
          </div>
          <small class="suave" id="indOpAuto"></small>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn primario">Salvar</button><button type="button" class="btn" id="btnPreencher">${icone('raio')} Preencher pelo CNPJ</button>${e.emissao === 'homologacao' ? '<button type="button" class="btn" id="btnTeste">Testar emissão (R$ 1,00)</button>' : ''}</div>
        ${t ? `<p class="msg ${t.status === 'emitida' ? 'ok' : 'erro'}">Último teste (${new Date(t.enviadaEm).toLocaleString('pt-BR')}): ${t.status === 'emitida' ? `nota ${esc(t.numero)} gerada${t.pdf ? ` · <a href="${esc(t.pdf)}" target="_blank" rel="noopener">ver PDF</a>` : ''}` : esc(t.erro || t.status)}</p>` : ''}
      </form>
      <div>
        <div class="card">
          <h2>Certificado digital A1</h2>
          ${e.certificado.ativo ? `<div class="linha-info"><span class="suave">Titular</span><b>${esc(e.certificado.titular || e.nome)}</b></div><div class="linha-info"><span class="suave">Válido até</span><b>${data(e.certificado.validoAte)}</b></div><div class="linha-info"><span class="suave">Uso</span><span>Consultar e emitir notas</span></div>`
            : '<p class="msg atencao">Sem certificado: a empresa não emite nota automática nem tem as notas baixadas.</p>'}
          <div style="margin-top:14px"><button class="btn" id="btnCert">${icone('chave')} ${e.certificado.ativo ? 'Trocar certificado' : 'Conectar certificado'}</button></div>
        </div>
        <div class="card">
          <h2>Dados da empresa</h2>
          <div class="linha-info"><span class="suave">CNPJ</span><b>${doc(e.cnpj)}</b></div>
          <div class="linha-info"><span class="suave">Regime</span><span>${esc(e.regime)}</span></div>
          <div class="linha-info"><span class="suave">Município</span><span>${esc(e.municipio || '—')}/${esc(e.uf || '')}</span></div>
          <div class="linha-info"><span class="suave">Contato</span><span>${esc(e.telefone || e.email || '—')}</span></div>
          <div class="linha-info"><span class="suave">Tela do app</span>
            <select id="selRamo" aria-label="Ramo da empresa no app do cliente">
              <option value="">Automático pelo CNAE${e.ramo && e.ramo.origem !== 'escritorio' ? ` (${esc(RAMO_TXT[e.ramo.ramo])})` : ''}</option>
              ${Object.entries(RAMO_TXT).map(([k, v]) => `<option value="${k}" ${e.ramo && e.ramo.origem === 'escritorio' && e.ramo.ramo === k ? 'selected' : ''}>${v}</option>`).join('')}
            </select></div>
        </div>
      </div>
    </div>`;
  $('#selRamo').addEventListener('change', async (ev) => {
    try { const r = await api(`/escritorio/empresas/${e.id}/ramo`, { body: { ramo: ev.target.value } }); e.ramo = r; aviso(`Tela do app: ${RAMO_TXT[r.ramo]}${r.origem === 'escritorio' ? '' : ' (pelo CNAE)'}.`); } catch (err) { aviso(err.message, 'erro'); }
  });
  $('#formFiscal').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const emissao = $('input[name=emissao]:checked').value;
    if (emissao === 'producao' && e.emissao !== 'producao' && !(t && t.status === 'emitida')) {
      const seguir = await dialogo({ titulo: 'Ligar emissão automática?', sub: 'As próximas notas desta empresa sairão com valor fiscal, direto pela Receita.', corpo: '<p class="msg atencao" style="margin:0">Esta empresa ainda não tem um teste de emissão que deu certo. Recomendo testar antes.</p>', botoes: [{ texto: 'Voltar', valor: false }, { texto: 'Ligar mesmo assim', classe: 'primario', valor: true }] });
      if (!seguir) return;
    }
    try {
      await api(`/assinantes/${e.id}/fiscal`, { body: { codigoMunicipio: $('#fMun').value, codigoServico: $('#fServ').value.replace(/\D/g, '').slice(0, 6), serieDps: $('#fSerie').value, proximoDps: $('#fNum').value, aliquotaSN: $('#fAliq') ? $('#fAliq').value : undefined, pTribFed: $('#fFed') ? $('#fFed').value : undefined, pTribMun: $('#fIss') ? $('#fIss').value : undefined, ibscbs: $('#fIbs').value, cIndOp: $('#fIndOp').value, codigoNbs: $('#fNbs').value, cClassTrib: $('#fClass').value, whatsapp: $('#fWhats').value, avisosWhatsapp: $('#fAvisos').value === '1', emissao, ...($('#fAuto') ? { automatico: $('#fAuto').value === '1', pgdasMercadorias: $('#fMerc').value, pgdasServicos: $('#fServPad').value } : {}) } });
      aviso('Configuração salva.'); telaEmpresa(e.id, 'config');
    } catch (err) { aviso(esc(err.message), 'erro'); }
  });
  // Código do serviço: busca na lista oficial e mostra a descrição do código escolhido
  const mostraServico = async () => {
    const c = $('#fServ').value.replace(/\D/g, '').slice(0, 6);
    if (c.length === 6) {
      api('/escritorio/rtc/' + c).then((r) => {
        $('#indOpAuto').textContent = `Automático para este serviço: cIndOp ${r.indOp}${INDOP[r.indOp] ? ` · ${INDOP[r.indOp]}` : ''}. A Receita calcula os valores de IBS e CBS.`;
        const nbsAtual = $('#fNbs').dataset.atual;
        $('#fNbs').innerHTML = `<option value="">Automático (${r.nbs[0] ? r.nbs[0].codigo.replace(/^(\d)(\d{4})(\d{2})(\d{2})$/, '$1.$2.$3.$4') : 'sem NBS'})</option>${r.nbs.map((n) => `<option value="${n.codigo}" ${n.codigo === nbsAtual ? 'selected' : ''}>${n.codigo.replace(/^(\d)(\d{4})(\d{2})(\d{2})$/, '$1.$2.$3.$4')} · ${esc(n.descricao.slice(0, 70))}</option>`).join('')}`;
        const clAtual = $('#fClass').dataset.atual;
        const sug = r.cClassTribSugerido;
        $('#fClass').innerHTML = `<option value="000001">000001 · Tributação integral (padrão)</option>${sug && sug !== '000001' ? `<option value="${sug}" ${clAtual === sug ? 'selected' : ''}>${sug} · Sugerido pela tabela da Receita (confira a LC 214)</option>` : ''}${clAtual && clAtual !== sug && clAtual !== '000001' ? `<option value="${clAtual}" selected>${clAtual}</option>` : ''}`;
      }).catch(() => {});
    } else $('#indOpAuto').textContent = '';
    if (c.length !== 6) { $('#descServ').textContent = ''; return; }
    try { const { servicos } = await api('/escritorio/servicos?q=' + c); const s = servicos.find((x) => x.codigo === c); $('#descServ').textContent = s ? `${s.item} · ${s.descricao}` : 'Código não encontrado na lista nacional.'; } catch { /* ok */ }
  };
  let tServ;
  $('#fServ').addEventListener('input', () => {
    clearTimeout(tServ);
    tServ = setTimeout(async () => {
      const q = $('#fServ').value.trim();
      if (/^\d{6}\b/.test(q)) { $('#fServ').value = q.slice(0, 6); mostraServico(); return; }
      if (q.length < 3) return;
      const { servicos } = await api('/escritorio/servicos?q=' + encodeURIComponent(q));
      $('#listaServ').innerHTML = servicos.map((s) => `<option value="${s.codigo} - ${esc(s.descricao.slice(0, 90))}">`).join('');
    }, 250);
  });
  mostraServico();
  $('#btnPreencher').addEventListener('click', async (ev) => {
    ev.target.disabled = true;
    try {
      const r = await api(`/escritorio/empresas/${e.id}/preencher`, { method: 'POST' });
      $('#fMun').value = r.fiscal.codigoMunicipio || ''; $('#fServ').value = r.fiscal.codigoServico || ''; if ($('#fAliq')) $('#fAliq').value = String(r.fiscal.aliquotaSN || '').replace('.', ',');
      mostraServico();
      aviso(r.servico ? `Preenchido pelo CNAE ${esc(r.cnae)} (${esc(r.atividade.slice(0, 60))}). Confira e salve.` : `Município e alíquota preenchidos. O CNAE ${esc(r.cnae)} não tem código sugerido: busque o serviço na lista.`, r.servico ? 'ok' : 'erro');
    } catch (err) { aviso(esc(err.message), 'erro'); }
    ev.target.disabled = false;
  });
  if ($('#btnTeste')) $('#btnTeste').addEventListener('click', async (ev) => {
    ev.target.disabled = true; ev.target.textContent = 'Enviando para a Receita…';
    try { const { nota } = await api(`/assinantes/${e.id}/nota-teste`, { body: {} }); aviso(nota.status === 'emitida' ? `Teste aprovado: nota ${esc(nota.numero || '')} gerada na homologação.` : `Recusada: ${esc(nota.erro || nota.status)}`, nota.status === 'emitida' ? 'ok' : 'erro'); } catch (err) { aviso(esc(err.message), 'erro'); }
    telaEmpresa(e.id, 'config');
  });
  $('#btnCert').addEventListener('click', async () => {
    const ok = await dialogo({ titulo: 'Certificado digital A1', sub: esc(e.nome),
      corpo: `<label class="campo"><span>Arquivo (.pfx ou .p12)</span><input type="file" id="cArq" accept=".pfx,.p12"></label>
        <label class="campo"><span>Senha do certificado</span><input type="password" id="cSenha" autocomplete="off"></label>
        <label style="display:flex;gap:8px;font-size:.88rem"><input type="checkbox" id="cOk" style="width:auto"> Tenho autorização do cliente para usar este certificado somente para consultar e emitir as notas fiscais da empresa.</label>`,
      botoes: [{ texto: 'Cancelar', valor: null }, { texto: 'Conectar', classe: 'primario', acao: async (dl) => {
        const arq = $('#cArq', dl).files[0];
        if (!arq) throw new Error('Escolha o arquivo do certificado.');
        const b64 = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1]); fr.readAsDataURL(arq); });
        return api(`/assinantes/${e.id}/certificado`, { body: { pfx: b64, senha: $('#cSenha', dl).value, autorizo: $('#cOk', dl).checked } });
      } }] });
    if (ok) { aviso('Certificado conectado.'); telaEmpresa(e.id, 'config'); }
  });
}

// ---------- Pedidos de nota (fila da equipe) ----------
async function telaPedidos() {
  const el = $('#conteudo');
  el.innerHTML = '<p class="vazio">Carregando…</p>';
  const { notas } = await api('/notas');
  const lista = notas.filter((n) => ['fila', 'erro'].includes(n.status));
  el.innerHTML = `
    <div class="cab"><div><h1>Pedidos de nota</h1><p>Notas que precisam da equipe: empresas com emissão manual ou recusadas pela Receita.</p></div></div>
    <div class="card sem-pad"><table class="tabela"><thead><tr><th>Pedido</th><th>Prestador</th><th>Tomador</th><th class="num">Valor</th><th>Situação</th><th></th></tr></thead><tbody>
    ${lista.length ? lista.map((n) => `<tr>
      <td>${new Date(n.enviadaEm).toLocaleString('pt-BR')}</td>
      <td><b>${esc(n.prestador ? n.prestador.nome : '')}</b><br><small>${doc(n.prestador ? n.prestador.cnpj : '')}</small></td>
      <td><b>${esc(n.tomador.nome)}</b><br><small title="${esc(n.descricao)}">${esc(n.descricao.slice(0, 50))}</small></td>
      <td class="num"><b>${brl(n.valor)}</b></td>
      <td>${n.status === 'erro' ? `<span class="chip erro">Recusada</span><br><small style="color:var(--erro)">${esc((n.erro || '').slice(0, 80))}</small>` : '<span class="chip atencao">Aguardando</span>'}</td>
      <td class="acoes"><button class="btn pequeno" data-copiar="${n.id}">Copiar dados</button><a class="btn pequeno" href="https://www.nfse.gov.br/EmissorNacional" target="_blank" rel="noopener">Emissor Nacional</a><button class="btn pequeno primario" data-anexar="${n.id}">Marcar emitida</button></td>
    </tr>`).join('') : '<tr><td colspan="6" class="vazio">Nenhum pedido aguardando. 🎉</td></tr>'}
    </tbody></table></div>`;
  $$('[data-copiar]').forEach((b) => b.addEventListener('click', async () => {
    const n = lista.find((x) => x.id === b.dataset.copiar);
    const txt = [`Prestador: ${n.prestador.nome} (${doc(n.prestador.cnpj)})`, `Tomador: ${n.tomador.nome} - ${doc(n.tomador.cnpj || n.tomador.cpf)}`, `Valor: ${n.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`, `Descrição: ${n.descricao}`].join('\n');
    try { await navigator.clipboard.writeText(txt); aviso('Dados copiados.'); } catch { aviso('Não deu para copiar.', 'erro'); }
  }));
  $$('[data-anexar]').forEach((b) => b.addEventListener('click', async () => {
    const ok = await dialogo({ titulo: 'Marcar nota como emitida', sub: 'O cliente recebe o número e o PDF na Área do Cliente.',
      corpo: '<label class="campo"><span>Número da nota</span><input id="mNum"></label><label class="campo"><span>Link do PDF</span><input id="mPdf" placeholder="https://…"></label>',
      botoes: [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'primario', acao: async (dl) => api(`/notas/${b.dataset.anexar}/anexar`, { body: { numero: $('#mNum', dl).value, pdf: $('#mPdf', dl).value } }) }] });
    if (ok) { aviso('Nota marcada como emitida.'); telaPedidos(); contaPedidos(); }
  }));
}

inicia();

// ---------- Contratações pelo site (dados da empresa, sócios e documentos) ----------
async function apiContrat(caminho, { method, body } = {}) {
  const r = await fetch('/api/admin/contratacoes' + caminho, { method: method || (body ? 'PATCH' : 'GET'), headers: { 'x-admin-senha': senha, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || 'Erro inesperado');
  return j;
}
const ST_CONTRAT = { cadastro: ['Fechou · falta cadastro', 'fechou'], novo: ['Cadastro completo', 'novo'], em_analise: ['Em análise', 'analise'], aguardando_cliente: ['Aguardando cliente', 'espera'], concluido: ['Concluído', 'ok'], cancelado: ['Cancelado', 'cancel'] };
const SIT_CONTRAT = { abrir: 'Abrir empresa', trocar: 'Trocar de contador', mei: 'MEI' };
const RAMO_TXT = { transporte: 'Caminhoneiro / transporte', comercio: 'Comércio', servico: 'Prestação de serviço' };
const LOCAL_CONTRAT = { residencia: 'Na casa do sócio', comercial: 'Ponto comercial', virtual: 'Endereço fiscal/virtual', sem_ponto: 'Sem ponto fixo' };
const TIPO_CONTRAT = { servico: 'Serviço', comercio: 'Comércio', misto: 'Serviço e comércio', industria: 'Indústria' };
const fmtCpfC = (v) => String(v || '').replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
const fmtFoneC = (v) => String(v || '').replace(/^(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3');
const stC = (s) => { const [t, c] = ST_CONTRAT[s] || [s, '']; return `<span class="st-contrat ${c}">${t}</span>`; };

async function telaContratacoes(id) {
  const el = $('#conteudo');
  el.innerHTML = '<div class="vazio">Carregando…</div>';
  let dados;
  try { dados = await apiContrat(''); } catch (err) { el.innerHTML = `<div class="vazio">${esc(err.message)}</div>`; return; }
  const { pedidos, planos } = dados;
  if (id) return detalheContratacao(pedidos.find((p) => p.id === id), planos);
  el.innerHTML = `<div class="cab"><div><h1>Contratações</h1><p>Clientes que fecharam o plano pelo site. Depois de fechar, o cliente completa o cadastro com os dados da empresa e os documentos.</p></div></div>
    <div class="card" id="contratoAuto"><h2>Contrato automático</h2><p class="suave">Carregando…</p></div>
    <div class="card sem-pad"><table class="tabela"><thead><tr><th>Protocolo</th><th>Cliente</th><th>Plano</th><th>Situação</th><th>Documentos</th><th>Status</th></tr></thead><tbody>
    ${pedidos.map((p) => { const obrig = p.documentos.filter((d) => d.obrigatorio); const tem = obrig.filter((d) => p.arquivos.some((a) => a.doc === d.id)).length; return `<tr class="clicavel" data-id="${p.id}">
      <td><b>${esc(p.protocolo)}</b><br><small>${new Date(p.criadoEm).toLocaleString('pt-BR')}</small></td>
      <td>${esc(p.contato.nome)}<br><small>${esc(p.empresa.razaoSocial || p.empresa.nomes[0] || '')}</small></td>
      <td>${esc(planos[p.plano] || p.plano)}${p.aceite && p.aceite.aberturaGratis ? '<br><small>abertura grátis · carência ' + p.aceite.carenciaMeses + ' meses</small>' : ''}</td>
      <td>${SIT_CONTRAT[p.situacao] || ''}</td>
      <td>${tem}/${obrig.length} obrigatórios${p.docsDepois.length ? '<br><small>' + p.docsDepois.length + ' para depois</small>' : ''}</td>
      <td>${stC(p.status)}</td></tr>`; }).join('') || '<tr><td colspan="6" class="vazio">Nenhuma contratação ainda. Quando um cliente contratar pelo site, ela aparece aqui.</td></tr>'}
    </tbody></table></div>`;
  $$('tr[data-id]').forEach((tr) => tr.addEventListener('click', () => { location.hash = '#/contratacoes/' + tr.dataset.id; }));
  cartaoContrato();
}

// Liga a assinatura pelo site e guarda os dados do escritório que entram no contrato
async function cartaoContrato(recebido) {
  const el = $('#contratoAuto'); if (!el) return;
  let c = recebido;
  if (!c) { try { c = await apiContrat('/contrato-config'); } catch (err) { el.innerHTML = `<h2>Contrato automático</h2><p class="suave">${esc(err.message)}</p>`; return; } }
  const trava = c.gestor ? '' : 'disabled';
  const cp = (id, rot, ph, tipo = 'text') => `<label class="campo"><span>${rot}</span><input id="ct_${id}" type="${tipo}" value="${esc(c[id])}" placeholder="${ph}" ${tipo === 'number' ? 'min="1" max="28"' : ''} ${trava}></label>`;
  el.innerHTML = `<h2>Contrato automático ${c.ligado ? '<span class="st-contrat ok">Ligado</span>' : '<span class="st-contrat espera">Desligado</span>'}</h2>
    <p class="suave">${c.ligado ? 'O cliente lê o contrato completo no site e assina com um código.' : 'Enquanto estiver desligado, o cliente só aceita as condições no site e a equipe manda o contrato depois.'}</p>
    ${c.pendencias.length ? `<p class="pend">Falta para ligar: ${c.pendencias.map(esc).join('; ')}.</p>` : ''}
    <p>Ler os modelos: ${[['mei', 'MEI'], ['troca', 'Simples'], ['abertura', 'Simples com abertura grátis'], ['presumido', 'Lucro Presumido']].map(([id, t]) => `<button type="button" class="btn pequeno" data-modelo="${id}">${icone('pdf')} ${t}</button>`).join(' ')}</p>
    <form id="formContrato"><div class="grade-2"><div>${cp('crc', 'CRC do escritório', 'Ex.: 2SP000000/O-0')}${cp('responsavel', 'Responsável técnico', 'Nome completo')}</div><div>${cp('crcResponsavel', 'CRC do responsável', 'Ex.: 1SP000000/O-0')}${cp('diaVencimento', 'Dia do vencimento', '10', 'number')}</div></div>
      <p><label><input type="checkbox" style="width:auto;margin-right:8px" id="ct_revisado" ${c.revisado ? 'checked' : ''} ${trava}> Um advogado revisou os modelos</label></p>
      <p><label><input type="checkbox" style="width:auto;margin-right:8px" id="ct_ativo" ${c.ativo ? 'checked' : ''} ${trava}> Ligar a assinatura pelo site</label></p>
      ${c.gestor ? '<button class="btn primario">Salvar</button>' : '<p class="suave">Só o responsável pelo escritório pode mudar estes dados.</p>'}</form>`;
  $$('[data-modelo]', el).forEach((b) => b.addEventListener('click', () => abrePdfContrat('/contrato-modelo/' + b.dataset.modelo)));
  $('#formContrato').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const v = (id) => $('#ct_' + id).value.trim();
    const quer = $('#ct_ativo').checked;
    try {
      const r = await apiContrat('/contrato-config', { method: 'PUT', body: { crc: v('crc'), responsavel: v('responsavel'), crcResponsavel: v('crcResponsavel'), diaVencimento: v('diaVencimento'), revisado: $('#ct_revisado').checked, ativo: quer } });
      cartaoContrato(r);
      aviso(quer && !r.ligado ? 'Dados salvos, mas ainda não dá para ligar: veja o que falta.' : 'Dados do contrato salvos.', quer && !r.ligado ? 'erro' : undefined);
    } catch (err) { aviso(esc(err.message), 'erro'); }
  });
}
async function abrePdfContrat(caminho) {
  const janela = window.open('', '_blank');
  try {
    const r = await fetch('/api/admin/contratacoes' + caminho, { headers: { 'x-admin-senha': senha }, credentials: 'same-origin' });
    if (!r.ok) throw new Error('Não foi possível abrir o arquivo.');
    const url = URL.createObjectURL(await r.blob());
    if (janela) janela.location = url; else location.href = url;
  } catch (err) { if (janela) janela.close(); aviso(esc(err.message), 'erro'); }
}

function detalheContratacao(p, planos) {
  const el = $('#conteudo');
  if (!p) { el.innerHTML = '<div class="vazio">Pedido não encontrado. <a href="#/contratacoes">Voltar</a></div>'; return; }
  const e = p.empresa, end = e.endereco;
  const dl = (pares) => `<dl class="dl-contrat">${pares.filter(([, v]) => v || v === 0).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
  el.innerHTML = `<div class="cab"><div><a href="#/contratacoes" class="voltar">${icone('volta')} Contratações</a><h1>${esc(e.razaoSocial || e.nomes[0] || p.contato.nome)}</h1><p>Protocolo <b>${esc(p.protocolo)}</b> · ${new Date(p.criadoEm).toLocaleString('pt-BR')} · ${stC(p.status)}</p></div>
      <div class="acoes-contrat"><select id="stContrat">${Object.entries(ST_CONTRAT).map(([k, [t]]) => `<option value="${k}" ${p.status === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <a class="btn ouro" target="_blank" rel="noopener" href="https://wa.me/55${esc(p.contato.telefone)}?text=${encodeURIComponent('Olá, ' + p.contato.nome.split(' ')[0] + '! ' + (p.status === 'cadastro' ? 'Obrigado por fechar o plano com a Kontavy (protocolo ' + p.protocolo + '). Falta só o cadastro da empresa: pode completar na página de contratação ou mandar os dados e documentos aqui mesmo.' : 'Recebemos seu cadastro (protocolo ' + p.protocolo + ').'))}">WhatsApp do cliente</a></div></div>
    <div class="grade-2">
      <div>
        <div class="card"><h2>Plano e contrato</h2>${dl([['Plano', planos[p.plano] || p.plano], ['Situação', SIT_CONTRAT[p.situacao]], ['Ramo', RAMO_TXT[p.ramo]], ['Mensalidade', p.aceite && brl(p.aceite.mensalidade)], ['Abertura grátis', p.aceite && p.aceite.aberturaGratis ? 'Sim, valor de ' + brl(p.aceite.valorAbertura) + ' com carência de ' + p.aceite.carenciaMeses + ' meses' : 'Não'], ['Aceite', p.aceite && new Date(p.aceite.em).toLocaleString('pt-BR') + ' · IP ' + p.aceite.ip], ...(p.assinatura ? [['Assinado por', p.assinatura.nome + ' · CPF ' + fmtCpfC(p.assinatura.cpf)], ['Código enviado por', (p.assinatura.canal === 'email' ? 'e-mail' : 'WhatsApp') + ' para ' + p.assinatura.destino], ['Empresa no contrato', p.assinante.razaoSocial]] : p.status === 'rascunho' ? [] : [['Contrato', 'Não assinado pelo site: enviar para assinatura']])])}${p.assinatura ? `<button type="button" class="btn pequeno" id="verContrato">${icone('pdf')} Contrato assinado</button>` : ''}</div>
        <div class="card"><h2>Contato</h2>${dl([['Nome', p.contato.nome], ['WhatsApp', fmtFoneC(p.contato.telefone)], ['E-mail', p.contato.email]])}</div>
        <div class="card"><h2>Empresa</h2>${dl([['CNPJ', e.cnpj], ['Razão social', e.razaoSocial], ['Opções de nome', e.nomes.join(' / ')], ['Nome fantasia', e.fantasia], ['Atividade', e.atividade], ['Tipo', TIPO_CONTRAT[e.tipoAtividade]], ['Onde funciona', LOCAL_CONTRAT[e.local]], ['Endereço', [end.logradouro, end.numero, end.complemento, end.bairro, end.municipio && end.municipio + '/' + end.uf, end.cep].filter(Boolean).join(', ')], ['Capital social', e.capital ? brl(e.capital) : ''], ['Faturamento/mês', e.faturamento ? brl(e.faturamento) : ''], ['Funcionários', e.funcionarios], ['Contador atual', e.contadorAtual], ['Observações', e.observacoes]])}</div>
        <div class="card"><h2>${p.socios.length > 1 ? 'Sócios' : 'Sócio / titular'}</h2>${p.socios.map((s) => dl([['Nome', s.nome], ['CPF', fmtCpfC(s.cpf)], ['E-mail', s.email], ['Celular', fmtFoneC(s.telefone)], ['Estado civil', [s.estadoCivil, s.regimeBens].filter(Boolean).join(' · ')], ['Profissão', s.profissao], ['Participação', p.socios.length > 1 ? s.participacao + '%' + (s.administrador ? ' · administrador' : '') : '']])).join('<hr class="hr-contrat">')}</div>
      </div>
      <div>
        <div class="card"><h2>Documentos</h2><ul class="docs-contrat">${p.documentos.map((d) => { const arqs = p.arquivos.filter((a) => a.doc === d.id); return `<li><div><b>${esc(d.nome)}</b>${arqs.length ? '' : p.docsDepois.includes(d.id) ? ' <small class="pend">vai enviar depois</small>' : d.obrigatorio ? ' <small class="pend">faltando</small>' : ' <small>opcional</small>'}</div>
          ${arqs.map((a) => `<button type="button" class="btn pequeno" data-arq="${a.id}" data-nome="${esc(a.nome)}">${icone('pdf')} ${esc(a.nome)}</button>`).join(' ')}</li>`; }).join('')}</ul></div>
        <div class="card"><h2>Histórico</h2><ul class="hist-contrat">${p.historico.slice().reverse().map((h) => `<li><small>${new Date(h.em).toLocaleString('pt-BR')}${h.por ? ' · ' + esc(h.por) : ''}</small>${esc(h.texto)}</li>`).join('')}</ul>
          <form id="notaContrat" class="nota-contrat"><input id="txtNota" placeholder="Anotar algo (ex.: pedi o IPTU no WhatsApp)"><button class="btn pequeno">Anotar</button></form></div>
      </div>
    </div>`;
  $('#stContrat').addEventListener('change', async (ev) => { try { await apiContrat('/' + p.id, { body: { status: ev.target.value } }); aviso('Status atualizado.'); telaContratacoes(p.id); contaPedidos(); } catch (err) { aviso(esc(err.message), 'erro'); } });
  $('#notaContrat').addEventListener('submit', async (ev) => { ev.preventDefault(); const t = $('#txtNota').value.trim(); if (!t) return; try { await apiContrat('/' + p.id, { body: { nota: t } }); telaContratacoes(p.id); } catch (err) { aviso(esc(err.message), 'erro'); } });
  $$('[data-arq]').forEach((b) => b.addEventListener('click', () => abrePdfContrat('/' + p.id + '/arquivos/' + b.dataset.arq)));
  const vc = $('#verContrato'); if (vc) vc.addEventListener('click', () => abrePdfContrat('/' + p.id + '/contrato'));
}
