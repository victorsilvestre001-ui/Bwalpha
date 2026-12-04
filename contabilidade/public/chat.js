/* Assistente do painel: conversa com a IA, com anexos e cartão de confirmação.
   Usa $, $$, api, esc, icone, aviso, senha e brl do escritorio.js. */
const CHAT = { atual: null, ativo: null, enviando: false, anexos: [], conversas: [] };
const BASE_CHAT = '/api/admin/portal/escritorio/assistente';
const cabChat = (extra = {}) => ({ 'x-admin-senha': senha, ...(api.versao ? { 'x-versao-painel': api.versao } : {}), ...extra });

async function chatAtivo() {
  if (CHAT.ativo === null) {
    try { const r = await api('/escritorio/assistente'); CHAT.ativo = r.ativo; CHAT.conversas = r.conversas; } catch { CHAT.ativo = false; }
  }
  return CHAT.ativo;
}

// Texto da IA: escapa tudo e depois aplica negrito, listas, links e quebras de linha
function mdChat(t) {
  let h = esc(t);
  h = h.replace(/\[([^\]]+)\]\(((?:https?:\/\/|#\/)[^)\s]+)\)/g, (m, txt, url) => `<a href="${url}"${url.startsWith('#') ? '' : ' target="_blank" rel="noopener"'}>${txt}</a>`);
  h = h.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (m, a, url) => `${a}<a href="${url}" target="_blank" rel="noopener">${url.length > 50 ? url.slice(0, 47) + '…' : url}</a>`);
  h = h.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
  h = h.replace(/^#{1,4} (.+)$/gm, '<b>$1</b>').replace(/^\s*[-•*] /gm, '• ');
  return h.replace(/\n/g, '<br>');
}

const SUGESTOES = [
  ['nota', 'Emitir nota', 'Emitir nota de serviço da '],
  ['cupom', 'NF-e de venda', 'Emitir NF-e de venda da '],
  ['calc', 'PGDAS zerado', 'Entregar o PGDAS-D sem movimento da '],
  ['calc', 'Gerar DAS', 'Gerar a guia do DAS de '],
  ['check', 'Certidões', 'Pedir as certidões da '],
  ['pessoas', 'Pró-labore', 'Pró-labore com 2 salários mínimos para cada sócio da '],
  ['busca', 'Prazos', 'O que está atrasado ou vence esta semana?'],
];

async function telaChat() {
  const el = $('#conteudo');
  el.innerHTML = '<div class="carregando">Carregando…</div>';
  CHAT.ativo = null;
  const ativo = await chatAtivo();
  if (!ativo) {
    el.innerHTML = `<div class="cab"><div><h1>Assistente</h1><p>Peça como numa conversa. Anexe pedido, nota, foto ou planilha.</p></div></div>
      <div class="card"><h2>Falta ligar a IA</h2><p>O assistente usa a IA da Anthropic (Claude). Para ligar, o responsável cria uma chave em <a href="https://console.anthropic.com" target="_blank" rel="noopener">console.anthropic.com</a> e coloca no Railway, na variável <code>ANTHROPIC_API_KEY</code>. Depois da nova publicação, esta tela abre o chat.</p>
      <p class="suave">Enquanto isso, os pedidos por frase continuam em <a href="#/assistente">Pedidos por frase</a>.</p></div>`;
    return;
  }
  el.innerHTML = `
    <div class="chat-tela">
      <aside class="chat-hist" aria-label="Conversas">
        <button class="btn primario largo" id="chatNova">${icone('mais')} Nova conversa</button>
        <ul id="chatLista"></ul>
      </aside>
      <section class="chat-main">
        <div class="chat-cab"><div><h1>Assistente</h1><p>Peça como numa conversa. Anexe pedido, nota, foto ou planilha.</p></div><button class="btn pequeno chat-nova-mob" id="chatNova2">${icone('mais')} Nova</button></div>
        <div class="chat-msgs" id="chatMsgs" aria-live="polite"></div>
        <form class="chat-comp" id="chatForm">
          <div class="chat-sug" id="chatSug">${SUGESTOES.map(([ic, r, t]) => `<button type="button" class="chip-sug" data-t="${esc(t)}">${icone(ic)} ${r}</button>`).join('')}</div>
          <div class="chat-anexos" id="chatAnexos" hidden></div>
          <div class="chat-caixa" id="chatCaixa">
            <button type="button" class="chat-ic" id="chatClip" title="Anexar arquivo (PDF, XML, CSV, foto)" aria-label="Anexar arquivo">${icone('clip')}</button>
            <button type="button" class="chat-ic" id="chatFoto" title="Tirar ou escolher foto" aria-label="Foto">${icone('camera')}</button>
            <textarea id="chatTxt" rows="1" placeholder="Escreva o pedido… (Enter envia, Shift+Enter pula linha)" aria-label="Mensagem"></textarea>
            <button class="btn primario chat-enviar" id="chatEnviar" aria-label="Enviar">${icone('enviar')}</button>
          </div>
          <input type="file" id="chatArq" multiple accept=".pdf,.xml,.csv,.txt,image/*" hidden>
          <input type="file" id="chatCam" accept="image/*" capture="environment" hidden>
          <p class="chat-nota">Notas, entregas e guias só saem depois que você confirma no cartão.</p>
        </form>
      </section>
    </div>`;
  CHAT.anexos = [];
  const nova = () => { CHAT.atual = null; sessionStorage.removeItem('chatAtual'); desenhaConversa(null); listaConversas(); $('#chatTxt').focus(); };
  $('#chatNova').addEventListener('click', nova);
  $('#chatNova2').addEventListener('click', nova);
  $$('.chip-sug').forEach((b) => b.addEventListener('click', () => { const t = $('#chatTxt'); t.value = b.dataset.t; ajustaAltura(); t.focus(); t.setSelectionRange(t.value.length, t.value.length); }));
  $('#chatClip').addEventListener('click', () => $('#chatArq').click());
  $('#chatFoto').addEventListener('click', () => $('#chatCam').click());
  $('#chatArq').addEventListener('change', (ev) => { sobeArquivos(ev.target.files); ev.target.value = ''; });
  $('#chatCam').addEventListener('change', (ev) => { sobeArquivos(ev.target.files); ev.target.value = ''; });
  const caixa = $('#chatCaixa');
  caixa.addEventListener('dragover', (ev) => { ev.preventDefault(); caixa.classList.add('arrastando'); });
  caixa.addEventListener('dragleave', () => caixa.classList.remove('arrastando'));
  caixa.addEventListener('drop', (ev) => { ev.preventDefault(); caixa.classList.remove('arrastando'); sobeArquivos(ev.dataTransfer.files); });
  const txt = $('#chatTxt');
  txt.addEventListener('paste', (ev) => { const fs = [...(ev.clipboardData ? ev.clipboardData.files : [])]; if (fs.length) { ev.preventDefault(); sobeArquivos(fs); } });
  txt.addEventListener('input', ajustaAltura);
  txt.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); $('#chatForm').requestSubmit(); } });
  $('#chatForm').addEventListener('submit', (ev) => { ev.preventDefault(); enviaChat(); });
  listaConversas();
  const guardada = sessionStorage.getItem('chatAtual');
  if (guardada && CHAT.conversas.some((c) => c.id === guardada)) await abreConversa(guardada); else desenhaConversa(null);
  // Pedido que veio do Início ("Pedir em uma frase")
  const inicial = sessionStorage.getItem('chatPergunta');
  if (inicial) { sessionStorage.removeItem('chatPergunta'); CHAT.atual = null; desenhaConversa(null); txt.value = inicial; enviaChat(); } else txt.focus();
}

function ajustaAltura() { const t = $('#chatTxt'); if (!t) return; t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 200) + 'px'; }

function listaConversas() {
  const ul = $('#chatLista');
  if (!ul) return;
  ul.innerHTML = CHAT.conversas.length ? CHAT.conversas.map((c) => `<li><a href="#" data-cid="${c.id}" class="${CHAT.atual && CHAT.atual.id === c.id ? 'ativo' : ''}"><b>${esc(c.titulo)}</b><small>${new Date(c.atualizadaEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</small></a></li>`).join('') : '<li class="vazio">As conversas aparecem aqui.</li>';
  $$('[data-cid]', ul).forEach((a) => a.addEventListener('click', (ev) => { ev.preventDefault(); abreConversa(a.dataset.cid); }));
}

async function abreConversa(id) {
  try {
    const c = await api(`/escritorio/assistente/${id}`);
    CHAT.atual = c; sessionStorage.setItem('chatAtual', id);
    desenhaConversa(c); listaConversas();
  } catch (err) { aviso(esc(err.message), 'erro'); }
}

const ehImagem = (m) => /^image\//.test(m || '');
function chipAnexo(a, remover) {
  return `<span class="anexo-chip" data-aid="${esc(a.id || '')}">${icone(ehImagem(a.mime) ? 'camera' : a.mime === 'application/pdf' ? 'pdf' : 'clip')}<span>${esc(a.nome)}</span>${a.subindo ? '<small>enviando…</small>' : ''}${remover ? `<button type="button" class="x" data-rem="${esc(a.chave)}" aria-label="Tirar anexo">×</button>` : ''}</span>`;
}

function desenhaConversa(c) {
  const box = $('#chatMsgs');
  if (!box) return;
  $('#chatSug').hidden = !!(c && c.itens.length);
  if (!c || !c.itens.length) {
    box.innerHTML = `<div class="chat-vazio">${icone('chat')}<h2>Como posso ajudar?</h2><p>Escreva como falaria com alguém da equipe. Exemplos:</p>
      <ul><li>“Emite a NF-e da Befetro desse pedido, troca a argamassa AC II pela AC III a 49,90 e frete de 180” <small>(anexe o PDF)</small></li>
      <li>“Entrega o PGDAS zerado da LH de outubro e novembro”</li><li>“Quanto deu o DAS da AGEN em novembro?”</li><li>“Cadastra esse cliente” <small>(foto do cartão CNPJ)</small></li></ul></div>`;
    return;
  }
  box.innerHTML = c.itens.map(itemHtml).join('');
  ligaCartoes(box);
  ligaAnexosAbrir(box);
  box.scrollTop = box.scrollHeight;
}

function itemHtml(i) {
  if (i.quem === 'eu') return `<div class="bolha eu">${i.anexos && i.anexos.length ? `<div class="bolha-anexos">${i.anexos.map((a) => chipAnexo(a)).join('')}</div>` : ''}${i.texto ? `<div>${esc(i.texto).replace(/\n/g, '<br>')}</div>` : ''}</div>`;
  if (i.quem === 'ia') return `<div class="bolha ia"><span class="ia-av">${icone('chat')}</span><div class="ia-txt">${mdChat(i.texto)}</div></div>`;
  if (i.quem === 'acao') {
    const links = (i.links || []).map((l) => `<a class="btn pequeno" href="${esc(l.url)}"${l.url.startsWith('#') ? '' : ' target="_blank" rel="noopener"'}>${icone(/pdf|danfe|guia|recibo|cupom/i.test(l.rotulo) ? 'pdf' : 'link')} ${esc(l.rotulo)}</a>`).join('');
    return `<div class="acao-res ${i.cancelado ? 'neutro' : i.ok ? 'ok' : 'erro'}"><b>${i.cancelado ? '' : i.ok ? icone('check') : '⚠'} ${esc(i.texto)}</b>${links ? `<div class="acao-links">${links}</div>` : ''}</div>`;
  }
  if (i.quem === 'cartao') {
    const itens = i.itens && i.itens.length ? `<table class="cartao-itens"><thead><tr><th>Item</th><th>Qtd</th><th>Unit.</th><th>Total</th></tr></thead><tbody>${i.itens.map((x) => `<tr><td>${esc(x.descricao)}${x.ncm ? `<small>NCM ${esc(x.ncm)}</small>` : ''}</td><td>${String(x.quantidade).replace('.', ',')}</td><td>${brl(x.valor)}</td><td>${brl(x.total)}</td></tr>`).join('')}</tbody></table>` : '';
    return `<div class="cartao-conf" data-card="${esc(i.id)}">
      <div class="cartao-tit">${icone('check')} ${esc(i.titulo)}</div>
      <dl>${i.linhas.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      ${itens}
      ${i.total != null ? `<div class="cartao-total"><span>Total</span><b>${brl(i.total)}</b></div>` : ''}
      ${i.aviso ? `<p class="cartao-aviso">${esc(i.aviso)}</p>` : ''}
      <div class="cartao-bts"><button type="button" class="btn primario" data-sim="${esc(i.id)}">${esc(i.botao || 'Confirmar')}</button><button type="button" class="btn" data-nao="${esc(i.id)}">Não fazer</button></div>
      <p class="suave cartao-dica">Quer mudar algo? É só escrever abaixo.</p>
    </div>`;
  }
  return '';
}

function ligaCartoes(box) {
  const decisoes = {};
  const cartoes = $$('[data-card]', box).map((c) => c.dataset.card);
  const decide = (id, sim) => {
    decisoes[id] = sim;
    const card = box.querySelector(`[data-card="${CSS.escape(id)}"]`);
    if (card) { card.classList.add(sim ? 'decidido-sim' : 'decidido-nao'); $$('button', card).forEach((b) => { b.disabled = true; }); }
    if (cartoes.every((k) => k in decisoes)) confirmaChat(decisoes);
  };
  $$('[data-sim]', box).forEach((b) => b.addEventListener('click', () => decide(b.dataset.sim, true)));
  $$('[data-nao]', box).forEach((b) => b.addEventListener('click', () => decide(b.dataset.nao, false)));
}

// Anexos ficam atrás do login: abre baixando com o cabeçalho de acesso
function ligaAnexosAbrir(box) {
  $$('.bolha .anexo-chip[data-aid]', box).forEach((ch) => {
    if (!ch.dataset.aid) return;
    ch.classList.add('clicavel');
    ch.addEventListener('click', async () => {
      try {
        const r = await fetch(`${BASE_CHAT}/anexos/${ch.dataset.aid}`, { headers: cabChat(), credentials: 'same-origin' });
        if (!r.ok) throw new Error('Anexo não encontrado.');
        window.open(URL.createObjectURL(await r.blob()), '_blank');
      } catch (err) { aviso(esc(err.message), 'erro'); }
    });
  });
}

function desenhaAnexos() {
  const el = $('#chatAnexos');
  if (!el) return;
  el.hidden = !CHAT.anexos.length;
  el.innerHTML = CHAT.anexos.map((a) => chipAnexo(a, true)).join('');
  $$('[data-rem]', el).forEach((b) => b.addEventListener('click', () => { CHAT.anexos = CHAT.anexos.filter((a) => a.chave !== b.dataset.rem); desenhaAnexos(); }));
}

const TIPOS_OK = /^(image\/(jpeg|png|webp|gif)|application\/pdf|text\/(xml|plain|csv)|application\/xml)$/;
function tipoDe(f) {
  if (f.type && TIPOS_OK.test(f.type)) return f.type;
  const ext = (f.name.split('.').pop() || '').toLowerCase();
  return { pdf: 'application/pdf', xml: 'text/xml', csv: 'text/csv', txt: 'text/plain', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[ext] || f.type || '';
}

async function sobeArquivos(lista) {
  for (const f of [...lista].slice(0, 8)) {
    const mime = tipoDe(f);
    if (!TIPOS_OK.test(mime)) { aviso(`${esc(f.name)}: envie PDF, XML, CSV, TXT ou foto. Planilha do Excel: salve como CSV ou PDF.`, 'erro'); continue; }
    if (f.size > 10 * 1024 * 1024) { aviso(`${esc(f.name)} passa de 10 MB.`, 'erro'); continue; }
    const a = { chave: Math.random().toString(36).slice(2), nome: f.name || 'foto.jpg', mime, subindo: true };
    CHAT.anexos.push(a); desenhaAnexos();
    try {
      const r = await fetch(`${BASE_CHAT}/anexos`, { method: 'POST', headers: cabChat({ 'Content-Type': mime, 'x-nome': encodeURIComponent(a.nome) }), body: f, credentials: 'same-origin' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.erro || 'Não consegui enviar o arquivo.');
      a.id = j.id; a.subindo = false;
    } catch (err) { CHAT.anexos = CHAT.anexos.filter((x) => x !== a); aviso(esc(err.message), 'erro'); }
    desenhaAnexos();
  }
}

async function enviaChat() {
  if (CHAT.enviando) return;
  if (CHAT.anexos.some((a) => a.subindo)) { aviso('Espere o anexo terminar de subir.'); return; }
  const texto = $('#chatTxt').value.trim();
  const anexos = CHAT.anexos.filter((a) => a.id);
  if (!texto && !anexos.length) return;
  // Mostra na hora o que a pessoa mandou
  const box = $('#chatMsgs');
  if (box.querySelector('.chat-vazio')) box.innerHTML = '';
  $('#chatSug').hidden = true;
  $$('[data-card] button', box).forEach((b) => { b.disabled = true; });
  box.insertAdjacentHTML('beforeend', itemHtml({ quem: 'eu', texto, anexos }));
  $('#chatTxt').value = ''; ajustaAltura();
  CHAT.anexos = []; desenhaAnexos();
  const ok = await fluxo(`${BASE_CHAT}/mensagem`, { conversa: CHAT.atual ? CHAT.atual.id : null, texto, anexos: anexos.map((a) => a.id) });
  // Não chegou ao servidor: devolve o texto e os anexos para tentar de novo
  if (!ok && $('#chatTxt')) { $('#chatTxt').value = texto; CHAT.anexos = anexos; desenhaAnexos(); const b = $('#chatMsgs').lastElementChild; if (b && b.classList.contains('eu')) b.remove(); }
}

async function confirmaChat(decisoes) {
  if (!CHAT.atual) return;
  await fluxo(`${BASE_CHAT}/${CHAT.atual.id}/confirmar`, { decisoes });
}

// Lê a resposta aos poucos (texto, "trabalhando", resultado das ações) e no fim redesenha a conversa
async function fluxo(url, corpo) {
  CHAT.enviando = true;
  const btn = $('#chatEnviar'); if (btn) btn.disabled = true;
  const box = $('#chatMsgs');
  const vivo = document.createElement('div');
  vivo.className = 'bolha ia viva';
  vivo.innerHTML = `<span class="ia-av">${icone('chat')}</span><div class="ia-txt"><span class="pensando"><i></i><i></i><i></i> <em>Pensando</em></span></div>`;
  box.appendChild(vivo); box.scrollTop = box.scrollHeight;
  let texto = '';
  let final = null;
  const status = (t) => { const s = vivo.querySelector('.pensando em'); if (s) s.textContent = t; else vivo.querySelector('.ia-txt').insertAdjacentHTML('beforeend', `<span class="pensando"><i></i><i></i><i></i> <em>${esc(t)}</em></span>`); };
  try {
    const r = await fetch(url, { method: 'POST', headers: cabChat({ 'Content-Type': 'application/json' }), body: JSON.stringify(corpo), credentials: 'same-origin' });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      if (r.status === 409 && j.versaoNova) { aviso(j.erro); setTimeout(() => location.reload(), 800); }
      throw new Error(j.erro || 'Não consegui enviar.');
    }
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
        if (ev.texto) { texto += ev.texto; vivo.querySelector('.ia-txt').innerHTML = mdChat(texto); }
        if (ev.trabalhando) status(ev.trabalhando + '…');
        if (ev.acao) vivo.insertAdjacentHTML('beforebegin', itemHtml({ quem: 'acao', ...ev.acao }));
        if (ev.erro) aviso(esc(ev.erro), 'erro');
        if (ev.fim) final = ev.conversa;
        box.scrollTop = box.scrollHeight;
      }
    }
  } catch (err) {
    aviso(esc(err.message), 'erro');
  } finally {
    CHAT.enviando = false;
    if (btn) btn.disabled = false;
    if (final) {
      CHAT.atual = final; sessionStorage.setItem('chatAtual', final.id);
      if (location.hash.startsWith('#/chat')) desenhaConversa(final);
      if (!CHAT.conversas.some((c) => c.id === final.id)) CHAT.conversas.unshift({ id: final.id, titulo: final.titulo, atualizadaEm: new Date().toISOString() });
      else CHAT.conversas.find((c) => c.id === final.id).atualizadaEm = new Date().toISOString();
      CHAT.conversas.sort((a, b) => b.atualizadaEm.localeCompare(a.atualizadaEm));
      listaConversas();
    } else vivo.remove();
    if (location.hash.startsWith('#/chat') && $('#chatTxt')) $('#chatTxt').focus();
  }
  return final;
}
