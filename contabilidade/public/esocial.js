// Subaba "eSocial" da empresa (Visão geral): envio do pró-labore e dos funcionários ao eSocial.
// Começa sempre no ambiente de testes (produção restrita, sem valor jurídico). Usa os auxiliares do painel.

const ES_ESTADO = { ok: ['ok', 'Aceito'], falta: ['', 'A enviar'], processando: ['atencao', 'Processando'], erro: ['erro', 'Recusado'] };
const compAnterior = () => { const h = new Date(); const d = new Date(h.getFullYear(), h.getMonth() - 1, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const nomeMes = (c) => (c ? `${c.slice(5)}/${c.slice(0, 4)}` : '');

async function abaEsocial(d, compEscolhida) {
  const e = d.empresa;
  const corpo = $('#abaCorpo');
  if (e.regime === 'MEI') { corpo.innerHTML = '<div class="card vazio">O eSocial do MEI é feito no Simplificado do MEI, fora do painel.</div>'; return; }
  const comp = compEscolhida || compAnterior();
  corpo.innerHTML = '<p class="vazio">Carregando…</p>';
  let s;
  try { s = await api(`/escritorio/empresas/${e.id}/esocial?comp=${comp}`); } catch (err) { corpo.innerHTML = `<p class="msg erro">${esc(err.message)}</p>`; return; }
  desenhaEsocial(d, s, comp);
}

function desenhaEsocial(d, s, comp) {
  const e = d.empresa;
  const c = s.config;
  const testes = c.ambiente !== 'producao';
  const corpo = $('#abaCorpo');
  const temFolha = s.pessoas.length > 0;
  corpo.innerHTML = `
    <section class="card es-topo ${testes ? 'testes' : 'producao'}" aria-labelledby="tEs">
      <div class="card-topo"><h2 id="tEs">eSocial</h2><span class="chip ${testes ? 'atencao' : 'ok'}">${testes ? 'Ambiente de testes' : 'Produção'}</span></div>
      <p class="suave">${testes
        ? 'Tudo o que for enviado aqui vai para a <b>produção restrita</b> do eSocial: serve para testar, não tem valor jurídico e pode ser apagado.'
        : 'Os envios valem de verdade: o fechamento do mês gera os débitos que a DCTFWeb puxa.'}</p>
      <p class="suave">${s.certificado
        ? `Assina com o certificado ${s.certificado.fonte === 'empresa' ? 'da própria empresa' : 'do escritório (a empresa precisa ter dado procuração ao escritório no eSocial)'}: ${esc(s.certificado.titular)}.`
        : '<span class="msg erro" style="display:inline-block;margin:0">Sem certificado digital válido. Envie o e-CNPJ da empresa em Configurações.</span>'}</p>
    </section>

    ${s.pendencias.length ? `<section class="card" aria-labelledby="tEsPend"><h2 id="tEsPend">Faltam dados</h2>
      <ul class="es-pend">${s.pendencias.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
      <a class="btn" href="#/empresa/${e.id}/prolabore">Completar em Pró-labore e funcionários</a></section>` : ''}

    <section class="card" aria-labelledby="tEsMes">
      <div class="card-topo"><h2 id="tEsMes">Folha do mês</h2>
        <label class="campo es-comp"><span>Competência</span><input id="esComp" type="month" value="${comp}"></label></div>
      ${temFolha ? `<div class="tabela-rolar"><table class="tabela">
        <thead><tr><th>Pessoa</th><th>Tipo</th><th class="num">Bruto</th><th class="num">INSS</th><th class="num">IRRF</th><th class="num">Líquido</th></tr></thead>
        <tbody>${s.pessoas.map((p) => `<tr><td>${esc(p.nome)}</td><td>${p.tipo === 'socio' ? 'Pró-labore' : 'Funcionário'}</td><td class="num">${brl(p.bruto)}</td><td class="num">${brl(p.inss)}</td><td class="num">${brl(p.irrf)}</td><td class="num">${brl(p.liquido)}</td></tr>`).join('')}</tbody>
      </table></div>` : `<p class="suave">Sem pró-labore nem funcionários em ${nomeMes(comp)}.</p>`}
      <ol class="es-etapas">${s.etapas.map((et) => {
        const [cl, txt] = ES_ESTADO[et.estado] || ['', et.estado];
        const nada = et.estado === 'ok' && !et.aceitos.length;
        return `<li class="es-etapa ${et.estado}">
          <div class="es-etapa-cab"><b>${esc(et.nome)}</b><span class="chip ${nada ? '' : cl}">${nada ? 'Nada a enviar' : txt}</span></div>
          ${et.aceitos.length ? `<small class="suave">${et.aceitos.length} aceito(s)${et.aceitos.some((a) => a.recibo) ? ` · recibo ${esc(et.aceitos.find((a) => a.recibo).recibo)}${et.aceitos.length > 1 ? '…' : ''}` : ''}</small>` : ''}
          ${et.falta.length && et.estado !== 'erro' ? `<small class="suave">${et.falta.length} evento(s) a enviar</small>` : ''}
          ${et.ultimo && et.ultimo.erro ? `<p class="msg erro">${esc(et.ultimo.erro)}</p>` : ''}
          ${et.estado === 'erro' && et.ultimo && et.ultimo.erros.length ? `<ul class="es-erros">${et.ultimo.erros.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        </li>`;
      }).join('')}</ol>
      <div id="esMsg"></div>
      <div class="pl-acoes">
        <button type="button" class="btn primario grande" id="esEnviar" ${s.pendencias.length || !s.certificado ? 'disabled' : ''}>${icone('check')} ${testes ? 'Enviar para o ambiente de testes' : `Enviar ${nomeMes(comp)} ao eSocial`}</button>
        ${s.etapas.some((x) => x.estado === 'erro') ? '<button type="button" class="btn" id="esReenviar">Tentar de novo</button>' : ''}
        ${testes && s.certificado ? '<button type="button" class="btn" id="esLimpar">Apagar os testes</button>' : ''}
      </div>
    </section>

    <section class="card" aria-labelledby="tEsCfg">
      <h2 id="tEsCfg">Configuração</h2>
      <form id="esForm" class="es-form" autocomplete="off">
        <fieldset class="campo"><legend>Ambiente</legend>
          <label class="radio"><input type="radio" name="esAmb" value="testes" ${testes ? 'checked' : ''}> Testes (produção restrita)</label>
          <label class="radio"><input type="radio" name="esAmb" value="producao" ${testes ? '' : 'checked'}> Produção</label>
        </fieldset>
        <label class="campo"><span>Início do eSocial pelo site</span><input id="esInicio" type="month" value="${esc(c.inicio)}"></label>
        <label class="campo"><span>Classificação tributária</span><select id="esClass">
          ${[['01', '01 - Simples Nacional (INSS patronal no DAS)'], ['02', '02 - Simples Nacional, Anexo IV (INSS patronal fora do DAS)'], ['03', '03 - Simples Nacional, Anexo IV com outras atividades'], ['99', '99 - Lucro Presumido ou Real']].map(([v, t]) => `<option value="${v}"${c.classTrib === v ? ' selected' : ''}>${t}</option>`).join('')}
        </select></label>
        <label class="campo"><span>FPAS</span><select id="esFpas">
          ${[['515', '515 - Comércio e serviços'], ['507', '507 - Indústria e construção'], ['566', '566 - Ensino'], ['736', '736 - Escritórios de profissões liberais']].map(([v, t]) => `<option value="${v}"${c.fpas === v ? ' selected' : ''}>${t}</option>`).join('')}
        </select></label>
        <label class="campo"><span>CNPJ do sindicato dos funcionários <small>(obrigatório com funcionários)</small></span><input id="esSind" inputmode="numeric" maxlength="18" value="${esc(c.sindicato)}" placeholder="00.000.000/0000-00"></label>
        <label class="check"><input type="checkbox" id="esJa" ${c.jaCadastrada ? 'checked' : ''}> A empresa já tem cadastro no eSocial (não enviar S-1000 e S-1005)</label>
        <label class="check"><input type="checkbox" id="esAuto" ${c.automatico ? 'checked' : ''} ${testes ? 'disabled' : ''}> Enviar sozinho todo dia 05 (só em produção), antes da DCTFWeb</label>
        <div><button type="button" class="btn primario" id="esSalvar">Salvar configuração</button></div>
      </form>
    </section>`;

  const msg = (html, tipo = 'info') => { $('#esMsg').innerHTML = html ? `<p class="msg ${tipo}">${html}</p>` : ''; };
  $('#esComp').addEventListener('change', (ev) => { if (ev.target.value) abaEsocial(d, ev.target.value); });
  const envia = async (reenviar) => {
    if (!testes) {
      const ok = await dialogo({ titulo: `Enviar ${nomeMes(comp)} ao eSocial de verdade?`, sub: 'Os eventos vão para a produção e valem juridicamente.', botoes: [{ texto: 'Cancelar', valor: false }, { texto: 'Enviar', classe: 'primario', valor: true }] });
      if (!ok) return;
    }
    $$('#abaCorpo .pl-acoes button').forEach((b) => { b.disabled = true; });
    msg('Enviando e consultando o eSocial… pode levar até um minuto.');
    try {
      const r = await api(`/escritorio/empresas/${e.id}/esocial/enviar`, { body: { comp, reenviar } });
      desenhaEsocial(d, r.situacao, comp);
      const res = r.resultado;
      const tipo = res.status === 'concluido' ? 'ok' : res.status === 'aguardando' ? 'info' : 'erro';
      msg(`${esc(res.mensagem)}${res.erros && res.erros.length && res.status === 'pendente' ? `<br>${res.erros.map(esc).join('<br>')}` : ''}`, tipo);
    } catch (err) {
      if (err.dados && err.dados.situacao) desenhaEsocial(d, err.dados.situacao, comp);
      msg(esc(err.message), 'erro');
      $$('#abaCorpo .pl-acoes button').forEach((b) => { b.disabled = false; });
    }
  };
  $('#esEnviar').addEventListener('click', () => envia(false));
  const re = $('#esReenviar');
  if (re) re.addEventListener('click', () => envia(true));
  const limpa = $('#esLimpar');
  if (limpa) limpa.addEventListener('click', async () => {
    const ok = await dialogo({ titulo: 'Apagar os testes do eSocial?', sub: 'Remove da produção restrita tudo o que esta empresa enviou (inclusive o cadastro do empregador), para recomeçar os testes. Não mexe na produção.', botoes: [{ texto: 'Cancelar', valor: false }, { texto: 'Apagar testes', classe: 'perigo', valor: true }] });
    if (!ok) return;
    limpa.disabled = true;
    msg('Pedindo a limpeza ao eSocial…');
    try { await api(`/escritorio/empresas/${e.id}/esocial/limpar-testes`, { body: {} }); aviso('Testes apagados da produção restrita.'); abaEsocial(d, comp); } catch (err) { msg(esc(err.message), 'erro'); limpa.disabled = false; }
  });
  $$('input[name="esAmb"]').forEach((r) => r.addEventListener('change', () => { $('#esAuto').disabled = r.value !== 'producao' || !r.checked; if ($('#esAuto').disabled) $('#esAuto').checked = false; }));
  $('#esSalvar').addEventListener('click', async (ev) => {
    const amb = ($('input[name="esAmb"]:checked') || {}).value || 'testes';
    if (amb === 'producao' && testes) {
      const ok = await dialogo({ titulo: 'Passar para produção?', sub: 'Faça antes o teste completo no ambiente de testes. Em produção os envios valem de verdade.', botoes: [{ texto: 'Cancelar', valor: false }, { texto: 'Passar para produção', classe: 'primario', valor: true }] });
      if (!ok) return;
    }
    const b = ev.currentTarget;
    b.disabled = true;
    try {
      const r = await api(`/escritorio/empresas/${e.id}/esocial`, { method: 'PUT', body: { comp, ambiente: amb, inicio: $('#esInicio').value, classTrib: $('#esClass').value, fpas: $('#esFpas').value, sindicato: $('#esSind').value, jaCadastrada: $('#esJa').checked, automatico: $('#esAuto').checked } });
      aviso('Configuração do eSocial salva.');
      desenhaEsocial(d, r, comp);
    } catch (err) { aviso(esc(err.message), 'erro'); b.disabled = false; }
  });
}
