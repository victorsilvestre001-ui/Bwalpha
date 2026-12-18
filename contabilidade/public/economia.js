// Página "Recuperar impostos": radar pelo CNPJ, explicação de cada oportunidade e pedido de análise.
const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icone = (id) => `<svg class="i"><use href="#i-${id}"/></svg>`;
const SEG = { consolidado: 'Consolidado', boa: 'Boa segurança' };
const CHANCE = { alta: 'Chance alta', media: 'Vale verificar' };
const LOGO_SVG = '<svg class="monograma" viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="kv-corpo" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#22a0b0"/><stop offset=".5" stop-color="#0f5562"/><stop offset="1" stop-color="#072830"/></linearGradient><linearGradient id="kv-lado" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0a3a43"/><stop offset="1" stop-color="#03161a"/></linearGradient><linearGradient id="kv-verde" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8dffd2"/><stop offset="1" stop-color="#18b47e"/></linearGradient><linearGradient id="kv-luz" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><clipPath id="kv-recorte"><path d="M24 4c11.6 0 20 7.6 20 18s-8.4 18-20 18c-2.8 0-5.2-.4-7.6-1.2L6.4 43.2l2.8-8.8C5.6 31.2 4 26.8 4 22 4 11.6 12.4 4 24 4z"/></clipPath></defs><g class="kv-flutua"><path d="M24 4c11.6 0 20 7.6 20 18s-8.4 18-20 18c-2.8 0-5.2-.4-7.6-1.2L6.4 43.2l2.8-8.8C5.6 31.2 4 26.8 4 22 4 11.6 12.4 4 24 4z" fill="url(#kv-lado)" transform="translate(1.6 2.2)"/><path class="kv-corpo" d="M24 4c11.6 0 20 7.6 20 18s-8.4 18-20 18c-2.8 0-5.2-.4-7.6-1.2L6.4 43.2l2.8-8.8C5.6 31.2 4 26.8 4 22 4 11.6 12.4 4 24 4z" fill="url(#kv-corpo)"/><g clip-path="url(#kv-recorte)"><ellipse cx="19" cy="9" rx="17" ry="8" fill="url(#kv-luz)"/><g transform="rotate(22)"><rect class="kv-reflexo" x="-30" y="-12" width="7" height="72" fill="#fff" opacity=".22"/></g></g><path d="M24 4c11.6 0 20 7.6 20 18s-8.4 18-20 18c-2.8 0-5.2-.4-7.6-1.2L6.4 43.2l2.8-8.8C5.6 31.2 4 26.8 4 22 4 11.6 12.4 4 24 4z" fill="none" stroke="#fff" stroke-opacity=".18" stroke-width=".8"/><path d="M15.2 22.4l6 6 12.4-12.4" stroke="#032920" stroke-opacity=".55" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round" transform="translate(.9 1.3)"/><path class="kv-check" d="M15.2 22.4l6 6 12.4-12.4" stroke="url(#kv-verde)" stroke-width="4.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g><style>.kv-flutua{transform-box:fill-box;transform-origin:center;animation:kvFlutua 4.5s ease-in-out infinite}.kv-check{stroke-dasharray:27;stroke-dashoffset:0;animation:kvCheck 1.1s cubic-bezier(.6,0,.2,1) both}.kv-reflexo{animation:kvReflexo 6s 1.4s ease-in-out infinite}@keyframes kvFlutua{0%,100%{transform:translateY(0) rotate(0)}50%{transform:translateY(-1.3px) rotate(-2deg)}}@keyframes kvCheck{0%,30%{stroke-dashoffset:27}100%{stroke-dashoffset:0}}@keyframes kvReflexo{0%{transform:translateX(0)}30%,100%{transform:translateX(78px)}}@media (prefers-reduced-motion:reduce){.kv-flutua,.kv-reflexo{animation:none}.kv-check{animation:none;stroke-dashoffset:0}}</style></svg>';

let escritorio = {};
let ultimo = null; // { empresa, radar }
const linkZap = (texto) => `https://wa.me/${escritorio.whatsapp || ''}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`;
const mascara = (v) => { const c = v.replace(/\D/g, '').slice(0, 14); return c.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2'); };

fetch('/api/config').then((r) => r.json()).then((c) => {
  escritorio = c.escritorio || {};
  $$('[data-logo]').forEach((el) => { el.innerHTML = `${LOGO_SVG}<span class="wm"><b>konta<i>vy</i></b><small>Contabilidade digital</small></span>`; });
  $$('[data-e]').forEach((el) => { el.textContent = { nome: escritorio.nome, razao: escritorio.razaoSocial, cnpj: escritorio.cnpj }[el.dataset.e] || ''; });
  $$('[data-link="whatsapp"]').forEach((a) => { a.href = linkZap('Olá! Quero saber se minha empresa pode recuperar impostos.'); });
  if (escritorio.recuperacaoHonorario) $('#textoHonorario').textContent = escritorio.recuperacaoHonorario;
}).catch(() => {});
$('#ano').textContent = new Date().getFullYear();

// Detalhe de uma oportunidade (usado na lista geral e no resultado do radar)
const detalhe = (o) => `
  <dl class="op-detalhe">
    <dt>O que é</dt><dd>${esc(o.resumo)}</dd>
    <dt>Quem tem direito</dt><dd>${esc(o.quemTem)}</dd>
    <dt>Quanto costuma render</dt><dd>${esc(o.quantoRende)}</dd>
    <dt>Base legal</dt><dd>${esc(o.baseLegal)}</dd>
    <dt>Segurança</dt><dd><span class="selo-seg ${o.seguranca}">${SEG[o.seguranca]}</span></dd>
    <dt>Documentos</dt><dd><ul>${o.documentos.map((d) => `<li>${esc(d)}</li>`).join('')}</ul></dd>
  </dl>`;

fetch('/api/oportunidades').then((r) => r.json()).then(({ oportunidades }) => {
  $('#listaOportunidades').innerHTML = Object.values(oportunidades).map((o) => `<details><summary>${esc(o.titulo)}</summary>${detalhe(o)}</details>`).join('');
}).catch(() => {});

// Radar pelo CNPJ
$('#cnpj').addEventListener('input', (e) => { e.target.value = mascara(e.target.value); });
async function consulta(c) {
  const el = $('#resultado');
  el.hidden = false;
  el.innerHTML = '<div class="card"><p class="vazio">Procurando oportunidades para esta empresa…</p></div>';
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  try {
    const r = await fetch('/api/empresa/' + c);
    const j = await r.json();
    if (!r.ok) throw new Error(j.erro || 'Erro na consulta');
    ultimo = j;
    const e = j.empresa;
    const achados = j.radar || [];
    const fortes = achados.filter((a) => a.id !== 'reforma');
    el.innerHTML = `
      <div class="card">
        <div class="resultado-topo">
          <div><span class="rotulo-solto">Radar de economia</span><h2>${esc(e.razaoSocial)}</h2><p class="dica-sim" style="margin:4px 0 0">${esc(e.atividade)} · ${esc(e.regime)} · ${esc(e.municipio)}/${esc(e.uf)}</p></div>
          <button class="btn" data-quero>Quero a análise completa ${icone('seta')}</button>
        </div>
        ${fortes.length
          ? `<p style="margin:16px 0 0"><b>Encontramos ${fortes.length} oportunidade(s) provável(is) para esta empresa.</b> O valor exato sai da análise das notas fiscais, que é grátis.</p>`
          : '<p style="margin:16px 0 0">Pela atividade e pelo regime, não vemos uma oportunidade típica de recuperação. Mesmo assim, a análise das notas pode encontrar pagamentos a mais e ajudar a preparar a empresa para a Reforma.</p>'}
        ${achados.map((a) => `
          <div class="achado ${a.chance}">
            <span class="chance ${a.chance}">${CHANCE[a.chance]}</span> <span class="selo-seg ${a.seguranca}">${SEG[a.seguranca]}</span>
            <h3>${esc(a.titulo)}</h3>
            <p class="motivo">${icone('busca')} Por que apareceu para você: ${esc(a.motivo)}</p>
            <p>${esc(a.resumo)}</p>
            <details><summary>Ver todos os detalhes</summary>${detalhe(a)}</details>
          </div>`).join('')}
      </div>`;
    $$('#resultado [data-quero]').forEach((b) => b.addEventListener('click', abreLead));
  } catch (err) {
    el.innerHTML = `<div class="card"><p class="erro-form">${esc(err.message)}</p></div>`;
  }
}
$('#formCnpj').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const c = $('#cnpj').value.replace(/\D/g, '');
  if (c.length === 14) consulta(c); else $('#cnpj').focus();
});
const doLink = new URLSearchParams(location.search).get('cnpj');
if (doLink) { $('#cnpj').value = mascara(doLink); consulta(doLink.replace(/\D/g, '')); }

// Pedido de análise: salva no painel e abre o WhatsApp
function abreLead() {
  if (ultimo) $('#lCnpj').value = ultimo.empresa.cnpjFormatado;
  $('#dlg').showModal();
}
$$('[data-quero]').forEach((b) => b.addEventListener('click', abreLead));
$('#lCnpj').addEventListener('input', (e) => { e.target.value = mascara(e.target.value); });
$('#lCancelar').addEventListener('click', () => $('#dlg').close());
$('#formLead').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const nome = $('#lNome').value.trim();
  const achados = ultimo ? ultimo.radar.filter((a) => a.id !== 'reforma').map((a) => a.titulo) : [];
  const empresa = ultimo ? ultimo.empresa.razaoSocial : '';
  const mensagem = achados.length ? `Radar: ${achados.join('; ')}` : 'Pedido de análise de recuperação de tributos';
  fetch('/api/contato', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nome, telefone: $('#lTel').value, cnpj: $('#lCnpj').value, assunto: 'Recuperação de tributos', mensagem }),
  }).catch(() => {});
  $('#dlg').close();
  window.open(linkZap(`Olá! Sou ${nome}${empresa ? `, da ${empresa}` : ''}. Quero a análise de recuperação de impostos.${achados.length ? `\nO radar do site apontou: ${achados.join('; ')}.` : ''}`), '_blank');
});
