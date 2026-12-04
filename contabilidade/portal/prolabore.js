// Pró-labore dos sócios: INSS, IRRF, custo da empresa e efeito no Fator R do Simples Nacional.
// O contador informa quantos salários mínimos cada sócio retira; o resto sai daqui.
// Regras: Lei 8.212/91, art. 21 e 22 (INSS 11% do sócio; 20% patronal só fora do Simples ou no Anexo IV);
// Lei 15.191/2025 (tabela mensal do IRRF) e Lei 15.270/2025 (redução até R$ 5.000 a partir de 2026);
// LC 123/2006, art. 18, §5º-J e §5º-M (Fator R: folha de 12 meses ÷ RBT12, 28% ou mais = Anexo III).
// VALORES precisa ser conferido e atualizado a cada virada de ano.
const { aliquotaEfetiva, REGRAS } = require('../public/tributos');
const { FATOR_R } = require('../radar');

const r2 = (v) => Math.round(v * 100) / 100;
const so = (s) => String(s || '').replace(/\D/g, '');

const VALORES = {
  2026: {
    salarioMinimo: 1621.0,
    tetoInss: 8475.55,
    aliquotaInss: 0.11,
    // INSS do empregado (progressivo): [até, alíquota]
    inssEmpregado: [[1621.0, 0.075], [2902.84, 0.09], [4354.27, 0.12], [8475.55, 0.14]],
    // [até, alíquota, parcela a deduzir]
    irrf: [[2428.8, 0, 0], [2826.65, 0.075, 182.16], [3751.05, 0.15, 394.16], [4664.68, 0.225, 675.49], [Infinity, 0.275, 908.73]],
    dependente: 189.59,
    simplificado: 607.2,
    redutor: { zeraAte: 5000, reducaoMax: 312.89, ate: 7350, fixo: 978.62, fator: 0.133145 },
    retencaoMinima: 10,
  },
};
const CPP = 0.2;
const RAT_IV = 0.03; // RAT estimado no Anexo IV (o real varia de 1% a 3% x FAP)
const PROVISAO = 1 / 12 + (1 / 12) * (4 / 3); // 13º + férias com 1/3, por mês
const FGTS = 0.08;
const LIMITE_FATOR = REGRAS.simples.fatorR || 0.28;

function valoresDe(ano) {
  const anos = Object.keys(VALORES).map(Number).sort((a, b) => a - b);
  const usado = anos.filter((a) => a <= ano).pop() || anos[0];
  return { ano: usado, ...VALORES[usado], desatualizado: usado !== ano };
}

const sujeitoFatorR = (cnae) => { const c = so(cnae); return !!c && FATOR_R.some((p) => c.startsWith(p)); };

// Regime para o pró-labore: MEI não tem; fora do Simples ou Anexo IV a empresa paga 20% de CPP
function regimeDe(u, anexoServicos) {
  const e = u.empresa || {};
  if (e.mei) return { tipo: 'mei', pagaCpp: false };
  if (e.simples) return { tipo: 'simples', pagaCpp: anexoServicos === 'IV' };
  return { tipo: 'normal', pagaCpp: true };
}

// INSS e IRRF de um sócio, sobre o valor bruto do mês
function calculaSocio(bruto, dependentes, V) {
  const inss = r2(Math.min(bruto, V.tetoInss) * V.aliquotaInss);
  return irDe(bruto, inss, dependentes, V);
}
function inssEmpregado(sal, V) {
  let t = 0;
  let ant = 0;
  for (const [ate, al] of V.inssEmpregado) { if (sal > ant) t += (Math.min(sal, ate) - ant) * al; ant = ate; }
  return r2(t);
}
function calculaEmpregado(salario, dependentes, V) {
  const c = irDe(salario, inssEmpregado(salario, V), dependentes, V);
  return { ...c, fgts: r2(salario * FGTS) };
}
function irDe(bruto, inss, dependentes, V) {
  const legal = r2(inss + dependentes * V.dependente);
  const simplificado = V.simplificado > legal;
  const deducao = simplificado ? V.simplificado : legal;
  const base = Math.max(0, r2(bruto - deducao));
  const [, al, pd] = V.irrf.find(([ate]) => base <= ate);
  const irTabela = Math.max(0, r2(base * al - pd));
  let reducao = 0;
  if (V.redutor && irTabela > 0) {
    const R = V.redutor;
    if (bruto <= R.zeraAte) reducao = Math.min(irTabela, R.reducaoMax);
    else if (bruto <= R.ate) reducao = Math.min(irTabela, Math.max(0, r2(R.fixo - R.fator * bruto)));
  }
  let irrf = r2(irTabela - reducao);
  const dispensado = irrf > 0 && irrf <= V.retencaoMinima;
  if (dispensado) irrf = 0;
  return {
    bruto: r2(bruto), inss, deducao: r2(deducao), simplificado, baseIr: base, aliquotaIr: al, irTabela, reducao: r2(reducao), irrf,
    irDispensado: dispensado, liquido: r2(bruto - inss - irrf), abaixoDoMinimo: bruto < V.salarioMinimo - 0.005,
  };
}

// INSS patronal sobre os empregados (CPP + RAT + terceiros); no Simples só no Anexo IV (CPP + RAT)
const patronalEmpregados = (reg) => (reg.tipo === 'normal' ? CPP + REGRAS.folha.ratTerceiros : reg.pagaCpp ? CPP + RAT_IV : 0);

// Valor bruto de um sócio: salários mínimos do ano ou um valor fixo
const brutoDe = (s, V) => r2(s.salariosMinimos != null && s.salariosMinimos !== '' ? Number(s.salariosMinimos) * V.salarioMinimo : Number(s.valor || 0));

// Valida e normaliza o que o contador mandou
// ---------- Dados para o eSocial (opcionais para o cálculo) ----------
const cpfValido = (c) => {
  const d = so(c);
  if (d.length !== 11 || new Set(d).size === 1) return false;
  const dv = (n) => { let t = 0; for (let i = 0; i < n; i++) t += Number(d[i]) * (n + 1 - i); const r = (t * 10) % 11; return r === 10 ? 0 : r; };
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
};
const dataOk = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(v));
const CAMPOS_SOCIO = ['cpf', 'nascimento', 'cbo'];
const CAMPOS_EMPREGADO = ['cpf', 'nascimento', 'sexo', 'racaCor', 'grauInstr', 'admissao', 'cargo', 'cbo', 'horasSemana', 'jornada', 'matricula'];
// Valida e limpa os dados de eSocial de uma pessoa; devolve { dados, erros }
function dadosEsocial(x, tipo, nome) {
  const r = {};
  const erros = [];
  const t = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
  if (x.cpf) { r.cpf = so(x.cpf).slice(0, 11); if (!cpfValido(r.cpf)) erros.push(`${nome}: CPF inválido.`); }
  if (x.nascimento) { if (dataOk(x.nascimento) && x.nascimento > '1890-01-01') r.nascimento = x.nascimento; else erros.push(`${nome}: data de nascimento inválida.`); }
  if (x.cbo) { r.cbo = so(x.cbo).slice(0, 6); if (r.cbo.length !== 6) erros.push(`${nome}: o CBO tem 6 dígitos.`); }
  if (tipo === 'empregado') {
    if (x.sexo) { if (['M', 'F'].includes(x.sexo)) r.sexo = x.sexo; else erros.push(`${nome}: sexo inválido.`); }
    if (x.racaCor) { const v = Number(x.racaCor); if (v >= 1 && v <= 5) r.racaCor = v; else erros.push(`${nome}: raça/cor inválida.`); }
    if (x.grauInstr) { const v = String(x.grauInstr).padStart(2, '0'); if (/^(0[1-9]|1[0-2])$/.test(v)) r.grauInstr = v; else erros.push(`${nome}: grau de instrução inválido.`); }
    if (x.admissao) { if (dataOk(x.admissao)) r.admissao = x.admissao; else erros.push(`${nome}: data de admissão inválida.`); }
    if (r.admissao && r.nascimento && r.admissao <= r.nascimento) erros.push(`${nome}: admissão antes do nascimento.`);
    if (x.cargo) r.cargo = t(x.cargo, 100);
    if (x.horasSemana !== undefined && x.horasSemana !== '' && x.horasSemana !== null) { const h = Number(String(x.horasSemana).replace(',', '.')); if (h > 0 && h <= 44) r.horasSemana = h; else erros.push(`${nome}: horas por semana entre 1 e 44.`); }
    if (x.jornada) r.jornada = t(x.jornada, 999);
    if (x.matricula) r.matricula = t(x.matricula, 30);
  }
  return { dados: r, erros };
}
// O que falta para mandar a pessoa ao eSocial
function faltaEsocial(x, tipo) {
  const nomes = { cpf: 'CPF', nascimento: 'data de nascimento', cbo: 'CBO', sexo: 'sexo', racaCor: 'raça/cor', grauInstr: 'grau de instrução', admissao: 'data de admissão', cargo: 'cargo', horasSemana: 'horas por semana', jornada: 'descrição da jornada' };
  const precisa = tipo === 'socio' ? ['cpf', 'nascimento', 'cbo'] : ['cpf', 'nascimento', 'sexo', 'racaCor', 'grauInstr', 'admissao', 'cargo', 'cbo', 'horasSemana', 'jornada'];
  return precisa.filter((k) => x[k] == null || x[k] === '').map((k) => nomes[k]);
}

function normaliza(corpo) {
  const erros = [];
  const socios = (Array.isArray(corpo.socios) ? corpo.socios : []).slice(0, 20).map((s, i) => {
    const sm = s.salariosMinimos === '' || s.salariosMinimos == null ? null : Number(String(s.salariosMinimos).replace(',', '.'));
    const valor = s.valor === '' || s.valor == null ? null : Number(String(s.valor).replace(',', '.'));
    const nome = String(s.nome || '').trim().slice(0, 120);
    if (!nome) erros.push(`Sócio ${i + 1}: falta o nome.`);
    if (sm == null && valor == null) erros.push(`${nome || `Sócio ${i + 1}`}: informe quantos salários mínimos ou o valor.`);
    if (sm != null && !(sm > 0 && sm <= 100)) erros.push(`${nome || `Sócio ${i + 1}`}: quantidade de salários mínimos inválida.`);
    if (valor != null && sm == null && !(valor > 0 && valor <= 1e6)) erros.push(`${nome || `Sócio ${i + 1}`}: valor inválido.`);
    const dep = Math.max(0, Math.min(20, Math.floor(Number(s.dependentes) || 0)));
    const cpf = so(s.cpf).slice(0, 11);
    const es = dadosEsocial({ ...s, cpf }, 'socio', nome || `Sócio ${i + 1}`);
    erros.push(...es.erros);
    return { nome, cpf: es.dados.cpf || '', salariosMinimos: sm != null ? r2(sm) : null, valor: sm != null ? null : r2(valor || 0), dependentes: dep, ...(es.dados.nascimento ? { nascimento: es.dados.nascimento } : {}), ...(es.dados.cbo ? { cbo: es.dados.cbo } : {}) };
  });
  const empregados = (Array.isArray(corpo.empregados) ? corpo.empregados : []).slice(0, 200).map((f, i) => {
    const nome = String(f.nome || '').trim().slice(0, 120);
    const salario = Number(String(f.salario ?? '').replace(',', '.'));
    if (!nome) erros.push(`Funcionário ${i + 1}: falta o nome.`);
    if (!(salario > 0 && salario <= 1e6)) erros.push(`${nome || `Funcionário ${i + 1}`}: informe o salário.`);
    const es = dadosEsocial(f, 'empregado', nome || `Funcionário ${i + 1}`);
    erros.push(...es.erros);
    return { nome, salario: r2(salario || 0), dependentes: Math.max(0, Math.min(20, Math.floor(Number(f.dependentes) || 0))), ...es.dados };
  });
  if (!socios.length && !empregados.length) erros.push('Informe pelo menos um sócio ou funcionário.');
  const cpfs = [...socios, ...empregados].map((x) => x.cpf).filter(Boolean);
  if (new Set(cpfs).size !== cpfs.length) erros.push('O mesmo CPF aparece em duas pessoas.');
  const funcionarios = Math.max(0, r2(Number(String(corpo.funcionarios || 0).replace(',', '.')) || 0));
  const inicio = /^\d{4}-\d{2}$/.test(String(corpo.inicio || '')) ? corpo.inicio : null;
  return { erros, config: { socios, empregados, funcionarios, inicio } };
}

// Folha mensal que entra no Fator R: pró-labore + salários + FGTS (+ CPP quando paga)
function folhaMensal(config, V, pagaCpp, patronal = 0) {
  const pl = (config.socios || []).reduce((t, s) => t + brutoDe(s, V), 0);
  const emp = (config.empregados || []).reduce((t, f) => t + f.salario, 0);
  // Empregados: salário + FGTS + patronal, com o 13º distribuído no ano (13/12)
  return r2(pl * (pagaCpp ? 1 + CPP : 1) + emp * (1 + FGTS + patronal) * (13 / 12) + (config.funcionarios || 0) * (1 + FGTS));
}

// Folha do mês para o PGDAS-D (remunerações + FGTS + CPP), pelo pró-labore e funcionários cadastrados
function folhaDoMes(u, comp, anexoServicos) {
  if (!u.prolabore || (u.prolabore.inicio && u.prolabore.inicio > comp)) return 0;
  const reg = regimeDe(u, anexoServicos);
  return folhaMensal(u.prolabore, valoresDe(Number(comp.slice(0, 4))), reg.pagaCpp, patronalEmpregados(reg));
}

// Fator R de uma competência da apuração (usado no cálculo do DAS)
function fatorDaApuracao(u, comp, rb, anexoServicos) {
  if (!u.prolabore || !u.empresa || !u.empresa.simples || u.empresa.mei || !sujeitoFatorR(u.empresa.cnae)) return null;
  if (!(rb && rb.valor > 0)) return null;
  const V = valoresDe(Number(comp.slice(0, 4)));
  const reg = regimeDe(u, anexoServicos);
  const mensal = folhaMensal(u.prolabore, V, reg.pagaCpp, patronalEmpregados(reg));
  // Início de atividade: o RBT12 já é proporcional (média × 12); a folha segue a mesma regra
  let meses = 12;
  if (!/^Início|^Primeiro/.test(rb.regra || '') && u.prolabore.inicio && u.prolabore.inicio < comp) {
    const [a, m] = comp.split('-').map(Number);
    const [ai, mi] = u.prolabore.inicio.split('-').map(Number);
    meses = Math.min(12, (a - ai) * 12 + (m - mi));
  } else if (u.prolabore.inicio && u.prolabore.inicio >= comp) meses = 0;
  const folha12 = r2(mensal * meses);
  const fator = folha12 / rb.valor;
  return { fator: Math.round(fator * 10000) / 10000, folha12, anexo: fator >= LIMITE_FATOR ? 'III' : 'V' };
}

// Cálculo completo para a tela e para o chat
function calcula(u, config, { rbt12 = 0, receitaMes = 0, anexoServicos = 'III', ano = new Date().getFullYear() } = {}) {
  const V = valoresDe(ano);
  const reg = regimeDe(u, anexoServicos);
  const avisos = [];
  if (reg.tipo === 'mei') avisos.push('Empresa MEI não tem pró-labore: o MEI recolhe o DAS-MEI fixo.');
  if (V.desatualizado) avisos.push(`Valores legais de ${ano} ainda não cadastrados: o cálculo usa os de ${V.ano}.`);
  const socios = config.socios.map((s) => {
    const c = calculaSocio(brutoDe(s, V), s.dependentes || 0, V);
    if (c.abaixoDoMinimo) avisos.push(`${s.nome}: pró-labore abaixo do salário mínimo (R$ ${V.salarioMinimo.toFixed(2).replace('.', ',')}). O INSS não aceita contribuição menor.`);
    return { ...s, ...c };
  });
  const patronal = patronalEmpregados(reg);
  const empregados = (config.empregados || []).map((f) => {
    const c = calculaEmpregado(f.salario, f.dependentes || 0, V);
    if (f.salario < V.salarioMinimo - 0.005) avisos.push(`${f.nome}: salário abaixo do mínimo (${V.salarioMinimo.toFixed(2).replace('.', ',')}). Confira se é meio período.`);
    const encargos = r2(c.fgts + f.salario * patronal);
    const provisao = r2(f.salario * PROVISAO * (1 + FGTS + patronal));
    return { ...f, ...c, patronal: r2(f.salario * patronal), custo: r2(f.salario + encargos + provisao), provisao };
  });
  const tot = (k) => r2(socios.reduce((t, s) => t + s[k], 0));
  const totE = (k) => r2(empregados.reduce((t, f) => t + f[k], 0));
  const bruto = tot('bruto');
  const cpp = reg.pagaCpp ? r2(bruto * CPP) : 0;
  const custoEmp = totE('custo');
  const empresa = {
    proLabore: bruto, inssSocios: tot('inss'), irrf: r2(tot('irrf') + totE('irrf')), liquido: tot('liquido'), cpp,
    salarios: totE('salario'), inssEmpregados: totE('inss'), fgts: totE('fgts'), patronalEmpregados: totE('patronal'), provisao: totE('provisao'),
    guiaInss: r2(tot('inss') + cpp + totE('inss') + totE('patronal')), custoMensal: r2(bruto + cpp + custoEmp), custoAnual: r2((bruto + cpp + custoEmp) * 12),
    pagaCpp: reg.pagaCpp, motivoCpp: reg.pagaCpp ? (reg.tipo === 'normal' ? 'Fora do Simples: 20% de INSS patronal sobre o pró-labore.' : 'Anexo IV do Simples: 20% de INSS patronal sobre o pró-labore.') : (reg.tipo === 'simples' ? 'No Simples (anexos I, II, III e V) o INSS patronal já está dentro do DAS.' : ''),
  };
  let fatorR = null;
  if (reg.tipo === 'simples' && sujeitoFatorR(u.empresa && u.empresa.cnae)) {
    const mensal = folhaMensal(config, V, reg.pagaCpp, patronal);
    const folha12 = r2(mensal * 12);
    fatorR = { sujeito: true, folhaMensal: mensal, folha12, rbt12: r2(rbt12), limite: LIMITE_FATOR };
    if (rbt12 > 0) {
      const f = folha12 / rbt12;
      const aIII = aliquotaEfetiva('III', rbt12);
      const aV = aliquotaEfetiva('V', rbt12);
      const rec = receitaMes > 0 ? receitaMes : rbt12 / 12;
      // Pró-labore total mínimo para chegar a 28%
      const minTotal = Math.max(0, r2((LIMITE_FATOR * rbt12) / 12 - (mensal - (config.socios || []).reduce((t, s) => t + brutoDe(s, V), 0) * (reg.pagaCpp ? 1 + CPP : 1))));
      const n = config.socios.length || 1;
      const porSocio = Math.max(V.salarioMinimo, Math.ceil((minTotal / n) * 100) / 100);
      const smPorSocio = Math.ceil((porSocio / V.salarioMinimo) * 100) / 100;
      // Quanto custaria subir o pró-labore até o mínimo (INSS + IR a mais) x quanto o DAS cai
      const atual = socios.reduce((t, s) => t + s.inss + s.irrf, 0);
      const comMinimo = config.socios.reduce((t, s) => {
        const b = Math.max(brutoDe(s, V), porSocio);
        const c = calculaSocio(b, s.dependentes || 0, V);
        return t + c.inss + c.irrf;
      }, 0);
      Object.assign(fatorR, {
        fator: Math.round(f * 10000) / 10000, anexo: f >= LIMITE_FATOR ? 'III' : 'V',
        aliquotaIII: aIII, aliquotaV: aV, receitaMes: r2(rec),
        dasIII: r2(rec * aIII), dasV: r2(rec * aV), diferencaMes: r2(rec * (aV - aIII)),
        minimo: { totalMensal: minTotal, porSocio: r2(porSocio), salariosMinimosPorSocio: smPorSocio },
        custoExtraMes: r2(Math.max(0, comMinimo - atual)),
        economiaMes: f >= LIMITE_FATOR ? 0 : r2(rec * (aV - aIII) - Math.max(0, comMinimo - atual)),
      });
      if (f < LIMITE_FATOR) avisos.push(`Fator R em ${(f * 100).toFixed(1).replace('.', ',')}%: os serviços caem no Anexo V. Com ${String(smPorSocio).replace('.', ',')} salário(s) mínimo(s) por sócio vai para o Anexo III.`);
    } else avisos.push('Sem faturamento dos últimos 12 meses: não dá para calcular o Fator R ainda.');
  } else if (reg.tipo === 'simples') fatorR = { sujeito: false };
  return {
    ano: V.ano, valores: { salarioMinimo: V.salarioMinimo, tetoInss: V.tetoInss, dependente: V.dependente, simplificado: V.simplificado },
    regime: reg.tipo, socios, empregados, empresa, fatorR, avisos, patronal,
    vencimento: `INSS e IRRF: DARF da DCTFWeb até o dia 20 do mês seguinte; eSocial (S-1200 e S-1210) até o dia 15.${empregados.length ? ' Salários até o 5º dia útil; FGTS Digital até o dia 20.' : ''}`,
  };
}

module.exports = { cpfValido, faltaEsocial, CAMPOS_SOCIO, CAMPOS_EMPREGADO, folhaDoMes, VALORES, valoresDe, calculaSocio, calculaEmpregado, inssEmpregado, calcula, normaliza, fatorDaApuracao, sujeitoFatorR, folhaMensal, brutoDe };
