// Aba "Pró-labore" da empresa (grupo Impostos): o contador diz quantos salários mínimos
// cada sócio retira e a tela mostra INSS, IRRF, líquido, custo da empresa e o Fator R.
// Usa os auxiliares globais do painel ($, esc, brl, pct, api, aviso, icone).

const numBR = (v) => Number(String(v ?? '').replace(/\./g, '').replace(',', '.'));
const smTxt = (v) => String(v).replace('.', ',');

async function abaProlabore(d) {
  const e = d.empresa;
  const corpo = $('#abaCorpo');
  if (e.regime === 'MEI') { corpo.innerHTML = '<div class="card vazio">Empresa MEI não tem pró-labore: o MEI recolhe o DAS-MEI fixo.</div>'; return; }
  corpo.innerHTML = '<p class="vazio">Carregando…</p>';
  let info;
  try { info = await api(`/escritorio/empresas/${e.id}/prolabore`); } catch (err) { corpo.innerHTML = `<p class="msg erro">${esc(err.message)}</p>`; return; }
  const V = info.valores;
  const cfg = info.config;
  const daReceita = info.sociosReceita || [];
  const adms = daReceita.filter((s) => /administrador/i.test(s.qualificacao || ''));
  let socios = cfg ? cfg.socios.map((s) => ({ ...s }))
    : (adms.length ? adms : daReceita).map((s) => ({ nome: s.nome, salariosMinimos: 1, dependentes: 0 }));
  if (!socios.length) socios = [{ nome: '', salariosMinimos: 1, dependentes: 0 }];

  corpo.innerHTML = `
    ${cfg ? '' : `<p class="msg info">Ainda não há pró-labore cadastrado. Ajuste os sócios e quantos salários mínimos cada um retira; o cálculo aparece na hora. Nada é salvo até você clicar em Salvar.</p>`}
    <section class="card pl-card" aria-labelledby="tPl">
      <div class="card-topo"><h2 id="tPl">Pró-labore dos sócios</h2><small class="suave">Salário mínimo ${V.ano}: ${brl(V.salarioMinimo)}${V.desatualizado ? ` (valores de ${V.ano})` : ''}</small></div>
      <form id="plForm" autocomplete="off">
        <div class="pl-todos">
          <label class="campo"><span>Mesmo valor para todos</span><span class="pl-sm"><input id="plTodos" inputmode="decimal" placeholder="Ex.: 2"> <small>salário(s) mínimo(s)</small></span></label>
          <button type="button" class="btn" id="plAplica">Aplicar</button>
        </div>
        <div class="tabela-rolar"><table class="tabela pl-tabela">
          <thead><tr><th>Sócio</th><th>Salários mínimos</th><th>Dependentes</th><th class="num">Bruto</th><th class="num">INSS</th><th class="num">IRRF</th><th class="num">Líquido</th><th><span class="sr">Remover</span></th></tr></thead>
          <tbody id="plLinhas"></tbody>
        </table></div>
        <button type="button" class="btn" id="plMais">${icone('mais')} Adicionar sócio</button>
        <div class="pl-extras">
          <label class="campo"><span>Salários dos funcionários por mês (R$) <small>(opcional, entra no Fator R)</small></span><input id="plFunc" inputmode="decimal" placeholder="0,00" value="${cfg && cfg.funcionarios ? smTxt(cfg.funcionarios) : ''}"></label>
          <label class="campo"><span>Pró-labore pago desde <small>(opcional)</small></span><input id="plInicio" type="month" value="${cfg && cfg.inicio ? cfg.inicio : ''}"></label>
          <label class="campo"><span>Faturamento dos últimos 12 meses (RBT12) <small>(vazio = o da apuração)</small></span><input id="plRbt" inputmode="decimal" placeholder="automático"></label>
        </div>
      </form>
    </section>
    <div id="plResultado"></div>
    <div class="pl-acoes">
      <button type="button" class="btn primario grande" id="plSalvar">${icone('check')} Salvar pró-labore</button>
      ${cfg ? `<button type="button" class="btn" id="plRemover">Remover pró-labore</button><small class="suave">Salvo por ${esc(cfg.por || 'Escritório')} em ${new Date(cfg.atualizadoEm).toLocaleDateString('pt-BR')}</small>` : ''}
    </div>`;

  const linhas = () => {
    $('#plLinhas').innerHTML = socios.map((s, i) => `
      <tr data-i="${i}">
        <td><input class="pl-nome" data-k="nome" value="${esc(s.nome)}" placeholder="Nome do sócio" aria-label="Nome do sócio"></td>
        <td><input class="pl-num" data-k="salariosMinimos" inputmode="decimal" value="${s.salariosMinimos != null ? smTxt(s.salariosMinimos) : ''}" placeholder="${s.valor ? 'valor fixo' : '1'}" aria-label="Salários mínimos"></td>
        <td><input class="pl-num" data-k="dependentes" inputmode="numeric" value="${s.dependentes || 0}" aria-label="Dependentes para o IR"></td>
        <td class="num" data-c="bruto">—</td><td class="num" data-c="inss">—</td><td class="num" data-c="irrf">—</td><td class="num" data-c="liquido">—</td>
        <td>${socios.length > 1 ? `<button type="button" class="btn-icone" data-rem="${i}" aria-label="Remover sócio">×</button>` : ''}</td>
      </tr>`).join('');
  };
  const pedido = () => ({
    socios: socios.map((s) => ({ nome: s.nome, salariosMinimos: s.salariosMinimos, valor: s.salariosMinimos == null ? s.valor : null, dependentes: s.dependentes })),
    funcionarios: $('#plFunc').value ? numBR($('#plFunc').value) : 0,
    inicio: $('#plInicio').value || null,
    rbt12: $('#plRbt').value ? numBR($('#plRbt').value) : null,
  });

  let tempo;
  let ultimo;
  const recalcula = () => {
    clearTimeout(tempo);
    tempo = setTimeout(async () => {
      const pedidoAtual = pedido();
      ultimo = pedidoAtual;
      try {
        const r = await api(`/escritorio/empresas/${e.id}/prolabore/simular`, { body: pedidoAtual });
        if (ultimo === pedidoAtual) mostra(r.calculo);
      } catch (err) { $('#plResultado').innerHTML = `<p class="msg erro">${esc(err.message)}</p>`; }
    }, 250);
  };

  const mostra = (c) => {
    c.socios.forEach((s, i) => {
      const tr = $(`#plLinhas tr[data-i="${i}"]`);
      if (!tr) return;
      for (const k of ['bruto', 'inss', 'irrf', 'liquido']) tr.querySelector(`[data-c="${k}"]`).textContent = brl(s[k]);
      tr.querySelector('[data-c="irrf"]').title = s.irDispensado ? 'Abaixo de R$ 10: não é retido' : s.reducao ? `IR da tabela ${brl(s.irTabela)} − redução de 2026 ${brl(s.reducao)}` : '';
    });
    const em = c.empresa;
    const fr = c.fatorR;
    let blocoFator = '';
    if (fr && fr.sujeito && fr.fator != null) {
      const ok = fr.anexo === 'III';
      blocoFator = `
        <section class="card pl-fator ${ok ? 'ok' : 'atencao'}" aria-labelledby="tFr">
          <div class="card-topo"><h2 id="tFr">Fator R</h2><span class="chip ${ok ? 'ok' : 'atencao'}">Anexo ${fr.anexo}</span></div>
          <div class="pl-fator-num"><b>${pct(fr.fator)}</b><small>folha de 12 meses ${brl(fr.folha12)} ÷ faturamento ${brl(fr.rbt12)} · mínimo 28%</small></div>
          <div class="pl-compara">
            <div><span>DAS dos serviços no Anexo III</span><b>${brl(fr.dasIII)}</b><small>${pct(fr.aliquotaIII)} ao mês</small></div>
            <div><span>DAS dos serviços no Anexo V</span><b>${brl(fr.dasV)}</b><small>${pct(fr.aliquotaV)} ao mês</small></div>
          </div>
          ${ok
            ? `<p class="msg ok">Com este pró-labore a empresa fica no Anexo III. Para não cair para o V, o pró-labore total não pode ficar abaixo de ${brl(fr.minimo.totalMensal)} por mês.</p>`
            : `<p class="msg atencao">Para ir ao Anexo III: ${smTxt(fr.minimo.salariosMinimosPorSocio)} salário(s) mínimo(s) por sócio (${brl(fr.minimo.porSocio)}). O DAS cai cerca de ${brl(fr.diferencaMes)} por mês e o INSS e IR a mais somam ${brl(fr.custoExtraMes)}: economia de ${brl(fr.economiaMes)} por mês.</p>
               <button type="button" class="btn primario" id="plUsaMin">Usar ${smTxt(fr.minimo.salariosMinimosPorSocio)} salário(s) mínimo(s) por sócio</button>`}
        </section>`;
    } else if (fr && fr.sujeito) {
      blocoFator = '<section class="card"><h2>Fator R</h2><p class="suave">Sem faturamento dos últimos 12 meses no sistema. Informe o RBT12 acima para simular.</p></section>';
    } else if (fr && !fr.sujeito) {
      blocoFator = '<p class="msg info">A atividade principal desta empresa não depende do Fator R: o pró-labore não muda o anexo do Simples.</p>';
    }
    $('#plResultado').innerHTML = `
      <section class="kpis quatro" aria-label="Resumo do pró-labore">
        <div class="kpi"><span>Pró-labore total</span><b>${brl(em.proLabore)}</b><small>líquido para os sócios ${brl(em.liquido)}</small></div>
        <div class="kpi"><span>Guia do INSS (DCTFWeb)</span><b>${brl(em.guiaInss)}</b><small>${em.cpp ? `11% dos sócios + ${brl(em.cpp)} patronal` : '11% descontado dos sócios'}</small></div>
        <div class="kpi"><span>IRRF</span><b>${brl(em.irrf)}</b><small>retido na fonte</small></div>
        <div class="kpi"><span>Custo da empresa</span><b>${brl(em.custoMensal)}</b><small>${brl(em.custoAnual)} por ano</small></div>
      </section>
      ${em.motivoCpp ? `<p class="suave pl-nota">${esc(em.motivoCpp)}</p>` : ''}
      ${blocoFator}
      ${c.avisos.filter((a) => !/^Fator R em/.test(a)).map((a) => `<p class="msg atencao">${esc(a)}</p>`).join('')}
      <p class="suave pl-nota">${esc(c.vencimento)} Teto do INSS ${brl(c.valores.tetoInss)}; dedução por dependente ${brl(c.valores.dependente)}; desconto simplificado ${brl(c.valores.simplificado)}, usado quando é melhor que INSS + dependentes.</p>`;
    const usa = $('#plUsaMin');
    if (usa) usa.addEventListener('click', () => {
      socios = socios.map((s) => ({ ...s, salariosMinimos: Math.max(Number(s.salariosMinimos) || 0, fr.minimo.salariosMinimosPorSocio), valor: null }));
      linhas(); recalcula();
    });
  };

  linhas();
  recalcula();
  $('#plLinhas').addEventListener('input', (ev) => {
    const tr = ev.target.closest('tr');
    const k = ev.target.dataset.k;
    if (!tr || !k) return;
    const s = socios[+tr.dataset.i];
    if (k === 'nome') s.nome = ev.target.value;
    else if (k === 'dependentes') s.dependentes = Math.max(0, Math.floor(numBR(ev.target.value) || 0));
    else { const v = ev.target.value.trim(); s.salariosMinimos = v === '' ? null : numBR(v); if (v !== '') s.valor = null; }
    recalcula();
  });
  $('#plLinhas').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-rem]');
    if (!b) return;
    socios.splice(+b.dataset.rem, 1);
    linhas(); recalcula();
  });
  $('#plMais').addEventListener('click', () => { socios.push({ nome: '', salariosMinimos: 1, dependentes: 0 }); linhas(); recalcula(); });
  $('#plAplica').addEventListener('click', () => {
    const n = numBR($('#plTodos').value);
    if (!(n > 0)) { aviso('Informe quantos salários mínimos.', 'erro'); return; }
    socios = socios.map((s) => ({ ...s, salariosMinimos: n, valor: null }));
    linhas(); recalcula();
  });
  ['#plFunc', '#plInicio', '#plRbt'].forEach((s) => $(s).addEventListener('input', recalcula));
  $('#plSalvar').addEventListener('click', async (ev) => {
    const b = ev.currentTarget;
    b.disabled = true;
    try {
      const p = pedido();
      delete p.rbt12;
      await api(`/escritorio/empresas/${e.id}/prolabore`, { method: 'PUT', body: p });
      aviso('Pró-labore salvo. O DAS e os prazos já usam estes valores.');
      abaProlabore(d);
    } catch (err) { aviso(esc(err.message), 'erro'); b.disabled = false; }
  });
  const rem = $('#plRemover');
  if (rem) rem.addEventListener('click', async () => {
    const ok = await dialogo({ titulo: 'Remover o pró-labore?', sub: 'O DAS volta a usar o anexo padrão e os prazos do pró-labore somem da agenda.', botoes: [{ texto: 'Cancelar', valor: false }, { texto: 'Remover', classe: 'perigo', valor: true }] });
    if (!ok) return;
    try { await api(`/escritorio/empresas/${e.id}/prolabore`, { method: 'DELETE' }); aviso('Pró-labore removido.'); abaProlabore(d); } catch (err) { aviso(esc(err.message), 'erro'); }
  });
}
