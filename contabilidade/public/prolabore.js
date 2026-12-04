// Aba "Pró-labore" da empresa (grupo Impostos): o contador diz quantos salários mínimos
// cada sócio retira e a tela mostra INSS, IRRF, líquido, custo da empresa e o Fator R.
// Usa os auxiliares globais do painel ($, esc, brl, pct, api, aviso, icone).

const numBR = (v) => Number(String(v ?? '').replace(/\./g, '').replace(',', '.'));
const smTxt = (v) => String(v).replace('.', ',');

// Dados que o eSocial pede de cada pessoa (a Receita não fornece CPF de terceiros: vêm do cadastro)
const ES_CAMPOS = {
  socio: [['cpf', 'CPF'], ['nascimento', 'data de nascimento'], ['cbo', 'CBO']],
  empregado: [['cpf', 'CPF'], ['nascimento', 'data de nascimento'], ['sexo', 'sexo'], ['racaCor', 'raça/cor'], ['grauInstr', 'grau de instrução'], ['admissao', 'data de admissão'], ['cargo', 'cargo'], ['cbo', 'CBO'], ['horasSemana', 'horas por semana'], ['jornada', 'jornada']],
};
const ES_EXTRA = { empregado: ['matricula'], socio: [] };
const faltaEs = (p, tipo) => ES_CAMPOS[tipo].filter(([k]) => p[k] == null || p[k] === '').map(([, n]) => n);
const soEs = (p, tipo) => Object.fromEntries([...ES_CAMPOS[tipo].map(([k]) => k), ...ES_EXTRA[tipo]].filter((k) => p[k] != null && p[k] !== '').map((k) => [k, p[k]]));
function botaoEs(p, tipo, i) {
  const falta = faltaEs(p, tipo);
  return falta.length
    ? `<button type="button" class="btn pl-es falta" data-es="${i}" title="Falta: ${esc(falta.join(', '))}">Completar (${falta.length})</button>`
    : `<button type="button" class="btn pl-es ok" data-es="${i}" title="Dados completos para o eSocial">${icone('check')} Completo</button>`;
}
const GRAUS = [['01', 'Analfabeto'], ['02', 'Até o 5º ano incompleto'], ['03', '5º ano completo'], ['04', 'Do 6º ao 9º ano incompleto'], ['05', 'Fundamental completo'], ['06', 'Médio incompleto'], ['07', 'Médio completo'], ['08', 'Superior incompleto'], ['09', 'Superior completo'], ['10', 'Pós-graduação'], ['11', 'Mestrado'], ['12', 'Doutorado']];
const RACAS = [['1', 'Branca'], ['2', 'Preta'], ['3', 'Parda'], ['4', 'Amarela'], ['5', 'Indígena']];
const opcoes = (lista, atual) => `<option value="">Escolha…</option>${lista.map(([v, t]) => `<option value="${v}"${String(atual ?? '') === v ? ' selected' : ''}>${t}</option>`).join('')}`;
const cpfTela = (c) => { const d = String(c || '').replace(/\D/g, ''); return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : d; };
async function editaEs(p, tipo, redesenha) {
  const v = (k) => esc(p[k] ?? '');
  const comum = `
    <label class="campo"><span>CPF</span><input id="esCpf" inputmode="numeric" maxlength="14" value="${esc(cpfTela(p.cpf))}" placeholder="000.000.000-00"></label>
    <label class="campo"><span>Data de nascimento</span><input id="esNasc" type="date" value="${v('nascimento')}"></label>`;
  const corpo = tipo === 'socio' ? `<div class="pl-es-form">${comum}
    <label class="campo"><span>CBO <small>(121010 = diretor geral de empresa)</small></span><input id="esCbo" inputmode="numeric" maxlength="6" value="${esc(p.cbo || '121010')}"></label></div>`
    : `<div class="pl-es-form">${comum}
    <label class="campo"><span>Sexo</span><select id="esSexo">${opcoes([['M', 'Masculino'], ['F', 'Feminino']], p.sexo)}</select></label>
    <label class="campo"><span>Raça/cor</span><select id="esRaca">${opcoes(RACAS, p.racaCor)}</select></label>
    <label class="campo"><span>Grau de instrução</span><select id="esGrau">${opcoes(GRAUS, p.grauInstr)}</select></label>
    <label class="campo"><span>Data de admissão</span><input id="esAdm" type="date" value="${v('admissao')}"></label>
    <label class="campo"><span>Cargo</span><input id="esCargo" maxlength="100" value="${v('cargo')}" placeholder="Ex.: Auxiliar administrativo"></label>
    <label class="campo"><span>CBO do cargo <small>(6 dígitos)</small></span><input id="esCbo" inputmode="numeric" maxlength="6" value="${v('cbo')}" placeholder="Ex.: 411005"></label>
    <label class="campo"><span>Horas por semana</span><input id="esHoras" inputmode="decimal" value="${esc(p.horasSemana ?? 44)}"></label>
    <label class="campo"><span>Matrícula <small>(vazio = automática)</small></span><input id="esMat" maxlength="30" value="${v('matricula')}"></label>
    <label class="campo largo"><span>Jornada</span><input id="esJorn" maxlength="999" value="${esc(p.jornada || 'Segunda a sexta, 08:00 às 12:00 e 13:00 às 17:00; sábado, 08:00 às 12:00')}"></label></div>`;
  const r = await dialogo({
    titulo: `Dados para o eSocial: ${esc(p.nome || (tipo === 'socio' ? 'sócio' : 'funcionário'))}`,
    sub: tipo === 'socio' ? 'O pró-labore vai no eSocial com o CPF, o nascimento e a ocupação do sócio.' : 'O que vai na admissão (S-2200). Os dados pessoais estão no documento do funcionário.',
    corpo,
    botoes: [{ texto: 'Cancelar', valor: null }, { texto: 'Guardar', classe: 'primario', acao: () => {
      const g = (id) => { const el = $(id); return el ? el.value.trim() : undefined; };
      const cpf = g('#esCpf').replace(/\D/g, '');
      if (cpf && cpf.length !== 11) throw new Error('O CPF tem 11 dígitos.');
      const cbo = g('#esCbo').replace(/\D/g, '');
      if (cbo && cbo.length !== 6) throw new Error('O CBO tem 6 dígitos.');
      const novo = { cpf, nascimento: g('#esNasc'), cbo };
      if (tipo === 'empregado') Object.assign(novo, { sexo: g('#esSexo'), racaCor: g('#esRaca'), grauInstr: g('#esGrau'), admissao: g('#esAdm'), cargo: g('#esCargo'), horasSemana: g('#esHoras') ? numBR(g('#esHoras')) : '', jornada: g('#esJorn'), matricula: g('#esMat') });
      return novo;
    } }],
  });
  if (!r) return;
  Object.assign(p, r);
  redesenha();
  aviso('Dados guardados. Clique em Salvar para gravar.');
}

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
  if (!socios.length && !cfg) socios = [{ nome: '', salariosMinimos: 1, dependentes: 0 }];
  // Funcionários (CLT); o total antigo digitado à mão vira uma linha
  let empregados = cfg && cfg.empregados ? cfg.empregados.map((f) => ({ ...f })) : [];
  if (cfg && !empregados.length && cfg.funcionarios > 0) empregados = [{ nome: 'Funcionários (total)', salario: cfg.funcionarios, dependentes: 0 }];

  corpo.innerHTML = `
    ${cfg ? '' : `<p class="msg info">Ainda não há pró-labore nem funcionários cadastrados. Ajuste os sócios (em salários mínimos) e adicione os funcionários; o cálculo aparece na hora. Nada é salvo até você clicar em Salvar.</p>`}
    <section class="card pl-card" aria-labelledby="tPl">
      <div class="card-topo"><h2 id="tPl">Pró-labore dos sócios</h2><small class="suave">Salário mínimo ${V.ano}: ${brl(V.salarioMinimo)}${V.desatualizado ? ` (valores de ${V.ano})` : ''}</small></div>
      <form id="plForm" autocomplete="off">
        <div class="pl-todos">
          <label class="campo"><span>Mesmo valor para todos</span><span class="pl-sm"><input id="plTodos" inputmode="decimal" placeholder="Ex.: 2"> <small>salário(s) mínimo(s)</small></span></label>
          <button type="button" class="btn" id="plAplica">Aplicar</button>
        </div>
        <div class="tabela-rolar"><table class="tabela pl-tabela">
          <thead><tr><th>Sócio</th><th>Salários mínimos</th><th>Dependentes</th><th class="num">Bruto</th><th class="num">INSS</th><th class="num">IRRF</th><th class="num">Líquido</th><th>eSocial</th><th><span class="sr">Remover</span></th></tr></thead>
          <tbody id="plLinhas"></tbody>
        </table></div>
        <button type="button" class="btn" id="plMais">${icone('mais')} Adicionar sócio</button>
      </form>
    </section>
    <section class="card pl-card" aria-labelledby="tFunc">
      <div class="card-topo"><h2 id="tFunc">Funcionários</h2><small class="suave">CLT: INSS, IRRF, FGTS e custo com férias e 13º</small></div>
      <div class="tabela-rolar"><table class="tabela pl-tabela">
        <thead><tr><th>Funcionário</th><th>Salário (R$)</th><th>Dependentes</th><th class="num">INSS</th><th class="num">IRRF</th><th class="num">FGTS</th><th class="num">Líquido</th><th class="num">Custo/mês</th><th>eSocial</th><th><span class="sr">Remover</span></th></tr></thead>
        <tbody id="plFuncs"></tbody>
      </table></div>
      <button type="button" class="btn" id="plMaisF">${icone('mais')} Adicionar funcionário</button>
    </section>
    <section class="card pl-card">
      <form autocomplete="off">
        <div class="pl-extras">
          <label class="campo"><span>Pró-labore pago desde <small>(opcional)</small></span><input id="plInicio" type="month" value="${cfg && cfg.inicio ? cfg.inicio : ''}"></label>
          <label class="campo"><span>Faturamento dos últimos 12 meses (RBT12) <small>(vazio = o da apuração)</small></span><input id="plRbt" inputmode="decimal" placeholder="automático"></label>
        </div>
      </form>
    </section>
    <div id="plResultado"></div>
    <div class="pl-acoes">
      <button type="button" class="btn primario grande" id="plSalvar">${icone('check')} Salvar</button>
      ${cfg ? `<button type="button" class="btn" id="plRemover">Remover tudo</button><small class="suave">Salvo por ${esc(cfg.por || 'Escritório')} em ${new Date(cfg.atualizadoEm).toLocaleDateString('pt-BR')}</small>` : ''}
    </div>`;

  const linhasF = () => {
    $('#plFuncs').innerHTML = empregados.length ? empregados.map((f, i) => `
      <tr data-i="${i}">
        <td><input class="pl-nome" data-k="nome" value="${esc(f.nome)}" placeholder="Nome do funcionário" aria-label="Nome do funcionário"></td>
        <td><input class="pl-num" data-k="salario" inputmode="decimal" value="${f.salario ? smTxt(f.salario) : ''}" placeholder="0,00" aria-label="Salário"></td>
        <td><input class="pl-num" data-k="dependentes" inputmode="numeric" value="${f.dependentes || 0}" aria-label="Dependentes para o IR"></td>
        <td class="num" data-c="inss">—</td><td class="num" data-c="irrf">—</td><td class="num" data-c="fgts">—</td><td class="num" data-c="liquido">—</td><td class="num" data-c="custo">—</td>
        <td>${botaoEs(f, 'empregado', i)}</td>
        <td><button type="button" class="btn-icone" data-rem="${i}" aria-label="Remover funcionário">×</button></td>
      </tr>`).join('') : '<tr><td colspan="10" class="suave">Nenhum funcionário. Clique em Adicionar funcionário.</td></tr>';
  };
  const linhas = () => {
    linhasF();
    $('#plLinhas').innerHTML = socios.length ? socios.map((s, i) => `
      <tr data-i="${i}">
        <td><input class="pl-nome" data-k="nome" value="${esc(s.nome)}" placeholder="Nome do sócio" aria-label="Nome do sócio"></td>
        <td><input class="pl-num" data-k="salariosMinimos" inputmode="decimal" value="${s.salariosMinimos != null ? smTxt(s.salariosMinimos) : ''}" placeholder="${s.valor ? 'valor fixo' : '1'}" aria-label="Salários mínimos"></td>
        <td><input class="pl-num" data-k="dependentes" inputmode="numeric" value="${s.dependentes || 0}" aria-label="Dependentes para o IR"></td>
        <td class="num" data-c="bruto">—</td><td class="num" data-c="inss">—</td><td class="num" data-c="irrf">—</td><td class="num" data-c="liquido">—</td>
        <td>${botaoEs(s, 'socio', i)}</td>
        <td><button type="button" class="btn-icone" data-rem="${i}" aria-label="Remover sócio">×</button></td>
      </tr>`).join('') : '<tr><td colspan="9" class="suave">Nenhum sócio com pró-labore.</td></tr>';
  };
  const pedido = () => ({
    socios: socios.map((s) => ({ nome: s.nome, salariosMinimos: s.salariosMinimos, valor: s.salariosMinimos == null ? s.valor : null, dependentes: s.dependentes, ...soEs(s, 'socio') })),
    empregados: empregados.map((f) => ({ nome: f.nome, salario: f.salario, dependentes: f.dependentes, ...soEs(f, 'empregado') })),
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
    (c.empregados || []).forEach((f, i) => {
      const tr = $(`#plFuncs tr[data-i="${i}"]`);
      if (!tr) return;
      for (const k of ['inss', 'irrf', 'fgts', 'liquido', 'custo']) tr.querySelector(`[data-c="${k}"]`).textContent = brl(f[k]);
      tr.querySelector('[data-c="custo"]').title = `Salário + FGTS${f.patronal ? ' + INSS patronal' : ''} + férias e 13º (${brl(f.provisao)})`;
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
        <div class="kpi"><span>Folha do mês</span><b>${brl(em.proLabore + em.salarios)}</b><small>pró-labore ${brl(em.proLabore)}${em.salarios ? ` · salários ${brl(em.salarios)}` : ''}</small></div>
        <div class="kpi"><span>Guia do INSS (DCTFWeb)</span><b>${brl(em.guiaInss)}</b><small>descontado ${brl(em.inssSocios + em.inssEmpregados)}${em.cpp + em.patronalEmpregados ? ` + patronal ${brl(em.cpp + em.patronalEmpregados)}` : ''}</small></div>
        <div class="kpi"><span>${em.fgts ? 'FGTS e IRRF' : 'IRRF'}</span><b>${brl(em.fgts + em.irrf)}</b><small>${em.fgts ? `FGTS Digital ${brl(em.fgts)} · IRRF ${brl(em.irrf)}` : 'retido na fonte'}</small></div>
        <div class="kpi"><span>Custo da empresa</span><b>${brl(em.custoMensal)}</b><small>${em.provisao ? `com férias e 13º (${brl(em.provisao)}) · ` : ''}${brl(em.custoAnual)} por ano</small></div>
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
    const es = ev.target.closest('[data-es]');
    if (es) { editaEs(socios[+es.dataset.es], 'socio', () => { linhas(); recalcula(); }); return; }
    if (!b) return;
    socios.splice(+b.dataset.rem, 1);
    linhas(); recalcula();
  });
  $('#plFuncs').addEventListener('input', (ev) => {
    const tr = ev.target.closest('tr');
    const k = ev.target.dataset.k;
    if (!tr || !k) return;
    const f = empregados[+tr.dataset.i];
    if (k === 'nome') f.nome = ev.target.value;
    else if (k === 'dependentes') f.dependentes = Math.max(0, Math.floor(numBR(ev.target.value) || 0));
    else f.salario = numBR(ev.target.value) || 0;
    recalcula();
  });
  $('#plFuncs').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-rem]');
    const es = ev.target.closest('[data-es]');
    if (es) { editaEs(empregados[+es.dataset.es], 'empregado', () => { linhasF(); recalcula(); }); return; }
    if (!b) return;
    empregados.splice(+b.dataset.rem, 1);
    linhasF(); recalcula();
  });
  $('#plMaisF').addEventListener('click', () => { empregados.push({ nome: '', salario: V.salarioMinimo, dependentes: 0 }); linhasF(); recalcula(); $('#plFuncs tr:last-child input').focus(); });
  $('#plMais').addEventListener('click', () => { socios.push({ nome: '', salariosMinimos: 1, dependentes: 0 }); linhas(); recalcula(); });
  $('#plAplica').addEventListener('click', () => {
    const n = numBR($('#plTodos').value);
    if (!(n > 0)) { aviso('Informe quantos salários mínimos.', 'erro'); return; }
    socios = socios.map((s) => ({ ...s, salariosMinimos: n, valor: null }));
    linhas(); recalcula();
  });
  ['#plInicio', '#plRbt'].forEach((s) => $(s).addEventListener('input', recalcula));
  $('#plSalvar').addEventListener('click', async (ev) => {
    const b = ev.currentTarget;
    b.disabled = true;
    try {
      const p = pedido();
      delete p.rbt12;
      await api(`/escritorio/empresas/${e.id}/prolabore`, { method: 'PUT', body: p });
      aviso('Folha salva. O DAS e os prazos já usam estes valores.');
      abaProlabore(d);
    } catch (err) { aviso(esc(err.message), 'erro'); b.disabled = false; }
  });
  const rem = $('#plRemover');
  if (rem) rem.addEventListener('click', async () => {
    const ok = await dialogo({ titulo: 'Remover pró-labore e funcionários?', sub: 'Apaga o pró-labore e os funcionários desta empresa. O DAS volta a usar o anexo padrão.', botoes: [{ texto: 'Cancelar', valor: false }, { texto: 'Remover', classe: 'perigo', valor: true }] });
    if (!ok) return;
    try { await api(`/escritorio/empresas/${e.id}/prolabore`, { method: 'DELETE' }); aviso('Pró-labore removido.'); abaProlabore(d); } catch (err) { aviso(esc(err.message), 'erro'); }
  });
}
