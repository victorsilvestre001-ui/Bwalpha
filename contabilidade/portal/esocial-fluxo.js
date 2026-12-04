// eSocial de cada empresa: o que falta enviar, na ordem certa, e o registro de cada lote.
// Etapas: empregador (S-1000) -> tabelas (S-1005, S-1010, S-1020) -> admissões (S-2200)
//         -> remuneração do mês (S-1200) -> pagamentos do mês (S-1210) -> fechamento (S-1299).
// Cada etapa envia só o que ainda não foi aceito naquele ambiente. Um lote recusado não é reenviado igual:
// só sai de novo quando os dados mudam (ou quando o contador pede para tentar de novo).
const crypto = require('crypto');
const db = require('./db');
const certificado = require('./certificado');
const esocial = require('./esocial');
const prolabore = require('./prolabore');
const agenda = require('./agenda');

const ETAPAS = ['empregador', 'tabelas', 'admissoes', 'remuneracao', 'pagamentos', 'fechamento'];
const DO_MES = new Set(['remuneracao', 'pagamentos', 'fechamento']);
const NOME_ETAPA = { empregador: 'Cadastro do empregador (S-1000)', tabelas: 'Estabelecimento, rubricas e lotação (S-1005, S-1010, S-1020)', admissoes: 'Admissões (S-2200)', remuneracao: 'Remuneração do mês (S-1200)', pagamentos: 'Pagamentos do mês (S-1210)', fechamento: 'Fechamento do mês (S-1299)' };
const GRUPO_ETAPA = { empregador: 1, tabelas: 1, admissoes: 2, remuneracao: 3, pagamentos: 3, fechamento: 3 };
const ID_CERT_ESCRITORIO = 'integra-contratante';

const so = (v) => String(v == null ? '' : v).replace(/\D/g, '');
const espera0 = (ms) => new Promise((r) => setTimeout(r, ms));
let espera = espera0;
const mesAntes = (comp) => { const [a, m] = comp.split('-').map(Number); return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`; };

// Configuração da empresa no eSocial (fica em u.esocial)
function config(u) {
  const c = u.esocial || {};
  return {
    ambiente: c.ambiente === 'producao' ? 'producao' : 'testes',
    inicio: /^\d{4}-\d{2}$/.test(c.inicio || '') ? c.inicio : agenda.hojeSP().slice(0, 7),
    classTrib: c.classTrib || esocial.classTribPadrao(u),
    fpas: c.fpas || esocial.fpasPadrao(u),
    sindicato: so(c.sindicato),
    jaCadastrada: !!c.jaCadastrada,
    automatico: !!c.automatico,
  };
}

// Certificado que assina e conecta: o e-CNPJ da própria empresa; sem ele, o do escritório (precisa de procuração no eSocial)
function certDe(u) {
  const nfse = require('./nfse-nacional');
  for (const [fonte, id] of [['empresa', u.id], ['escritorio', ID_CERT_ESCRITORIO]]) {
    const c = certificado.carrega(id);
    if (!c) continue;
    const info = certificado.le(c.pfx, c.senha);
    if (Date.parse(info.validoAte) < Date.now()) continue;
    return { fonte, pfx: c.pfx, senha: c.senha, transmissor: info.cnpj || info.cpf, titular: info.titular, ...nfse.abreCertificado(c.pfx, c.senha) };
  }
  throw new esocial.ErroEsocial('Sem certificado digital válido: envie o e-CNPJ da empresa (ou o do escritório, com procuração no eSocial).');
}

// Pessoas da folha de uma competência, com os valores do mês
function pessoas(u, comp) {
  const pl = u.prolabore;
  if (!pl || (pl.inicio && pl.inicio > comp)) return [];
  const V = prolabore.valoresDe(Number(comp.slice(0, 4)));
  const fim = `${comp}-31`;
  const socios = (pl.socios || []).map((s) => ({ tipo: 'socio', ...s, ...prolabore.calculaSocio(prolabore.brutoDe(s, V), s.dependentes || 0, V) }))
    .filter((p) => p.bruto > 0);
  const empregados = (pl.empregados || []).filter((f) => !f.admissao || f.admissao <= fim)
    .map((f) => ({ tipo: 'empregado', ...f, matricula: f.matricula || (f.cpf ? `VJ${f.cpf}` : ''), ...prolabore.calculaEmpregado(Number(f.salario) || 0, f.dependentes || 0, V) }))
    .filter((p) => p.bruto > 0);
  return [...socios, ...empregados];
}

// O que impede o envio (dados que faltam)
function pendencias(u) {
  const p = [];
  const e = u.empresa || {};
  const cfg = config(u);
  if (e.mei) p.push('Empresa MEI: o eSocial do MEI é feito no Simplificado do MEI, fora daqui.');
  if (so(e.cnae).length < 7) p.push('Falta o CNAE principal da empresa (7 dígitos).');
  const pl = u.prolabore || {};
  (pl.socios || []).forEach((s, i) => { const f = prolabore.faltaEsocial(s, 'socio'); if (f.length) p.push(`${s.nome || `Sócio ${i + 1}`}: falta ${f.join(', ')}.`); });
  (pl.empregados || []).forEach((s, i) => { const f = prolabore.faltaEsocial(s, 'empregado'); if (f.length) p.push(`${s.nome || `Funcionário ${i + 1}`}: falta ${f.join(', ')}.`); });
  if ((pl.empregados || []).length && cfg.sindicato.length !== 14) p.push('Falta o CNPJ do sindicato da categoria dos funcionários.');
  return p;
}

// ---------- Registro dos lotes ----------
const lotes = (u, amb) => db.lista('esocial', (r) => r.usuarioId === u.id && r.ambiente === amb);
const daEtapa = (r, etapa, comp) => r.etapa === etapa && (DO_MES.has(etapa) ? r.comp === comp : true);
// refs já aceitas -> recibo
function aceitos(u, amb, etapa, comp) {
  const m = new Map();
  for (const r of lotes(u, amb)) if (daEtapa(r, etapa, comp)) for (const ev of r.eventos || []) if (ev.aceito) m.set(ev.ref, ev.recibo || '');
  return m;
}

// ---------- O que cada etapa precisa enviar ----------
function plano(u, cfg, etapa, comp, hoje) {
  const fimMes = (c) => `${c}-31`;
  const itens = [];
  const add = (tipo, ref, monta) => itens.push({ tipo, ref, monta });
  if (etapa === 'empregador') {
    if (!cfg.jaCadastrada) add('S-1000', 'S-1000', (id) => esocial.s1000(u, cfg, id));
  } else if (etapa === 'tabelas') {
    if (!cfg.jaCadastrada) add('S-1005', 'S-1005', (id) => esocial.s1005(u, cfg, id));
    for (const r of esocial.RUBRICAS) add('S-1010', `S-1010:${r.cod}`, (id) => esocial.s1010(u, cfg, id, r));
    add('S-1020', 'S-1020', (id) => esocial.s1020(u, cfg, id));
  } else if (etapa === 'admissoes') {
    const ate = comp ? fimMes(comp) : '9999-12-31';
    for (const f of pessoas(u, comp || hoje.slice(0, 7)).filter((p) => p.tipo === 'empregado' && p.admissao <= ate)) {
      add('S-2200', `S-2200:${f.cpf}`, (id) => esocial.s2200(u, cfg, id, f));
    }
  } else if (etapa === 'remuneracao') {
    for (const p of pessoas(u, comp)) add('S-1200', `S-1200:${p.cpf}`, (id) => esocial.s1200(u, cfg, id, comp, p));
  } else if (etapa === 'pagamentos') {
    // Pró-labore: pago no próprio mês. Salário: pago até o 5º dia útil do mês seguinte (entra no mês do pagamento)
    const porCpf = new Map();
    const junta = (cpf, pg) => porCpf.set(cpf, [...(porCpf.get(cpf) || []), pg]);
    const ultimo = agenda.ultimoUtilDe(comp);
    const remun = aceitos(u, cfg.ambiente, 'remuneracao', comp);
    for (const p of pessoas(u, comp).filter((x) => x.tipo === 'socio' && remun.has(`S-1200:${x.cpf}`))) {
      junta(p.cpf, { tipo: 'socio', perRef: comp, dtPgto: ultimo < hoje ? ultimo : hoje, liquido: p.liquido });
    }
    const ant = mesAntes(comp);
    const remunAnt = aceitos(u, cfg.ambiente, 'remuneracao', ant);
    const quinto = agenda.quintoUtilDe(comp);
    for (const p of pessoas(u, ant).filter((x) => x.tipo === 'empregado' && remunAnt.has(`S-1200:${x.cpf}`))) {
      junta(p.cpf, { tipo: 'empregado', perRef: ant, dtPgto: quinto < hoje ? quinto : hoje, liquido: p.liquido });
    }
    for (const [cpf, pgtos] of porCpf) add('S-1210', `S-1210:${cpf}`, (id) => esocial.s1210(u, cfg, id, comp, cpf, pgtos));
  } else if (etapa === 'fechamento') {
    if (pessoas(u, comp).length) {
      const remun = aceitos(u, cfg.ambiente, 'remuneracao', comp).size > 0;
      const pgtos = aceitos(u, cfg.ambiente, 'pagamentos', comp).size > 0;
      add('S-1299', 'S-1299', (id) => esocial.s1299(u, cfg, id, comp, { remun, pgtos }));
    }
  }
  const feitos = aceitos(u, cfg.ambiente, etapa, comp);
  return itens.filter((i) => !feitos.has(i.ref));
}

// Assinatura do conteúdo (sem o Id) para não reenviar um lote igual ao que foi recusado
const marca = (xmls) => crypto.createHash('sha256').update(xmls.map((x) => x.replace(/ Id="[^"]+"/, '')).join('|')).digest('hex').slice(0, 20);

// Consulta um lote enviado e grava o resultado
async function consulta(u, reg, cert) {
  const r = await esocial.consultaLote({ ambiente: reg.ambiente, protocolo: reg.protocolo, cert });
  if (r.emProcessamento) return db.atualiza('esocial', reg.id, { consultadoEm: new Date().toISOString() });
  const porId = new Map(r.eventos.map((e) => [e.id, e]));
  const eventos = reg.eventos.map((ev) => {
    const x = porId.get(ev.id);
    return x ? { ...ev, aceito: x.aceito, recibo: x.recibo, cdResposta: x.cdResposta, descResposta: x.descResposta, ocorrencias: x.ocorrencias } : ev;
  });
  return db.atualiza('esocial', reg.id, { status: 'processado', cdResposta: r.cdResposta, descResposta: r.descResposta, ocorrencias: r.ocorrencias, eventos, processadoEm: new Date().toISOString() });
}

const resumoErros = (reg) => {
  const linhas = [];
  for (const o of reg.ocorrencias || []) linhas.push(`${o.codigo} ${o.descricao}`.trim());
  for (const ev of reg.eventos || []) if (ev.aceito === false) for (const o of ev.ocorrencias || []) linhas.push(`${ev.ref}: ${o.codigo} ${o.descricao}`.trim());
  return [...new Set(linhas)].slice(0, 20);
};

// Avança o eSocial da empresa até onde der: consulta lotes pendentes, envia a próxima etapa.
// comp = competência da folha (AAAA-MM); sem comp, só cadastro e admissões.
// Devolve { status: 'concluido'|'aguardando'|'erro'|'pendente', etapa, mensagem, erros }
async function avanca(u, comp, { hoje = agenda.hojeSP(), reenviar = false } = {}) {
  const pend = pendencias(u);
  if (pend.length) return { status: 'pendente', mensagem: 'Faltam dados antes de enviar ao eSocial.', erros: pend };
  const cfg = config(u);
  if (comp && comp < cfg.inicio) return { status: 'erro', mensagem: `A empresa começa no eSocial pelo site em ${cfg.inicio}.`, erros: [] };
  const cert = certDe(u);
  for (const etapa of ETAPAS) {
    if (DO_MES.has(etapa) && !comp) continue;
    const doMes = DO_MES.has(etapa) ? comp : null;
    // Lote ainda em processamento: consulta antes de qualquer coisa
    let aberto = lotes(u, cfg.ambiente).find((r) => daEtapa(r, etapa, doMes) && r.status === 'enviado');
    if (aberto) {
      aberto = await consulta(u, aberto, cert);
      if (aberto.status === 'enviado') return { status: 'aguardando', etapa, mensagem: `${NOME_ETAPA[etapa]}: o eSocial ainda está processando. Consulte de novo em alguns minutos.` };
    }
    const itens = plano(u, cfg, etapa, doMes, hoje);
    if (!itens.length) continue;
    const ids = itens.map(() => esocial.idEvento(u.cnpj));
    const xmls = itens.map((it, i) => it.monta(ids[i]));
    const m = marca(xmls);
    const ultimo = lotes(u, cfg.ambiente).filter((r) => daEtapa(r, etapa, doMes)).sort((a, b) => (a.criadoEm < b.criadoEm ? 1 : -1))[0];
    if (!reenviar && ultimo && ultimo.marca === m && ultimo.status !== 'enviado') {
      return { status: 'erro', etapa, mensagem: `${NOME_ETAPA[etapa]}: o eSocial recusou. Corrija os dados (ou peça para tentar de novo).`, erros: resumoErros(ultimo) };
    }
    const eventos = itens.map((it, i) => ({ id: ids[i], tipo: it.tipo, ref: it.ref, xml: esocial.assina(xmls[i], cert) }));
    let reg;
    for (let i = 0; i < eventos.length; i += 50) {
      const parte = eventos.slice(i, i + 50);
      let env;
      try {
        env = await esocial.enviaLote({ ambiente: cfg.ambiente, grupo: GRUPO_ETAPA[etapa], cnpj: u.cnpj, cert, eventos: parte });
      } catch (err) {
        db.insere('esocial', { usuarioId: u.id, ambiente: cfg.ambiente, etapa, comp: doMes, status: 'falhou', marca: null, erro: err.message, eventos: parte.map(({ id, tipo, ref }) => ({ id, tipo, ref })) });
        throw err;
      }
      reg = db.insere('esocial', {
        usuarioId: u.id, ambiente: cfg.ambiente, etapa, comp: doMes, grupo: GRUPO_ETAPA[etapa], marca: m, certificado: cert.fonte,
        protocolo: env.protocolo, status: env.aceito && env.protocolo ? 'enviado' : 'recusado', cdResposta: env.cdResposta, descResposta: env.descResposta, ocorrencias: env.ocorrencias,
        eventos: parte.map(({ id, tipo, ref }) => ({ id, tipo, ref })),
      });
      if (reg.status === 'recusado') return { status: 'erro', etapa, mensagem: `${NOME_ETAPA[etapa]}: o eSocial não recebeu o lote (${env.cdResposta} ${env.descResposta}).`, erros: resumoErros(reg) };
      await espera(5000);
      reg = await consulta(u, reg, cert);
    }
    if (reg.status === 'enviado') return { status: 'aguardando', etapa, mensagem: `${NOME_ETAPA[etapa]}: enviado; o eSocial está processando. Consulte de novo em alguns minutos.` };
    if (plano(u, cfg, etapa, doMes, hoje).length) return { status: 'erro', etapa, mensagem: `${NOME_ETAPA[etapa]}: o eSocial recusou parte dos eventos.`, erros: resumoErros(reg) };
  }
  return { status: 'concluido', mensagem: comp ? `eSocial de ${comp.slice(5)}/${comp.slice(0, 4)} completo.` : 'Cadastro da empresa e admissões em dia no eSocial.' };
}

// Situação para a tela: cada etapa com o que foi aceito, o que falta e o último lote
function situacao(u, comp, hoje = agenda.hojeSP()) {
  const cfg = config(u);
  const pend = pendencias(u);
  const etapas = ETAPAS.filter((e) => !DO_MES.has(e) || comp).map((etapa) => {
    const doMes = DO_MES.has(etapa) ? comp : null;
    const ac = aceitos(u, cfg.ambiente, etapa, doMes);
    const ls = lotes(u, cfg.ambiente).filter((r) => daEtapa(r, etapa, doMes)).sort((a, b) => (a.criadoEm < b.criadoEm ? 1 : -1));
    let falta = [];
    try { falta = pend.length ? [] : plano(u, cfg, etapa, doMes, hoje).map((i) => i.ref); } catch { falta = []; }
    const ult = ls[0];
    let estado = falta.length ? 'falta' : 'ok';
    if (ult && ult.status === 'enviado') estado = 'processando';
    else if (falta.length && ult && (ult.status === 'recusado' || ult.status === 'falhou' || (ult.eventos || []).some((e) => e.aceito === false))) estado = 'erro';
    return {
      etapa, nome: NOME_ETAPA[etapa], estado, aceitos: [...ac.entries()].map(([ref, recibo]) => ({ ref, recibo })), falta,
      ultimo: ult ? { em: ult.criadoEm, status: ult.status, protocolo: ult.protocolo || '', erros: resumoErros(ult), erro: ult.erro || '' } : null,
    };
  });
  let cert = null;
  try { const c = certDe(u); cert = { fonte: c.fonte, titular: c.titular }; } catch { cert = null; }
  return { config: cfg, pendencias: pend, certificado: cert, comp: comp || null, etapas, pessoas: comp ? pessoas(u, comp).map((p) => ({ tipo: p.tipo, nome: p.nome, bruto: p.bruto, inss: p.inss, irrf: p.irrf, liquido: p.liquido })) : [] };
}

// Produção restrita: apaga tudo o que foi enviado (S-1000 com classTrib 00) para recomeçar os testes
async function limpaTestes(u) {
  const cfg = { ...config(u), ambiente: 'testes', classTrib: '00' };
  const cert = certDe(u);
  const id = esocial.idEvento(u.cnpj);
  const xml = esocial.assina(esocial.s1000(u, cfg, id), cert);
  const env = await esocial.enviaLote({ ambiente: 'testes', grupo: 1, cnpj: u.cnpj, cert, eventos: [{ id, xml }] });
  if (!env.aceito || !env.protocolo) throw new esocial.ErroEsocial(`O eSocial não recebeu o pedido de limpeza (${env.cdResposta} ${env.descResposta}).`);
  let r;
  for (let i = 0; i < 6; i++) {
    await espera(5000);
    r = await esocial.consultaLote({ ambiente: 'testes', protocolo: env.protocolo, cert });
    if (!r.emProcessamento) break;
  }
  const ev = r && r.eventos[0];
  const ok = ev && (ev.aceito || ev.ocorrencias.some((o) => o.codigo === '1012') || /removido/i.test(ev.descResposta));
  if (!ok) throw new esocial.ErroEsocial(r && r.emProcessamento ? 'O eSocial ainda está processando a limpeza. Tente de novo em alguns minutos.' : `O eSocial não removeu os testes: ${(ev && ev.ocorrencias.map((o) => `${o.codigo} ${o.descricao}`).join('; ')) || (r && r.descResposta) || 'sem detalhe'}.`);
  db.remove('esocial', (x) => x.usuarioId === u.id && x.ambiente === 'testes');
  return { ok: true };
}

module.exports = { ETAPAS, NOME_ETAPA, config, pessoas, pendencias, avanca, situacao, limpaTestes, mesAntes, _setEspera: (f) => { espera = f || espera0; } };
