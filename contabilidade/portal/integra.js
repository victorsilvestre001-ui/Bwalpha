// Integra Contador (SERPRO): DAS do Simples direto da Receita, sem anexar nada.
// Documentação: https://apicenter.estaleiro.serpro.gov.br/documentacao/api-integra-contador/
//   Autenticação: POST https://autenticacao.sapi.serpro.gov.br/authenticate (Basic key:secret, role-type TERCEIROS,
//   TLS com o e-CNPJ do contratante) -> access_token + jwt_token
//   Emitir DAS:   POST {gateway}/Emitir  idSistema PGDASD, idServico GERARDAS12, dados { periodoApuracao, dataConsolidacao? }
// Variáveis: INTEGRA_CONSUMER_KEY, INTEGRA_CONSUMER_SECRET, INTEGRA_CNPJ (contratante; padrão VIMARI) e
// INTEGRA_TRIAL=1 (API de demonstração, sem custo, com dados fictícios).
// O e-CNPJ do contratante é enviado pelo painel do escritório e guardado cifrado (certificado.js, id "integra-contratante").
const https = require('https');
const certificado = require('./certificado');

const ID_CERT = 'integra-contratante';
const ID_PROC = 'integra-procurador'; // e-CPF de quem tem procuração das empresas (opcional)
const procurador = require('./procurador');
const TRIAL_TOKEN = '06aef429-a981-3ec5-a1f8-71d38d86481e'; // token público da demonstração
const trial = () => process.env.INTEGRA_TRIAL === '1';
const cnpjContratante = () => String(process.env.INTEGRA_CNPJ || '24961340000147').replace(/\D/g, '');
const GATEWAY = () => (trial() ? 'https://gateway.apiserpro.serpro.gov.br/integra-contador-trial/v1' : 'https://gateway.apiserpro.serpro.gov.br/integra-contador/v1');

function situacao() {
  if (trial()) return { ativo: true, modo: 'demonstracao', contratante: cnpjContratante() };
  const chaves = !!(process.env.INTEGRA_CONSUMER_KEY && process.env.INTEGRA_CONSUMER_SECRET);
  const cert = !!certificado.carrega(ID_CERT);
  return { ativo: chaves && cert, modo: 'producao', contratante: cnpjContratante(), chaves, certificado: cert, procurador: infoProcurador() };
}

// Dados públicos do procurador conectado (nome, CPF mascarado, validade)
function infoProcurador() {
  const c = certificado.carrega(ID_PROC);
  if (!c) return null;
  try {
    const i = certificado.le(c.pfx, c.senha);
    return { nome: i.titular, cpf: i.cpf ? `${i.cpf.slice(0, 3)}.•••.•••-${i.cpf.slice(9)}` : '', validoAte: i.validoAte, token: tokenProc ? { expira: tokenProc.expiraIso } : null };
  } catch { return { erro: 'Não foi possível abrir o certificado do procurador.' }; }
}

class ErroIntegra extends Error {
  constructor(msg, status) { super(msg); this.status = status; }
}

function requisicao({ url, method = 'POST', headers = {}, body, pfx, senha }) {
  return new Promise((resolve, reject) => {
    const dados = body == null ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8');
    const h = { ...headers };
    if (dados) h['Content-Length'] = dados.length;
    const req = https.request(url, { method, headers: h, pfx, passphrase: senha, timeout: 60000 }, (res) => {
      const partes = [];
      res.on('data', (c) => partes.push(c));
      res.on('end', () => {
        const txt = Buffer.concat(partes).toString('utf8');
        let json = null;
        try { json = txt ? JSON.parse(txt) : null; } catch { json = { bruto: txt.slice(0, 500) }; }
        resolve({ status: res.statusCode, json, headers: res.headers });
      });
    });
    req.on('timeout', () => req.destroy(new ErroIntegra('O SERPRO não respondeu a tempo. Tente de novo.')));
    req.on('error', reject);
    if (dados) req.write(dados);
    req.end();
  });
}
let transporte = requisicao; // trocado nos testes

let token = null;
async function autentica() {
  if (trial()) return { access: TRIAL_TOKEN, jwt: null };
  if (token && token.expira > Date.now()) return token;
  const cert = certificado.carrega(ID_CERT);
  if (!cert) throw new ErroIntegra('Envie o e-CNPJ do escritório (contratante do Integra Contador) no painel.');
  if (!process.env.INTEGRA_CONSUMER_KEY || !process.env.INTEGRA_CONSUMER_SECRET) throw new ErroIntegra('Faltam as chaves do Integra Contador (INTEGRA_CONSUMER_KEY e INTEGRA_CONSUMER_SECRET no Railway).');
  const basic = Buffer.from(`${process.env.INTEGRA_CONSUMER_KEY}:${process.env.INTEGRA_CONSUMER_SECRET}`).toString('base64');
  const r = await transporte({
    url: 'https://autenticacao.sapi.serpro.gov.br/authenticate',
    headers: { Authorization: `Basic ${basic}`, 'role-type': 'TERCEIROS', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials', pfx: cert.pfx, senha: cert.senha,
  });
  if (r.status !== 200 || !r.json || !r.json.access_token) throw new ErroIntegra(`Não autenticou no SERPRO (${r.status}). Confira as chaves e o certificado do escritório.`, r.status);
  token = { access: r.json.access_token, jwt: r.json.jwt_token, expira: Date.now() + (Number(r.json.expires_in || 1800) - 60) * 1000 };
  return token;
}

const mensagens = (j) => ((j && j.mensagens) || []).map((m) => [m.codigo, m.texto].filter(Boolean).join(' ')).join(' | ');

// ---------- Procurador: termo assinado -> token do dia ----------
let tokenProc = null; // { token, expira (ms), expiraIso, cpf }
function abreProcurador() {
  const c = certificado.carrega(ID_PROC);
  if (!c) return null;
  const info = certificado.le(c.pfx, c.senha);
  if (!/^\d{11}$/.test(info.cpf || '')) throw new ErroIntegra('O certificado do procurador precisa ser um e-CPF.');
  const { chavePem, certB64 } = require('./nfse-nacional').abreCertificado(c.pfx, c.senha);
  return { cpf: info.cpf, nome: info.titular, chavePem, certB64 };
}
async function tokenProcurador({ forcar = false } = {}) {
  const p = abreProcurador();
  if (!p) return null;
  if (!forcar && tokenProc && tokenProc.cpf === p.cpf && tokenProc.expira > Date.now() + 60000) return tokenProc;
  const t = await autentica();
  const contr = cnpjContratante();
  const cc = certificado.carrega(ID_CERT);
  const nomeContr = cc ? certificado.le(cc.pfx, cc.senha).titular : contr;
  const xml = procurador.termoAssinado({ contratante: { numero: contr, nome: nomeContr }, procurador: { numero: p.cpf, nome: p.nome }, chavePem: p.chavePem, certB64: p.certB64 });
  const body = {
    contratante: { numero: contr, tipo: 2 }, autorPedidoDados: { numero: p.cpf, tipo: 1 }, contribuinte: { numero: p.cpf, tipo: 1 },
    pedidoDados: { idSistema: 'AUTENTICAPROCURADOR', idServico: 'ENVIOXMLASSINADO81', versaoSistema: '1.0', dados: JSON.stringify({ xml: Buffer.from(xml, 'utf8').toString('base64') }) },
  };
  const headers = { Authorization: `Bearer ${t.access}`, 'Content-Type': 'application/json', accept: 'text/plain' };
  if (t.jwt) headers.jwt_token = t.jwt;
  const r = await transporte({ url: `${GATEWAY()}/Apoiar`, headers, body });
  let tok = null;
  let expiraIso = null;
  const etag = String((r.headers && (r.headers.etag || r.headers.ETag)) || '');
  if (r.status === 304 || (!r.json && etag)) tok = (etag.match(/autenticar_procurador_token:([\w-]+)/) || [])[1];
  else {
    const j = r.json || {};
    if (r.status !== 200 || (j.status && j.status !== 200)) throw new ErroIntegra(`Termo do procurador não aceito: ${mensagens(j) || `SERPRO ${r.status}`}`, r.status);
    let d = j.dados;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = null; } }
    tok = d && d.autenticar_procurador_token;
    expiraIso = d && d.data_hora_expiracao;
  }
  if (!tok) throw new ErroIntegra('O SERPRO não devolveu o token do procurador.');
  // Vale até a meia-noite do dia seguinte (Brasília); sem data, renova em 12 horas
  const expira = expiraIso ? Date.parse(`${expiraIso}-03:00`) : Date.now() + 12 * 3600 * 1000;
  tokenProc = { token: tok, cpf: p.cpf, expira, expiraIso: new Date(expira).toISOString() };
  return tokenProc;
}

// Chama o serviço como o escritório; se a empresa não deu procuração ao CNPJ do escritório e houver
// procurador conectado, repete como procurador (autor = CPF dele + token do termo).
async function chama(verbo, cnpjContribuinte, idServico, dados, idSistema = 'PGDASD', versaoSistema = '1.0') {
  try {
    return await chamaComo(null, verbo, cnpjContribuinte, idServico, dados, idSistema, versaoSistema);
  } catch (err) {
    if (trial() || !/AcessoNegado|procura[cç][aã]o/i.test(err.message) || !certificado.carrega(ID_PROC)) throw err;
    let tp;
    try { tp = await tokenProcurador(); } catch (e2) { throw new ErroIntegra(`${err.message} | Procurador: ${e2.message}`, err.status); }
    try {
      return await chamaComo(tp, verbo, cnpjContribuinte, idServico, dados, idSistema, versaoSistema);
    } catch (e3) {
      // Token recusado (expirou antes da hora): renova uma vez
      if (/token|AUTENTICAPROCURADOR/i.test(e3.message)) return chamaComo(await tokenProcurador({ forcar: true }), verbo, cnpjContribuinte, idServico, dados, idSistema, versaoSistema);
      throw e3;
    }
  }
}

async function chamaComo(tp, verbo, cnpjContribuinte, idServico, dados, idSistema = 'PGDASD', versaoSistema = '1.0') {
  const t = await autentica();
  const contr = trial() ? '00000000000100' : cnpjContratante();
  const body = {
    contratante: { numero: contr, tipo: 2 }, autorPedidoDados: tp ? { numero: tp.cpf, tipo: 1 } : { numero: contr, tipo: 2 },
    contribuinte: { numero: trial() ? '00000000000100' : cnpjContribuinte, tipo: 2 },
    // Serviços sem parâmetro (SITFIS, pedidos de parcelamento) recebem dados vazio ("")
    pedidoDados: { idSistema, idServico, versaoSistema, dados: dados === '' ? '' : JSON.stringify(dados) },
  };
  const headers = { Authorization: `Bearer ${t.access}`, 'Content-Type': 'application/json', accept: 'text/plain' };
  if (t.jwt) headers.jwt_token = t.jwt;
  if (tp) headers.autenticar_procurador_token = tp.token;
  let r;
  for (let tentativa = 1; tentativa <= 4; tentativa++) {
    r = await transporte({ url: `${GATEWAY()}/${verbo}`, headers, body });
    if (r.status === 401 && !trial()) { token = null; const t2 = await autentica(); headers.Authorization = `Bearer ${t2.access}`; if (t2.jwt) headers.jwt_token = t2.jwt; continue; }
    if (r.status === 429 || r.status >= 500) { await new Promise((ok) => setTimeout(ok, 1500 * tentativa)); continue; }
    break;
  }
  const j = r.json || {};
  if (r.status !== 200 || (j.status && j.status !== 200)) throw new ErroIntegra(mensagens(j) || `O SERPRO respondeu ${r.status}.`, r.status);
  let lista = j.dados;
  if (typeof lista === 'string') { try { lista = JSON.parse(lista); } catch { lista = null; } }
  return { dados: lista, mensagens: mensagens(j) };
}

const aaaammdd = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');
const isoDe = (v) => { const s = String(v || ''); return /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null; };

// Gera o DAS de uma competência (AAAA-MM). Vencido: consolida multa e juros até `pagarAte` (padrão: hoje).
// Devolve { pdf (Buffer), valor, principal, multa, juros, vencimento, pagarAte, numeroDocumento }.
async function geraDas(cnpj, competencia, { vencido = false, pagarAte } = {}) {
  const dados = { periodoApuracao: competencia.replace('-', '') };
  // A Receita exige data de consolidação DEPOIS de hoje (MSG_ISN_002): padrão = amanhã (horário de Brasília)
  if (vencido) {
    const amanha = aaaammdd(new Date(Date.now() - 3 * 3600 * 1000 + 24 * 3600 * 1000));
    const pedida = pagarAte ? pagarAte.replace(/-/g, '') : '';
    dados.dataConsolidacao = pedida && pedida >= amanha ? pedida : amanha;
  }
  const { dados: lista, mensagens: msgs } = await chama('Emitir', cnpj, 'GERARDAS12', dados);
  const das = Array.isArray(lista) ? lista[0] : lista;
  if (!das || !das.pdf) throw new ErroIntegra(`A Receita não gerou o DAS${msgs ? `: ${msgs}` : '. Confira se o PGDAS-D desta competência já foi transmitido.'}`);
  const det = das.detalhamentoDas || {};
  const v = det.valores || {};
  return {
    pdf: Buffer.from(das.pdf, 'base64'), valor: Number(v.total) || 0, principal: Number(v.principal) || 0, multa: Number(v.multa) || 0, juros: Number(v.juros) || 0,
    vencimento: isoDe(det.dataVencimento), pagarAte: isoDe(det.dataLimiteAcolhimento) || isoDe(dados.dataConsolidacao), numeroDocumento: det.numeroDocumento || '',
  };
}

// Transmite (ou só valida) uma declaração do PGDAS-D (TRANSDECLARACAO11, verbo Declarar).
// transmitir=false: a Receita confere e devolve os valores devidos, sem gravar.
async function transmitePgdas(cnpj, competencia, declaracao, { transmitir = true } = {}) {
  const pa = Number(competencia.replace('-', ''));
  const dados = { cnpjCompleto: cnpj, pa, indicadorTransmissao: !!transmitir, indicadorComparacao: false, declaracao };
  const { dados: lista, mensagens: msgs } = await chama('Declarar', cnpj, 'TRANSDECLARACAO11', dados);
  const d = Array.isArray(lista) ? lista[0] : lista;
  if (!transmitir) {
    const valoresDevidos = (d && d.valoresDevidos) || [];
    return { validado: true, mensagens: msgs, valoresDevidos, totalDevido: Math.round(valoresDevidos.reduce((t, v) => t + (Number(v.valor) || 0), 0) * 100) / 100 };
  }
  if (!d || !d.idDeclaracao) throw new ErroIntegra(`A Receita não confirmou a entrega${msgs ? `: ${msgs}` : '.'}`);
  const pdf = (b) => (b ? Buffer.from(b, 'base64') : null);
  const maed = d.detalhamentoDarfMaed || null;
  return {
    idDeclaracao: d.idDeclaracao, transmitidaEm: d.dataHoraTransmissao || '', mensagens: msgs,
    declaracao: pdf(d.declaracao), recibo: pdf(d.recibo), notificacaoMaed: pdf(d.notificacaoMaed), darfMaed: pdf(d.darf),
    multa: maed && maed.valores ? { total: Number(maed.valores.total) || 0, vencimento: isoDe(maed.dataVencimento), numeroDocumento: maed.numeroDocumento || '' } : null,
  };
}

// Entrega o PGDAS-D de um mês SEM MOVIMENTO: receita 0, estabelecimento sem atividades.
// Devolve { idDeclaracao, transmitidaEm, mensagens, multa (MAED) e os PDFs }.
async function entregaSemMovimento(cnpj, competencia, { transmitir = true } = {}) {
  const pa = Number(competencia.replace('-', ''));
  return transmitePgdas(cnpj, competencia, {
    tipoDeclaracao: 1, receitaPaCompetenciaInterno: 0, receitaPaCompetenciaExterno: 0,
    estabelecimentos: [{ cnpjCompleto: cnpj }],
    // A partir de 11/2026 a Receita exige a folha do mês (zero, sem empregados)
    ...(pa >= 202611 ? { folhasSalario: [{ pa, valor: 0 }] } : {}),
  }, { transmitir });
}

// Entrega o PGDAS-D COM MOVIMENTO. atividades: [{ idAtividade, valor }] (ver apuracao.atividadesPgdas);
// folha: folha de salários do mês (fator R). Mercado interno, um estabelecimento (a matriz).
async function entregaPgdas(cnpj, competencia, { atividades, folha = 0, transmitir = true }) {
  const pa = Number(competencia.replace('-', ''));
  const receita = Math.round(atividades.reduce((t, a) => t + a.valor, 0) * 100) / 100;
  return transmitePgdas(cnpj, competencia, {
    tipoDeclaracao: 1, receitaPaCompetenciaInterno: receita, receitaPaCompetenciaExterno: 0,
    ...(pa >= 202611 || folha > 0 ? { folhasSalario: [{ pa, valor: Math.round(folha * 100) / 100 }] } : {}),
    estabelecimentos: [{
      cnpjCompleto: cnpj,
      atividades: atividades.map((a) => ({ idAtividade: a.idAtividade, valorAtividade: a.valor, receitasAtividade: [{ valor: a.valor }] })),
    }],
  }, { transmitir });
}

// ---------- DCTFWeb (INSS e IRRF do pró-labore e da folha) ----------
// A declaração nasce do eSocial fechado (S-1299). Passos: CONSXMLDECLARACAO38 (XML da declaração em
// andamento) -> assinar a tag ConteudoDeclaracao com o certificado do autor do pedido -> TRANSDECLARACAO310
// -> GERARGUIA31 (DARF). Categoria 40 = geral mensal.
const C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';
const NS_DS = 'http://www.w3.org/2000/09/xmldsig#';
const escAttr = (v) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;').replace(/\t/g, '&#x9;').replace(/\n/g, '&#xA;').replace(/\r/g, '&#xD;');
const desEsc = (v) => v.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&amp;/g, '&');
const atributos = (txt) => { const r = []; const re = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g; let m; while ((m = re.exec(txt))) r.push([m[1], desEsc(m[3] !== undefined ? m[3] : m[4])]); return r; };

// Forma canônica (C14N 1.0, sem comentários) do elemento `tag`, com os namespaces herdados dos ancestrais.
// Suficiente para o XML que a própria Receita devolve (sem DTD, sem CDATA).
function canonicoDe(xml, tag) {
  const ini = xml.search(new RegExp(`<${tag}[\\s>/]`));
  if (ini < 0) throw new ErroIntegra(`A declaração não tem a tag ${tag}.`);
  // Namespaces declarados nos ancestrais (pilha de abertura de tags antes do elemento)
  const herdados = {};
  const pilha = [];
  const reTag = /<(\/?)([^\s>/!?]+)([^>]*?)(\/?)>/g;
  let m;
  reTag.lastIndex = 0;
  while ((m = reTag.exec(xml)) && m.index < ini) {
    if (m[1]) pilha.pop();
    else if (!m[4]) pilha.push(atributos(m[3]).filter(([n]) => n === 'xmlns' || n.startsWith('xmlns:')));
  }
  for (const decl of pilha) for (const [n, v] of decl) herdados[n] = v;
  // Percorre o elemento e escreve na forma canônica
  let out = '';
  let prof = 0;
  let pos = ini;
  const re = /<(\/?)([^\s>/!?]+)([^>]*?)(\/?)>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>/g;
  re.lastIndex = ini;
  const ctx = [{ ...herdados, __emitidos: {} }];
  while ((m = re.exec(xml))) {
    const texto = xml.slice(pos, m.index);
    if (prof > 0) out += desEsc(texto).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#xD;');
    pos = re.lastIndex;
    if (!m[2]) continue; // comentário ou instrução de processamento
    const nome = m[2];
    if (m[1]) { out += `</${nome}>`; prof--; ctx.pop(); if (prof === 0) break; continue; }
    const attrs = atributos(m[3]);
    const pai = ctx[ctx.length - 1];
    const escopo = { ...pai };
    for (const [n, v] of attrs) if (n === 'xmlns' || n.startsWith('xmlns:')) escopo[n] = v;
    // Na raiz do trecho: todos os namespaces em escopo; abaixo dela, só os que mudaram
    const ns = Object.keys(escopo).filter((n) => n !== '__emitidos' && (n === 'xmlns' || n.startsWith('xmlns:')))
      .filter((n) => (prof === 0 ? !(n === 'xmlns' && escopo[n] === '') : pai.__emitidos[n] !== escopo[n] && !(n === 'xmlns' && escopo[n] === '' && pai.__emitidos[n] === undefined)));
    const emitidos = { ...pai.__emitidos };
    for (const n of ns) emitidos[n] = escopo[n];
    ns.sort((a, b) => (a === 'xmlns' ? -1 : b === 'xmlns' ? 1 : a.localeCompare(b)));
    const nsUri = (pref) => escopo[pref ? `xmlns:${pref}` : 'xmlns'] || '';
    const comuns = attrs.filter(([n]) => n !== 'xmlns' && !n.startsWith('xmlns:'))
      .map(([n, v]) => ({ n, v, uri: n.includes(':') ? nsUri(n.split(':')[0]) : '', local: n.includes(':') ? n.split(':')[1] : n }))
      .sort((a, b) => (a.uri === b.uri ? (a.local < b.local ? -1 : a.local > b.local ? 1 : 0) : a.uri < b.uri ? -1 : 1));
    out += `<${nome}${ns.map((n) => ` ${n}="${escAttr(escopo[n])}"`).join('')}${comuns.map((a) => ` ${a.n}="${escAttr(a.v)}"`).join('')}>`;
    if (m[4]) { out += `</${nome}>`; if (prof === 0) break; continue; }
    prof++;
    ctx.push({ ...escopo, __emitidos: emitidos });
  }
  return out;
}

// Assina a tag ConteudoDeclaracao (XMLDSig envelopada, RSA-SHA256, C14N) e põe a assinatura logo depois dela
function assinaDctfweb(xml, { chavePem, certB64 }) {
  const crypto = require('crypto');
  const abre = xml.match(/<ConteudoDeclaracao\b[^>]*>/);
  if (!abre) throw new ErroIntegra('A declaração da DCTFWeb não tem a tag ConteudoDeclaracao.');
  const id = (atributos(abre[0].slice(19, -1)).find(([n]) => /^id$/i.test(n)) || [])[1];
  const digest = crypto.createHash('sha256').update(canonicoDe(xml, 'ConteudoDeclaracao'), 'utf8').digest('base64');
  const signedInfo = `<ds:SignedInfo xmlns:ds="${NS_DS}"><ds:CanonicalizationMethod Algorithm="${C14N}"></ds:CanonicalizationMethod>`
    + '<ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"></ds:SignatureMethod>'
    + `<ds:Reference URI="${id ? `#${id}` : ''}"><ds:Transforms><ds:Transform Algorithm="${NS_DS}enveloped-signature"></ds:Transform>`
    + `<ds:Transform Algorithm="${C14N}"></ds:Transform></ds:Transforms>`
    + '<ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"></ds:DigestMethod>'
    + `<ds:DigestValue>${digest}</ds:DigestValue></ds:Reference></ds:SignedInfo>`;
  const valor = crypto.createSign('RSA-SHA256').update(signedInfo, 'utf8').sign(chavePem, 'base64');
  const assinatura = `<ds:Signature xmlns:ds="${NS_DS}">${signedInfo}<ds:SignatureValue>${valor}</ds:SignatureValue>`
    + `<ds:KeyInfo><ds:X509Data><ds:X509Certificate>${certB64}</ds:X509Certificate></ds:X509Data></ds:KeyInfo></ds:Signature>`;
  const fimTag = '</ConteudoDeclaracao>';
  const fim = xml.indexOf(fimTag) + fimTag.length;
  return xml.slice(0, fim) + assinatura + xml.slice(fim);
}

// Chave e certificado de quem assina: o autor do pedido (e-CNPJ do escritório ou e-CPF do procurador)
function chaveDe(idCert) {
  const c = certificado.carrega(idCert);
  if (!c) throw new ErroIntegra('Certificado do escritório não encontrado para assinar a DCTFWeb.');
  return require('./nfse-nacional').abreCertificado(c.pfx, c.senha);
}

// Entrega a DCTFWeb do mês e gera o DARF. Devolve { recibo, pdf (DARF), mensagens }.
// Sem declaração em andamento (eSocial ainda não fechado) a Receita responde erro: quem chama tenta de novo depois.
async function entregaDctfweb(cnpj, competencia) {
  const [anoPA, mesPA] = competencia.split('-');
  const base = { categoria: 40, anoPA, mesPA };
  const transmite = async (tp) => {
    const { dados: x } = await chamaComo(tp, 'Consultar', cnpj, 'CONSXMLDECLARACAO38', base, 'DCTFWEB');
    const b64 = x && (x.XMLStringBase64 || x.xmlStringBase64);
    if (!b64) throw new ErroIntegra('A Receita não devolveu a DCTFWeb em andamento (o eSocial do mês já foi fechado?).');
    const xml = Buffer.from(b64, 'base64').toString('utf8');
    const assinado = assinaDctfweb(xml, chaveDe(tp ? ID_PROC : ID_CERT));
    const { dados: t, mensagens: msgs } = await chamaComo(tp, 'Declarar', cnpj, 'TRANSDECLARACAO310', { ...base, xmlAssinadoBase64: Buffer.from(assinado, 'utf8').toString('base64') }, 'DCTFWEB');
    return { recibo: (t && (t.NumeroRecibo || t.numeroRecibo)) || '', mensagens: msgs };
  };
  let r;
  let tp = null;
  try { r = await transmite(null); } catch (err) {
    if (trial() || !/AcessoNegado|procura[cç][aã]o/i.test(err.message) || !certificado.carrega(ID_PROC)) throw err;
    tp = await tokenProcurador();
    r = await transmite(tp);
  }
  const { dados: g } = await chamaComo(tp, 'Emitir', cnpj, 'GERARGUIA31', base, 'DCTFWEB');
  const pdf = g && (g.PDFByteArrayBase64 || g.pdfByteArrayBase64);
  return { ...r, pdf: pdf ? Buffer.from(pdf, 'base64') : null };
}

// Opção pelo regime de apuração do ano (REGIMEAPURACAO / EFETUAROPCAOREGIME101). Irretratável no ano.
// A Receita exige que o texto (COMPETENCIA/CAIXA) combine com o código; se o código não bater,
// ela recusa (MSG_ISN_053) e tentamos o outro — nunca grava o regime errado.
async function opcaoRegime(cnpj, ano, regime = 'COMPETENCIA') {
  const descritivo = regime === 'CAIXA' ? 'CAIXA' : 'COMPETENCIA';
  const tentativas = descritivo === 'COMPETENCIA' ? [0, 1] : [1, 0];
  let ultimoErro;
  for (const tipoRegime of tentativas) {
    try {
      const { dados, mensagens: msgs } = await chama('Declarar', cnpj, 'EFETUAROPCAOREGIME101', { anoOpcao: Number(ano), tipoRegime, descritivoRegime: descritivo, deAcordoResolucao: true }, 'REGIMEAPURACAO');
      const d = Array.isArray(dados) ? dados[0] : dados;
      return { regime: (d && d.regimeEscolhido) || descritivo, ano: Number(ano), em: d && d.dataHoraOpcao ? String(d.dataHoraOpcao) : '', demonstrativo: d && d.demonstrativoPdf ? Buffer.from(d.demonstrativoPdf, 'base64') : null, mensagens: msgs };
    } catch (err) {
      ultimoErro = err;
      if (/MSG_ISN_052/.test(err.message)) return { regime: descritivo, ano: Number(ano), jaFeita: true, mensagens: err.message };
      if (!/MSG_ISN_053|MSG_ISN_060/.test(err.message)) throw err;
    }
  }
  throw ultimoErro;
}

// DEFIS do ano (DEFIS / TRANSDECLARACAO141) de empresa sem movimento: tudo zerado, com os sócios
// (CPF e % do capital, soma 100%). Devolve { idDefis, declaracao, recibo, mensagens }.
async function entregaDefis(cnpj, ano, { socios = [], saldoCaixaInicial = 0, saldoCaixaFinal = 0, empregadosInicio = 0, empregadosFim = 0 } = {}) {
  const lista = socios.map((s) => ({ cpf: String(s.cpf || '').replace(/\D/g, ''), rendimentosIsentos: 0, rendimentosTributaveis: 0, participacaoCapitalSocial: Number(s.participacao), irRetidoFonte: 0 }));
  if (!lista.length || lista.some((s) => s.cpf.length !== 11)) throw new ErroIntegra('Informe o CPF (11 dígitos) de cada sócio.');
  const soma = Math.round(lista.reduce((t, s) => t + s.participacaoCapitalSocial, 0) * 100) / 100;
  if (soma !== 100) throw new ErroIntegra(`A participação dos sócios precisa somar 100% (está ${soma}%).`);
  const dados = {
    ano: Number(ano),
    empresa: {
      ganhoCapital: 0, qtdEmpregadoInicial: Number(empregadosInicio) || 0, qtdEmpregadoFinal: Number(empregadosFim) || 0, receitaExportacaoDireta: 0, ganhoRendaVariavel: 0,
      socios: lista,
      estabelecimentos: [{
        cnpjCompleto: cnpj, estoqueInicial: 0, estoqueFinal: 0, saldoCaixaInicial: Number(saldoCaixaInicial) || 0, saldoCaixaFinal: Number(saldoCaixaFinal) || 0,
        aquisicoesMercadoInterno: 0, importacoes: 0, totalEntradasPorTransferencia: 0, totalSaidasPorTransferencia: 0, totalDevolucoesVendas: 0, totalEntradas: 0, totalDevolucoesCompras: 0, totalDespesas: 0,
      }],
    },
  };
  const { dados: d0, mensagens: msgs } = await chama('Declarar', cnpj, 'TRANSDECLARACAO141', dados, 'DEFIS');
  const d = Array.isArray(d0) ? d0[0] : d0;
  if (!d || !d.idDefis) throw new ErroIntegra(`A Receita não confirmou a DEFIS${msgs ? `: ${msgs}` : '.'}`);
  return { idDefis: d.idDefis, declaracao: d.declaracaoPdf ? Buffer.from(d.declaracaoPdf, 'base64') : null, recibo: d.reciboPdf ? Buffer.from(d.reciboPdf, 'base64') : null, mensagens: msgs };
}

// ---------- Situação fiscal (SITFIS) ----------
// 1) Apoiar SOLICITARPROTOCOLO91 -> protocolo e tempo de espera; 2) Emitir RELATORIOSITFIS92 -> PDF.
// Enquanto o relatório processa, a Receita responde 202/204 com novo tempo de espera.
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
let esperaSitfis = espera; // trocável nos testes

// Lê do PDF as pendências (débitos, omissões, PGFN) para o resumo do painel
function resumoSitfis(texto) {
  const t = String(texto || '').replace(/\r/g, '');
  const pendencias = [...new Set([...t.matchAll(/Pend[eê]ncia\s*-\s*([^\n]{3,120})/gi)].map((m) => m[1].trim()))];
  const semPendencia = /N[aã]o foram detectadas pend[eê]ncias/i.test(t) && !pendencias.length;
  return { regular: semPendencia || !pendencias.length, pendencias };
}

async function situacaoFiscal(cnpj) {
  const { dados: d1 } = await chama('Apoiar', cnpj, 'SOLICITARPROTOCOLO91', '', 'SITFIS', '2.0');
  const p = Array.isArray(d1) ? d1[0] : d1;
  const protocolo = p && p.protocoloRelatorio;
  if (!protocolo) throw new ErroIntegra('A Receita não devolveu o protocolo do relatório de situação fiscal.');
  let aguardar = Math.min(Math.max(Number(p.tempoEspera) || 4000, 1000), 30000);
  for (let tentativa = 1; tentativa <= 8; tentativa++) {
    await esperaSitfis(aguardar);
    try {
      const { dados: d2 } = await chama('Emitir', cnpj, 'RELATORIOSITFIS92', { protocoloRelatorio: protocolo }, 'SITFIS', '2.0');
      const r = Array.isArray(d2) ? d2[0] : d2;
      if (r && r.pdf) {
        const pdf = Buffer.from(r.pdf, 'base64');
        let texto = '';
        try { texto = (await require('pdf-parse/lib/pdf-parse.js')(pdf)).text; } catch { /* sem texto */ }
        return { pdf, ...resumoSitfis(texto) };
      }
      aguardar = Math.min(Math.max(Number(r && r.tempoEspera) || 4000, 1000), 30000);
    } catch (err) {
      if (![202, 204].includes(err.status) && !/SC02|processamento/i.test(err.message)) throw err;
    }
  }
  throw new ErroIntegra('O relatório de situação fiscal ainda está em processamento na Receita. Tente de novo em alguns minutos.');
}

// ---------- Parcelamentos do Simples (PARCSN) e do MEI (PARCMEI) ----------
const SERV_PARC = { PARCSN: { pedidos: 'PEDIDOSPARC163', parcelas: 'PARCELASPARAGERAR162', das: 'GERARDAS161' }, PARCMEI: { pedidos: 'PEDIDOSPARC203', parcelas: 'PARCELASPARAGERAR202', das: 'GERARDAS201' } };
async function parcelamentos(cnpj, { mei = false } = {}) {
  const sis = mei ? 'PARCMEI' : 'PARCSN';
  const { dados: dp } = await chama('Consultar', cnpj, SERV_PARC[sis].pedidos, '', sis);
  const pedidos = ((dp && dp.parcelamentos) || []).map((x) => ({ numero: x.numero, pedidoEm: isoDe(x.dataDoPedido), situacao: x.situacao || '', situacaoEm: isoDe(x.dataDaSituacao) }));
  let parcelas = [];
  if (pedidos.some((x) => /deferido|ativo|em parcelamento|consolidado/i.test(x.situacao))) {
    try {
      const { dados: dl } = await chama('Consultar', cnpj, SERV_PARC[sis].parcelas, '', sis);
      parcelas = ((dl && dl.listaParcela) || []).map((x) => ({ parcela: `${String(x.parcela).slice(0, 4)}-${String(x.parcela).slice(4, 6)}`, valor: Number(x.valor) || 0 }));
    } catch (err) { if (!/MSG|n[aã]o h[aá]/i.test(err.message)) throw err; }
  }
  return { modalidade: sis, pedidos, parcelas };
}
async function dasParcela(cnpj, parcela, { mei = false } = {}) {
  const sis = mei ? 'PARCMEI' : 'PARCSN';
  const { dados: d, mensagens: msgs } = await chama('Emitir', cnpj, SERV_PARC[sis].das, { parcelaParaEmitir: Number(String(parcela).replace('-', '')) }, sis);
  const r = Array.isArray(d) ? d[0] : d;
  if (!r || !r.docArrecadacaoPdfB64) throw new ErroIntegra(`A Receita não gerou o DAS da parcela${msgs ? `: ${msgs}` : '.'}`);
  return Buffer.from(r.docArrecadacaoPdfB64, 'base64');
}

// ---------- Conferência: o que foi declarado no PGDAS-D ----------
const dinheiroBr = (s) => Number(String(s || '0').replace(/\./g, '').replace(',', '.')) || 0;

// Lista do ano (CONSDECLARACAO13): por competência, se declarou, a última declaração e os DAS (pago ou não)
async function declaracoesDoAno(cnpj, ano) {
  const { dados } = await chama('Consultar', cnpj, 'CONSDECLARACAO13', { anoCalendario: String(ano) });
  const porMes = {};
  for (const p of (dados && dados.periodos) || []) {
    const comp = `${String(p.periodoApuracao).slice(0, 4)}-${String(p.periodoApuracao).slice(4, 6)}`;
    const decls = (p.operacoes || []).filter((o) => o.indiceDeclaracao);
    const das = (p.operacoes || []).filter((o) => o.indiceDas).map((o) => ({ numero: o.indiceDas.numeroDas, emitidoEm: o.indiceDas.datahoraEmissaoDas, pago: !!o.indiceDas.dasPago }));
    const ultima = decls[decls.length - 1];
    porMes[comp] = {
      declarada: decls.length > 0, retificada: decls.length > 1,
      ultima: ultima ? { tipo: ultima.tipoOperacao, numero: ultima.indiceDeclaracao.numeroDeclaracao, transmitidaEm: ultima.indiceDeclaracao.dataHoraTransmissao, malha: ultima.indiceDeclaracao.malha || '' } : null,
      das, dasPago: das.some((d) => d.pago),
    };
  }
  return porMes;
}

// Lê do PDF da declaração a receita do período (RPA) e o débito declarado
async function lePdfDeclaracao(buf) {
  const pdf = require('pdf-parse/lib/pdf-parse.js');
  const { text } = await pdf(buf);
  const t = text.replace(/\r/g, '');
  // Valores podem vir separados por espaço ("36.500,00 0,00 36.500,00") ou colados ("36.500,000,0036.500,00")
  const V = '(\\d{1,3}(?:\\.\\d{3})*,\\d{2})';
  const rpa = t.match(new RegExp(`Receita Bruta do PA \\(RPA\\) - Compet[eê]ncia\\s*${V}\\s*${V}\\s*${V}`));
  const receitaTxt = rpa ? rpa[3] : null;
  // Débito declarado: no resumo vem logo depois da receita auferida ("36.500,00 2.190,00")
  let debito = null;
  const resumo = t.slice(Math.max(0, t.search(/Resumo da Declara[cç][aã]o/)));
  if (receitaTxt) {
    const m = resumo.match(new RegExp(`${receitaTxt.replace(/\./g, '\\.')}\\s*${V}`));
    if (m) debito = dinheiroBr(m[1]);
  }
  return {
    receita: receitaTxt ? dinheiroBr(receitaTxt) : null,
    debito,
    tipo: /Declara[cç][aã]o Retificadora/i.test(t) ? 'Retificadora' : 'Original',
  };
}

// Última declaração do mês (CONSULTIMADECREC14): número + valores lidos do PDF
async function declaracaoDoMes(cnpj, competencia) {
  const { dados } = await chama('Consultar', cnpj, 'CONSULTIMADECREC14', { periodoApuracao: competencia.replace('-', '') });
  if (!dados || !dados.declaracao || !dados.declaracao.pdf) return null;
  const buf = Buffer.from(dados.declaracao.pdf, 'base64');
  const lido = await lePdfDeclaracao(buf).catch((err) => ({ receita: null, debito: null, tipo: '', erro: err.message }));
  // Quando não dá para ler os valores, devolve um trecho do texto (só ao escritório) para ajustar a leitura
  if (lido.receita == null) {
    try { const pdf = require('pdf-parse/lib/pdf-parse.js'); const { text } = await pdf(buf); lido.amostra = text.replace(/\s+\n/g, '\n').slice(0, 3000); } catch (err) { lido.amostra = `erro ao ler o PDF: ${err.message}`; }
  }
  return { numero: dados.numeroDeclaracao || '', ...lido };
}

module.exports = { ID_PROC, tokenProcurador, situacao, geraDas, entregaSemMovimento, entregaPgdas, entregaDctfweb, assinaDctfweb, canonicoDe, opcaoRegime, entregaDefis, situacaoFiscal, resumoSitfis, parcelamentos, dasParcela, _setEspera: (f) => { esperaSitfis = f || espera; }, declaracoesDoAno, declaracaoDoMes, lePdfDeclaracao, ID_CERT, trial, ErroIntegra, _setTransporte: (t) => { transporte = t || requisicao; token = null; } };
