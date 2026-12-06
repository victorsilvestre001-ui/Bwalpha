// Ramo do cliente (transporte, comércio, serviço) e os números da tela inicial de cada um.
// Tudo sai dos dados reais da empresa: notas baixadas pelo certificado, notas e cupons emitidos
// pelo site, apuração do DAS e pró-labore. Sem dado, o número não aparece (nunca inventa valor).
const apuracao = require('./apuracao');
const captura = require('./captura');
const { hojeSP } = require('./agenda');
const { REGRAS } = require('../public/tributos');

const so = (s) => String(s || '').replace(/\D/g, '');
const raiz = (c) => so(c).slice(0, 8);
const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

const RAMOS = {
  transporte: { rotulo: 'Transporte de cargas', curto: 'Caminhoneiro' },
  comercio: { rotulo: 'Comércio', curto: 'Comércio' },
  servico: { rotulo: 'Prestação de serviço', curto: 'Serviços' },
};

// 49.30-2 é o transporte rodoviário de carga (MEI Caminhoneiro e transportadoras)
function ramoPorCnae(cnae) {
  const c = so(cnae);
  if (!c) return null;
  if (c.startsWith('4930')) return 'transporte';
  const div = Number(c.slice(0, 2));
  if (div >= 45 && div <= 47) return 'comercio';
  if (div >= 10 && div <= 32) return 'comercio'; // indústria: vende produto, mesma tela de vendas e compras
  return 'servico';
}

// O contador pode fixar o ramo; senão vem do CNAE principal
function ramoDe(u) {
  if (u.ramo && RAMOS[u.ramo]) return { ramo: u.ramo, origem: 'escritorio' };
  const r = ramoPorCnae(u.empresa && u.empresa.cnae);
  return r ? { ramo: r, origem: 'cnae' } : { ramo: 'servico', origem: 'padrao' };
}

const regimeDe = (e = {}) => (e.mei ? 'mei' : e.simples ? 'simples' : 'normal');

// Faixa do Simples em que o RBT12 está e quanto falta para a próxima
function faixaSimples(anexo, rbt) {
  const faixas = REGRAS.simples.anexos[anexo];
  if (!faixas) return null;
  const i = faixas.findIndex(([lim]) => rbt <= lim);
  const idx = i === -1 ? faixas.length - 1 : i;
  const [limite, nominal] = faixas[idx];
  const proxima = faixas[idx + 1] || null;
  return { anexo, faixa: idx + 1, limite, nominal, rbt12: r2(rbt), falta: r2(Math.max(0, limite - rbt)), proximaNominal: proxima ? proxima[1] : null };
}

function inicio(u, { hoje = hojeSP() } = {}) {
  const { ramo, origem } = ramoDe(u);
  const e = u.empresa || {};
  const regime = regimeDe(e);
  const ano = hoje.slice(0, 4);
  const mesAtual = hoje.slice(0, 7);
  const meses = apuracao.receitas(u);
  const total = (m) => (m ? m.servicos + m.mercadorias + m.transporte : 0);
  const doMes = meses[mesAtual] || { servicos: 0, mercadorias: 0, transporte: 0, notas: [] };
  const anoTotal = Object.entries(meses).filter(([c]) => c.startsWith(ano)).reduce((t, [, m]) => t + total(m), 0);
  const temNotas = Object.keys(meses).length > 0;

  const r = {
    ramo, origem, rotulo: RAMOS[ramo].rotulo, curto: RAMOS[ramo].curto, regime, hoje,
    temNotas,
    mes: { competencia: mesAtual, total: r2(total(doMes)), servicos: r2(doMes.servicos), mercadorias: r2(doMes.mercadorias), transporte: r2(doMes.transporte), notas: doMes.notas.length },
    ano: { ano: Number(ano), total: r2(anoTotal) },
  };

  // MEI: limite do ano (o do caminhoneiro é maior)
  if (regime === 'mei') {
    const limite = ramo === 'transporte' ? REGRAS.mei.limiteCaminhoneiro : REGRAS.mei.limite2026;
    r.limiteMei = { limite, usado: r2(anoTotal), resta: r2(Math.max(0, limite - anoTotal)), pct: Math.min(100, Math.round((anoTotal / limite) * 1000) / 10), caminhoneiro: ramo === 'transporte' };
  }

  // Simples: faixa do anexo principal do ramo e Fator R (serviços)
  if (regime === 'simples') {
    const calc = apuracao.calcula(u, mesAtual, meses);
    const anexos = apuracao.anexosDa(u);
    const anexo = ramo === 'comercio' ? anexos.mercadorias : ramo === 'transporte' ? anexos.transporte : ((calc.fatorR && calc.fatorR.anexo) || anexos.servicos);
    if (temNotas) r.faixa = { ...faixaSimples(anexo, calc.rbt12), regra: calc.regraRbt12 };
    if (calc.fatorR) r.fatorR = { fator: calc.fatorR.fator, anexo: calc.fatorR.anexo, minimo: REGRAS.simples.fatorR || 0.28 };
  }

  // Compras do mês: NF-e recebidas pelo certificado (fornecedores, diesel, peças)
  const empresa = raiz(u.cnpj);
  const { notas, canceladas } = captura.notasDe(u.id);
  const canc = new Set(canceladas);
  const compras = notas.filter((n) => n.tipo === 'nfe' && n.emit !== empresa && n.dest === empresa && n.mes === mesAtual && !canc.has(n.chave));
  r.compras = { quantidade: compras.length, total: r2(compras.reduce((t, n) => t + (Number(n.valor) || 0), 0)), certificado: !!(u.certificado && u.certificado.ativo) };

  // Fretes (CT-e) do mês, para o transporte
  if (ramo === 'transporte') r.fretes = { quantidade: doMes.notas.filter((x) => x.tipo === 'cte').length, total: r2(doMes.transporte) };

  // Próxima guia: a mais recente com DAS liberado e ainda não paga
  // MEI paga o DAS-MEI fixo (não passa pela apuração do Simples)
  const painel = regime === 'simples' ? apuracao.painel(u, { quantas: 3 }) : [];
  const guia = painel.find((m) => m.das && m.status === 'das_disponivel');
  if (guia) r.guia = { competencia: guia.competencia, valor: guia.das.valor, vencimento: guia.das.vencimento, pdf: guia.das.pdf, linhaDigitavel: guia.das.linhaDigitavel || '' };
  else if (painel[0] && !painel[0].semDados) r.guiaEstimada = { competencia: painel[0].competencia, valor: painel[0].valor, vencimento: painel[0].vencimento, status: painel[0].status };

  return r;
}

module.exports = { RAMOS, ramoPorCnae, ramoDe, inicio, faixaSimples };
