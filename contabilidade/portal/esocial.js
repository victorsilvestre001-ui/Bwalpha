// eSocial (leiaute S-1.3): pró-labore dos sócios e funcionários CLT, enviados pelo site.
// Documentação: Manual de Orientação do Desenvolvedor v1.16 e leiautes S-1.3 (gov.br/esocial).
//  - Eventos assinados um a um (XMLDSig envelopada, Reference URI="", RSA-SHA256, C14N), até 50 por lote,
//    um lote por grupo (1 tabelas, 2 não periódicos, 3 periódicos), SOAP 1.1 com TLS mútuo (certificado ICP-Brasil).
//  - Ordem: S-1000 (empregador) -> S-1005/S-1010/S-1020 (estabelecimento, rubricas, lotação) -> S-2200 (admissões)
//    -> S-1200/S-1210 (remuneração e pagamentos do mês) -> S-1299 (fechamento; gera a DCTFWeb).
// Ambiente "testes" = produção restrita (tpAmb 2, sem efeito jurídico); "producao" = tpAmb 1.
const https = require('https');
const tls = require('tls');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { XMLParser } = require('fast-xml-parser');

const VERSAO = 'v_S_01_03_00';
const NS_EVT = (evt) => `http://www.esocial.gov.br/schema/evt/${evt}/${VERSAO}`;
const NS_LOTE = 'http://www.esocial.gov.br/schema/lote/eventos/envio/v1_1_1';
const NS_CONSULTA = 'http://www.esocial.gov.br/schema/lote/eventos/envio/consulta/retornoProcessamento/v1_0_0';
const NS_DS = 'http://www.w3.org/2000/09/xmldsig#';
const C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';
const WS = {
  envio: {
    ns: 'http://www.esocial.gov.br/servicos/empregador/lote/eventos/envio/v1_1_0',
    acao: 'ServicoEnviarLoteEventos/EnviarLoteEventos', metodo: 'EnviarLoteEventos', param: 'loteEventos',
    url: { producao: 'https://webservices.envio.esocial.gov.br/servicos/empregador/enviarloteeventos/WsEnviarLoteEventos.svc', testes: 'https://webservices.producaorestrita.esocial.gov.br/servicos/empregador/enviarloteeventos/WsEnviarLoteEventos.svc' },
  },
  consulta: {
    ns: 'http://www.esocial.gov.br/servicos/empregador/lote/eventos/envio/consulta/retornoProcessamento/v1_1_0',
    acao: 'ServicoConsultarLoteEventos/ConsultarLoteEventos', metodo: 'ConsultarLoteEventos', param: 'consulta',
    url: { producao: 'https://webservices.consulta.esocial.gov.br/servicos/empregador/consultarloteeventos/WsConsultarLoteEventos.svc', testes: 'https://webservices.producaorestrita.esocial.gov.br/servicos/empregador/consultarloteeventos/WsConsultarLoteEventos.svc' },
  },
};
const GRUPO = { 'S-1000': 1, 'S-1005': 1, 'S-1010': 1, 'S-1020': 1, 'S-2200': 2, 'S-1200': 3, 'S-1210': 3, 'S-1299': 3 };
const RAIZ_EVT = { 'S-1000': 'evtInfoEmpregador', 'S-1005': 'evtTabEstab', 'S-1010': 'evtTabRubrica', 'S-1020': 'evtTabLotacao', 'S-2200': 'evtAdmissao', 'S-1200': 'evtRemun', 'S-1210': 'evtPgtos', 'S-1299': 'evtFechaEvPer' };
const TAB_RUBR = 'VJ';
const COD_LOTACAO = 'LOTACAO01';
// Rubricas da empresa (S-1010): natureza (Tabela 03), tipo, incidências de INSS, IRRF (Tabela 21) e FGTS
const RUBRICAS = [
  { cod: 'PROLABORE', dsc: 'Pró-labore', natRubr: 3508, tpRubr: 1, codIncCP: '11', codIncIRRF: '11', codIncFGTS: '00' },
  { cod: 'SALARIO', dsc: 'Salário', natRubr: 1000, tpRubr: 1, codIncCP: '11', codIncIRRF: '11', codIncFGTS: '11' },
  { cod: 'INSS', dsc: 'INSS descontado', natRubr: 9201, tpRubr: 2, codIncCP: '31', codIncIRRF: '41', codIncFGTS: '00' },
  { cod: 'IRRF', dsc: 'Imposto de renda retido', natRubr: 9203, tpRubr: 2, codIncCP: '00', codIncIRRF: '31', codIncFGTS: '00' },
];

class ErroEsocial extends Error {}
const so = (v) => String(v == null ? '' : v).replace(/\D/g, '');
const tpAmb = (ambiente) => (ambiente === 'producao' ? 1 : 2);
const v2 = (n) => (Math.round(Number(n) * 100) / 100).toFixed(2);
const escTxt = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// Elemento XML já na forma canônica: sem tag vazia, filhos nulos/vazios omitidos
function el(nome, conteudo, attrs = '') {
  if (conteudo == null || conteudo === '' || (Array.isArray(conteudo) && !conteudo.filter((x) => x != null && x !== '').length)) return '';
  const corpo = Array.isArray(conteudo) ? conteudo.filter((x) => x != null && x !== '').join('') : typeof conteudo === 'string' && conteudo.startsWith('<') ? conteudo : escTxt(conteudo);
  return `<${nome}${attrs}>${corpo}</${nome}>`;
}

// Id do evento: "ID" + tpInsc + inscrição (raiz do CNPJ completada com zeros até 14) + AAAAMMDDhhmmss + sequencial
let seq = 0;
function idEvento(cnpj, agora = new Date()) {
  const t = new Date(agora.getTime() - 3 * 3600 * 1000).toISOString().replace(/\D/g, '').slice(0, 14);
  seq = (seq + 1) % 100000;
  return `ID1${so(cnpj).slice(0, 8).padEnd(14, '0')}${t}${String(seq).padStart(5, '0')}`;
}
const ideEmpregador = (cnpj) => el('ideEmpregador', [el('tpInsc', '1'), el('nrInsc', so(cnpj).slice(0, 8))]);
const ideEventoBase = (ambiente, extra = []) => el('ideEvento', [...extra, el('tpAmb', String(tpAmb(ambiente))), el('procEmi', '1'), el('verProc', 'VJ-1.0')]);
function evento(tipo, id, corpo) {
  const raiz = RAIZ_EVT[tipo];
  return `<eSocial xmlns="${NS_EVT(raiz)}"><${raiz} Id="${id}">${corpo}</${raiz}></eSocial>`;
}

// ---------- Tabelas da empresa ----------
// Configuração (u.esocial): inicio AAAA-MM, classTrib, fpas, sindicato (CNPJ), ambiente
function classTribPadrao(u) {
  const e = u.empresa || {};
  if (e.mei) return '04';
  return e.simples === false ? '99' : '01';
}
function fpasPadrao(u) {
  const div = Number(so(u.empresa && u.empresa.cnae).slice(0, 2));
  return (div >= 10 && div <= 33) || (div >= 41 && div <= 43) ? '507' : '515';
}
const construtora = (u) => { const div = Number(so(u.empresa && u.empresa.cnae).slice(0, 2)); return div >= 41 && div <= 43; };

function s1000(u, cfg, id) {
  return evento('S-1000', id, [
    ideEventoBase(cfg.ambiente), ideEmpregador(u.cnpj),
    el('infoEmpregador', el('inclusao', [
      el('idePeriodo', [el('iniValid', cfg.inicio)]),
      el('infoCadastro', [el('classTrib', cfg.classTrib || classTribPadrao(u)), el('indCoop', '0'), el('indConstr', construtora(u) ? '1' : '0'), el('indDesFolha', '0')]),
    ])),
  ].join(''));
}
function s1005(u, cfg, id) {
  return evento('S-1005', id, [
    ideEventoBase(cfg.ambiente), ideEmpregador(u.cnpj),
    el('infoEstab', el('inclusao', [
      el('ideEstab', [el('tpInsc', '1'), el('nrInsc', so(u.cnpj)), el('iniValid', cfg.inicio)]),
      el('dadosEstab', [el('cnaePrep', so(u.empresa && u.empresa.cnae).slice(0, 7))]),
    ])),
  ].join(''));
}
function s1010(u, cfg, id, r) {
  return evento('S-1010', id, [
    ideEventoBase(cfg.ambiente), ideEmpregador(u.cnpj),
    el('infoRubrica', el('inclusao', [
      el('ideRubrica', [el('codRubr', r.cod), el('ideTabRubr', TAB_RUBR), el('iniValid', cfg.inicio)]),
      el('dadosRubrica', [el('dscRubr', r.dsc), el('natRubr', String(r.natRubr)), el('tpRubr', String(r.tpRubr)), el('codIncCP', r.codIncCP), el('codIncIRRF', r.codIncIRRF), el('codIncFGTS', r.codIncFGTS)]),
    ])),
  ].join(''));
}
function s1020(u, cfg, id) {
  const ct = cfg.classTrib || classTribPadrao(u);
  return evento('S-1020', id, [
    ideEventoBase(cfg.ambiente), ideEmpregador(u.cnpj),
    el('infoLotacao', el('inclusao', [
      el('ideLotacao', [el('codLotacao', COD_LOTACAO), el('iniValid', cfg.inicio)]),
      // Simples e MEI (classTrib 01 a 04): sem terceiros (0000)
      el('dadosLotacao', [el('tpLotacao', '01'), el('fpasLotacao', [el('fpas', cfg.fpas || fpasPadrao(u)), el('codTercs', ['01', '02', '03', '04'].includes(ct) ? '0000' : '0115')])]),
    ])),
  ].join(''));
}

// ---------- Admissão (S-2200) ----------
function s2200(u, cfg, id, f) {
  const horas = Number(f.horasSemana) || 44;
  const tmpParc = horas > 30 ? '0' : horas > 26 ? '2' : '3';
  return evento('S-2200', id, [
    ideEventoBase(cfg.ambiente, [el('indRetif', '1')]), ideEmpregador(u.cnpj),
    el('trabalhador', [
      el('cpfTrab', f.cpf), el('nmTrab', f.nome), el('sexo', f.sexo), el('racaCor', String(f.racaCor)), el('grauInstr', f.grauInstr),
      el('nascimento', [el('dtNascto', f.nascimento), el('paisNascto', '105'), el('paisNac', '105')]),
    ]),
    el('vinculo', [
      el('matricula', f.matricula), el('tpRegTrab', '1'), el('tpRegPrev', '1'),
      // Admitido antes do início no eSocial pelo site: cadastramento inicial
      el('cadIni', f.admissao < `${cfg.inicio}-01` ? 'S' : 'N'),
      el('infoRegimeTrab', el('infoCeletista', [
        el('dtAdm', f.admissao), el('tpAdmissao', '1'), el('indAdmissao', '1'), el('tpRegJor', '1'), el('natAtividade', '1'), el('cnpjSindCategProf', so(cfg.sindicato)),
      ])),
      el('infoContrato', [
        el('nmCargo', f.cargo), el('CBOCargo', f.cbo), el('codCateg', '101'),
        el('remuneracao', [el('vrSalFx', v2(f.salario)), el('undSalFixo', '5')]),
        el('duracao', [el('tpContr', '1')]),
        el('localTrabalho', el('localTrabGeral', [el('tpInsc', '1'), el('nrInsc', so(u.cnpj))])),
        el('horContratual', [el('qtdHrsSem', v2(horas)), el('tpJornada', '9'), el('tmpParc', tmpParc), el('horNoturno', 'N'), el('dscJorn', f.jornada)]),
      ]),
    ]),
  ].join(''));
}

// ---------- Folha do mês ----------
// pessoa: { tipo 'socio'|'empregado', nome, cpf, nascimento, cbo, matricula, bruto, inss, irrf }
const ideDmDev = (perApur, p) => `${perApur.replace('-', '')}${p.tipo === 'socio' ? 'PL' : 'SAL'}`;
function s1200(u, cfg, id, perApur, p) {
  const itens = [
    el('itensRemun', [el('codRubr', p.tipo === 'socio' ? 'PROLABORE' : 'SALARIO'), el('ideTabRubr', TAB_RUBR), el('vrRubr', v2(p.bruto)), el('indApurIR', '0')]),
    p.inss > 0 ? el('itensRemun', [el('codRubr', 'INSS'), el('ideTabRubr', TAB_RUBR), el('vrRubr', v2(p.inss)), el('indApurIR', '0')]) : '',
    p.irrf > 0 ? el('itensRemun', [el('codRubr', 'IRRF'), el('ideTabRubr', TAB_RUBR), el('vrRubr', v2(p.irrf)), el('indApurIR', '0')]) : '',
  ];
  const ct = cfg.classTrib || classTribPadrao(u);
  return evento('S-1200', id, [
    ideEventoBase(cfg.ambiente, [el('indRetif', '1'), el('indApuracao', '1'), el('perApur', perApur)]), ideEmpregador(u.cnpj),
    el('ideTrabalhador', [
      el('cpfTrab', p.cpf),
      // Sócio sem cadastro de TSVE (S-2300): nome e nascimento vão aqui
      p.tipo === 'socio' ? el('infoComplem', [el('nmTrab', p.nome), el('dtNascto', p.nascimento)]) : '',
    ]),
    el('dmDev', [
      el('ideDmDev', ideDmDev(perApur, p)), el('codCateg', p.tipo === 'socio' ? '723' : '101'),
      el('infoPerApur', el('ideEstabLot', [
        el('tpInsc', '1'), el('nrInsc', so(u.cnpj)), el('codLotacao', COD_LOTACAO),
        el('remunPerApur', [
          p.tipo === 'empregado' ? el('matricula', p.matricula) : '',
          ct === '03' ? el('indSimples', '1') : '',
          ...itens,
          p.tipo === 'empregado' ? el('infoAgNocivo', [el('grauExp', '1')]) : '',
        ]),
      ])),
      p.tipo === 'socio' ? el('infoComplCont', [el('codCBO', p.cbo), el('natAtividade', '1')]) : '',
    ]),
  ].join(''));
}
// Pagamentos feitos no mês (perApur) a uma pessoa: cada um aponta para a folha (perRef/ideDmDev) que pagou
// pgtos: [{ tipo, dtPgto, perRef, liquido }]
function s1210(u, cfg, id, perApur, cpf, pgtos) {
  return evento('S-1210', id, [
    ideEventoBase(cfg.ambiente, [el('indRetif', '1'), el('perApur', perApur)]), ideEmpregador(u.cnpj),
    el('ideBenef', [el('cpfBenef', cpf), ...pgtos.map((pg) => el('infoPgto', [el('dtPgto', pg.dtPgto), el('tpPgto', '1'), el('perRef', pg.perRef), el('ideDmDev', ideDmDev(pg.perRef, pg)), el('vrLiq', v2(pg.liquido))]))]),
  ].join(''));
}
function s1299(u, cfg, id, perApur, { remun, pgtos }) {
  return evento('S-1299', id, [
    ideEventoBase(cfg.ambiente, [el('indApuracao', '1'), el('perApur', perApur)]), ideEmpregador(u.cnpj),
    el('infoFech', [el('evtRemun', remun ? 'S' : 'N'), el('evtPgtos', pgtos ? 'S' : 'N'), el('evtComProd', 'N'), el('evtContratAvNP', 'N'), el('evtInfoComplPer', 'N')]),
  ].join(''));
}

// ---------- Assinatura (Reference URI="": o documento inteiro, sem a própria assinatura) ----------
// O XML é montado já na forma canônica (sem declaração, sem tags vazias, um único atributo por elemento),
// então o C14N do documento é o próprio texto.
function assina(xml, { chavePem, certB64 }) {
  const digest = crypto.createHash('sha256').update(xml, 'utf8').digest('base64');
  const signedInfo = `<SignedInfo xmlns="${NS_DS}"><CanonicalizationMethod Algorithm="${C14N}"></CanonicalizationMethod>`
    + '<SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"></SignatureMethod>'
    + `<Reference URI=""><Transforms><Transform Algorithm="${NS_DS}enveloped-signature"></Transform><Transform Algorithm="${C14N}"></Transform></Transforms>`
    + `<DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"></DigestMethod><DigestValue>${digest}</DigestValue></Reference></SignedInfo>`;
  const valor = crypto.createSign('RSA-SHA256').update(signedInfo, 'utf8').sign(chavePem, 'base64');
  const assinatura = `<Signature xmlns="${NS_DS}">${signedInfo}<SignatureValue>${valor}</SignatureValue><KeyInfo><X509Data><X509Certificate>${certB64}</X509Certificate></X509Data></KeyInfo></Signature>`;
  return xml.replace(/<\/eSocial>$/, `${assinatura}</eSocial>`);
}

// ---------- Lote e transporte ----------
// Transmissor = titular do certificado da conexão: e-CNPJ (tpInsc 1, 14 dígitos) ou e-CPF (tpInsc 2)
function lote(grupo, cnpjEmpregador, transmissor, eventos) {
  if (!eventos.length || eventos.length > 50) throw new ErroEsocial('Um lote do eSocial tem de 1 a 50 eventos.');
  const nr = so(transmissor);
  return `<eSocial xmlns="${NS_LOTE}"><envioLoteEventos grupo="${grupo}">${ideEmpregador(cnpjEmpregador)}`
    + `<ideTransmissor><tpInsc>${nr.length === 11 ? 2 : 1}</tpInsc><nrInsc>${nr}</nrInsc></ideTransmissor>`
    + `<eventos>${eventos.map((e) => `<evento Id="${e.id}">${e.xml}</evento>`).join('')}</eventos></envioLoteEventos></eSocial>`;
}
const envelope = (svc, corpo) => '<?xml version="1.0" encoding="UTF-8"?>'
  + `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:v1="${svc.ns}"><soapenv:Header></soapenv:Header>`
  + `<soapenv:Body><v1:${svc.metodo}><v1:${svc.param}>${corpo}</v1:${svc.param}></v1:${svc.metodo}></soapenv:Body></soapenv:Envelope>`;

// Os servidores do eSocial usam certificado SSL da ICP-Brasil. Se o Node não confiar neles, os .crt/.pem
// da cadeia (acraiz.icpbrasil.gov.br) podem ser postos em portal/icp-brasil/ e entram junto com as raízes padrão.
let cadeia;
function cadeiaIcp() {
  if (cadeia !== undefined) return cadeia;
  const pasta = path.join(__dirname, 'icp-brasil');
  try {
    const extras = fs.readdirSync(pasta).filter((n) => /\.(crt|pem|cer)$/i.test(n)).map((n) => {
      const b = fs.readFileSync(path.join(pasta, n));
      return b.includes('-----BEGIN') ? b.toString('utf8') : `-----BEGIN CERTIFICATE-----\n${b.toString('base64').replace(/(.{64})/g, '$1\n')}\n-----END CERTIFICATE-----\n`;
    });
    cadeia = extras.length ? [...tls.rootCertificates, ...extras] : null;
  } catch { cadeia = null; }
  return cadeia;
}
function requisicao({ url, headers, body, pfx, senha }) {
  return new Promise((resolve, reject) => {
    const dados = Buffer.from(body, 'utf8');
    const ca = cadeiaIcp();
    const req = https.request(url, { method: 'POST', headers: { ...headers, 'Content-Length': dados.length }, pfx, passphrase: senha, timeout: 90000, minVersion: 'TLSv1.2', ...(ca ? { ca } : {}) }, (res) => {
      const partes = [];
      res.on('data', (c) => partes.push(c));
      res.on('end', () => resolve({ status: res.statusCode, texto: Buffer.concat(partes).toString('utf8') }));
    });
    req.on('timeout', () => req.destroy(new ErroEsocial('O eSocial não respondeu a tempo. Tente de novo em alguns minutos.')));
    req.on('error', (err) => reject(/CERT|certificate|issuer/i.test(err.code || err.message) && !/client/i.test(err.message)
      ? new ErroEsocial('O servidor do eSocial usa um certificado da ICP-Brasil que este servidor ainda não reconhece. Falta instalar a cadeia da ICP-Brasil (pasta portal/icp-brasil).')
      : err));
    req.write(dados);
    req.end();
  });
}
let transporte = requisicao;
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', removeNSPrefix: true, parseTagValue: false, isArray: (n) => ['ocorrencia', 'evento'].includes(n) });
const acha = (o, nome) => { if (!o || typeof o !== 'object') return undefined; if (o[nome] !== undefined) return o[nome]; for (const v of Object.values(o)) { const r = acha(v, nome); if (r !== undefined) return r; } return undefined; };
const ocorrenciasDe = (o) => { const oc = acha(o, 'ocorrencias'); const lista = oc && oc.ocorrencia ? oc.ocorrencia : []; return lista.map((x) => ({ codigo: String(x.codigo || ''), descricao: String(x.descricao || ''), tipo: String(x.tipo || ''), localizacao: String(x.localizacao || '') })); };

async function chamaWs(svc, ambiente, corpo, cert) {
  const r = await transporte({
    url: svc.url[ambiente === 'producao' ? 'producao' : 'testes'],
    headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: `"${svc.ns}/${svc.acao}"` },
    body: envelope(svc, corpo), pfx: cert.pfx, senha: cert.senha,
  });
  let j;
  try { j = parser.parse(r.texto || ''); } catch { j = null; }
  const falha = j && acha(j, 'Fault');
  if (r.status !== 200 || falha) throw new ErroEsocial(`O eSocial respondeu ${r.status}${falha ? `: ${acha(falha, 'Text') || acha(falha, 'faultstring') || ''}` : ''}.`);
  return j;
}

// Envia um lote; devolve { protocolo, cdResposta, descResposta, ocorrencias }
async function enviaLote({ ambiente, grupo, cnpj, cert, eventos }) {
  const j = await chamaWs(WS.envio, ambiente, lote(grupo, cnpj, cert.transmissor || cert.cnpj, eventos), cert);
  const st = acha(j, 'status') || {};
  const cd = String(st.cdResposta || '');
  return { cdResposta: cd, descResposta: String(st.descResposta || ''), protocolo: String(acha(j, 'protocoloEnvio') || ''), ocorrencias: ocorrenciasDe(st), aceito: cd === '201' || cd === '202' };
}

// Consulta o processamento; devolve { cdResposta, emProcessamento, eventos: [{ id, cdResposta, aceito, recibo, ocorrencias }] }
async function consultaLote({ ambiente, protocolo, cert }) {
  const j = await chamaWs(WS.consulta, ambiente, `<eSocial xmlns="${NS_CONSULTA}"><consultaLoteEventos><protocoloEnvio>${escTxt(protocolo)}</protocoloEnvio></consultaLoteEventos></eSocial>`, cert);
  const ret = acha(j, 'retornoProcessamentoLoteEventos') || j;
  const st = ret.status || {};
  const cd = String(st.cdResposta || '');
  const evs = (acha(ret, 'retornoEventos') || {}).evento || [];
  return {
    cdResposta: cd, descResposta: String(st.descResposta || ''), emProcessamento: cd === '101', ocorrencias: ocorrenciasDe(st),
    eventos: evs.map((ev) => {
      const proc = acha(ev, 'processamento') || {};
      const c = String(proc.cdResposta || '');
      return { id: String(ev['@Id'] || ''), cdResposta: c, descResposta: String(proc.descResposta || ''), aceito: c === '201' || c === '202', recibo: String(acha(ev, 'nrRecibo') || ''), ocorrencias: ocorrenciasDe(proc) };
    }),
  };
}

module.exports = {
  VERSAO, GRUPO, RUBRICAS, COD_LOTACAO, TAB_RUBR, idEvento, assina, lote, envelope, enviaLote, consultaLote, ideDmDev,
  s1000, s1005, s1010, s1020, s2200, s1200, s1210, s1299, classTribPadrao, fpasPadrao, ErroEsocial,
  _setTransporte: (t) => { transporte = t || requisicao; },
};
