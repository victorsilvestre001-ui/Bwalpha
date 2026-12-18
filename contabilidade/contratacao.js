// Contratação do plano mensal pelo site, em duas partes:
// 1) o cliente escolhe o plano, informa o contato e fecha o contrato (status "cadastro");
// 2) depois de fechado, completa o cadastro: empresa, sócios e documentos (status "novo"). Tudo fica no volume (DADOS_DIR/contratacoes/<id>/),
// fora da pasta pública; só o painel do escritório lê os documentos.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const { DADOS_DIR } = require('./pgfn/formato');
const { buscaCep } = require('./portal/obra');
const canais = require('./portal/canais');
const cnpjUtil = require('./cnpj');
const contrato = require('./contrato');

const PASTA = process.env.PASTA_CONTRATACOES || path.join(DADOS_DIR, 'contratacoes');
const MAX_ARQUIVO = 10 * 1024 * 1024;
const MAX_ARQUIVOS = 40;
const TIPOS = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/heic': '.heic', 'image/heif': '.heif' };
const PLANOS = new Set(['mensal_mei', 'mensal_simples', 'mensal_presumido']);
const SITUACOES = new Set(['abrir', 'trocar', 'mei']);
const EDITAVEL = new Set(['rascunho', 'cadastro']);
const ARQUIVOS_ABERTOS = new Set(['rascunho', 'cadastro', 'aguardando_cliente']);
// Enviar mais documentos continua possível depois do cadastro; apagar, não
const RECEBE_ARQUIVO = new Set([...ARQUIVOS_ABERTOS, 'novo', 'em_analise']);
const STATUS = new Set(['rascunho', 'cadastro', 'novo', 'em_analise', 'aguardando_cliente', 'concluido', 'cancelado']);

const CODIGO_MS = 10 * 60 * 1000;
const MAX_TENTATIVAS = 5;
const MAX_CODIGOS_HORA = 5;

const txt = (v, max = 200) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const so = (v, max = 20) => String(v || '').replace(/\D/g, '').slice(0, max);
const idValido = (id) => /^[a-f0-9-]{36}$/.test(String(id || ''));
const pastaDe = (id) => path.join(PASTA, id);
const arqPedido = (id) => path.join(pastaDe(id), 'pedido.json');

function le(id) {
  if (!idValido(id)) return null;
  try { return JSON.parse(fs.readFileSync(arqPedido(id), 'utf8')); } catch { return null; }
}
function grava(p) {
  fs.mkdirSync(pastaDe(p.id), { recursive: true });
  const tmp = arqPedido(p.id) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(p, null, 1));
  fs.renameSync(tmp, arqPedido(p.id));
}
function tokenOk(p, token) {
  if (!p || typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) return false;
  return crypto.timingSafeEqual(Buffer.from(p.token), Buffer.from(token));
}

function cpfValido(c) {
  if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  return [9, 10].every((t) => { let s = 0; for (let i = 0; i < t; i++) s += +c[i] * (t + 1 - i); return ((s * 10) % 11) % 10 === +c[t]; });
}
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z ]/g, ' ').replace(/\s+/g, ' ').trim();
const escHtml = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const limpaEndereco = (end = {}) => ({ cep: so(end.cep, 8), logradouro: txt(end.logradouro, 120), numero: txt(end.numero, 12), complemento: txt(end.complemento, 60), bairro: txt(end.bairro, 80), municipio: txt(end.municipio, 80), uf: txt(end.uf, 2).toUpperCase() });
const hashCodigo = (p, codigo) => crypto.createHmac('sha256', p.token).update(String(codigo)).digest('hex');
const mascaraContato = (canal, v) => (canal === 'email' ? v.replace(/^(.{1,2})[^@]*(@.*)$/, '$1•••$2') : v.replace(/^(\d{2})\d+(\d{4})$/, '($1) •••••-$2'));

// Limpa o que veio do formulário (nunca guarda o que não for esperado)
function limpaDados(b = {}) {
  const e = b.empresa || {};
  const end = e.endereco || {};
  const c = b.contato || {};
  return {
    plano: PLANOS.has(b.plano) ? b.plano : 'mensal_simples',
    situacao: SITUACOES.has(b.situacao) ? b.situacao : 'abrir',
    ramo: ['transporte', 'comercio', 'servico'].includes(b.ramo) ? b.ramo : '',
    contato: { nome: txt(c.nome, 120), email: txt(c.email, 120), telefone: so(c.telefone, 13) },
    // Quem assina o contrato: a pessoa (abertura) ou a empresa representada por ela
    assinante: { cpf: so((b.assinante || {}).cpf, 11), cnpj: so((b.assinante || {}).cnpj, 14), razaoSocial: txt((b.assinante || {}).razaoSocial, 160), endereco: limpaEndereco((b.assinante || {}).endereco) },
    empresa: {
      cnpj: so(e.cnpj, 14),
      razaoSocial: txt(e.razaoSocial, 160),
      nomes: (Array.isArray(e.nomes) ? e.nomes : []).map((n) => txt(n, 120)).filter(Boolean).slice(0, 3),
      fantasia: txt(e.fantasia, 120),
      atividade: txt(e.atividade, 1500),
      tipoAtividade: ['servico', 'comercio', 'industria', 'misto'].includes(e.tipoAtividade) ? e.tipoAtividade : '',
      local: ['residencia', 'comercial', 'virtual', 'sem_ponto'].includes(e.local) ? e.local : '',
      endereco: limpaEndereco(end),
      capital: Math.max(0, Math.min(1e9, Number(e.capital) || 0)),
      faturamento: Math.max(0, Math.min(1e9, Number(e.faturamento) || 0)),
      funcionarios: Math.max(0, Math.min(9999, parseInt(e.funcionarios, 10) || 0)),
      contadorAtual: txt(e.contadorAtual, 160),
      observacoes: txt(e.observacoes, 1500),
    },
    socios: (Array.isArray(b.socios) ? b.socios : []).slice(0, 10).map((s) => ({
      nome: txt(s.nome, 120), cpf: so(s.cpf, 11), email: txt(s.email, 120), telefone: so(s.telefone, 13),
      estadoCivil: txt(s.estadoCivil, 40), regimeBens: txt(s.regimeBens, 60), profissao: txt(s.profissao, 80),
      participacao: Math.max(0, Math.min(100, Number(s.participacao) || 0)), administrador: !!s.administrador,
    })),
    docsDepois: (Array.isArray(b.docsDepois) ? b.docsDepois : []).map((d) => txt(d, 60)).slice(0, 40),
  };
}

// Depois de fechado, o que o cliente aceitou não muda (nem o CNPJ que está no contrato)
function travaAceito(p, novos) {
  Object.assign(novos, { plano: p.plano, situacao: p.situacao, ramo: p.ramo, contato: p.contato, assinante: p.assinante });
  if (p.assinatura && p.situacao !== 'abrir') novos.empresa.cnpj = p.assinante.cnpj;
  return novos;
}

// Documentos pedidos para cada situação (o painel e a página usam a mesma lista)
function documentosPedidos(d) {
  const lista = [];
  (d.socios.length ? d.socios : [{ nome: 'Sócio' }]).forEach((s, i) => {
    const quem = s.nome || `Sócio ${i + 1}`;
    lista.push({ id: `socio${i}-identidade`, nome: `RG ou CNH de ${quem}`, obrigatorio: true });
    lista.push({ id: `socio${i}-residencia`, nome: `Comprovante de residência de ${quem}`, obrigatorio: true });
  });
  if (d.situacao === 'abrir') {
    if (d.empresa.local === 'comercial') lista.push({ id: 'imovel-iptu', nome: 'IPTU ou contrato de locação do imóvel da empresa', obrigatorio: true });
    if (d.empresa.local === 'residencia') lista.push({ id: 'imovel-iptu', nome: 'IPTU do imóvel (a folha com a inscrição imobiliária)', obrigatorio: true });
  } else {
    lista.push({ id: 'empresa-contrato', nome: d.situacao === 'mei' ? 'Certificado da Condição de MEI (CCMEI)' : 'Contrato social e últimas alterações', obrigatorio: true });
    if (d.situacao === 'trocar') lista.push({ id: 'empresa-balanco', nome: 'Último balanço ou DEFIS (se tiver)', obrigatorio: false });
  }
  lista.push({ id: 'outros', nome: 'Outros documentos (opcional)', obrigatorio: false });
  return lista;
}

function resumoPublico(p) {
  return { id: p.id, protocolo: p.protocolo, status: p.status, documentos: documentosPedidos(p), arquivos: p.arquivos.map(({ id, doc, nome, tamanho }) => ({ id, doc, nome, tamanho })), ...(p.assinatura ? { assinado: { em: p.assinatura.em, pdf: linkPdf(p) } } : {}) };
}
const linkPdf = (p) => `/api/contratacao/${p.id}/contrato.pdf?k=${p.contrato.chave}`;
// O painel nunca recebe o token do cliente, o código nem a chave do link
function paraPainel({ token, codigo, contrato: c, ...p }) {
  return { ...p, documentos: documentosPedidos(p), contrato: c ? { numero: c.doc.numero, versao: c.doc.versao, hash: c.hash } : null };
}
const arqPdf = (id) => path.join(pastaDe(id), 'contrato-assinado.pdf');
async function pdfAssinado(p) {
  try { return fs.readFileSync(arqPdf(p.id)); } catch { /* ainda não gerado */ }
  const buf = await contrato.pdf(p.contrato.doc, p.assinatura);
  fs.writeFileSync(arqPdf(p.id), buf);
  return buf;
}

module.exports = function contratacao({ tabelaPrecos, adminOk, buscaCnpj, site = '' }) {
  const publico = express.Router();
  const limiteCriar = rateLimit({ windowMs: 60 * 60 * 1000, limit: 20, message: { erro: 'Muitos pedidos seguidos. Tente de novo mais tarde.' } });
  const limiteArquivo = rateLimit({ windowMs: 10 * 60 * 1000, limit: 120, message: { erro: 'Muitos envios seguidos. Espere alguns minutos.' } });

  publico.get('/cep/:cep', async (req, res) => {
    const r = await buscaCep(req.params.cep).catch(() => null);
    if (!r) return res.status(404).json({ erro: 'CEP não encontrado.' });
    res.json(r);
  });

  publico.get('/assinatura', (req, res) => res.json({ ativa: contrato.ativa(), canais: contrato.canaisCodigo() }));

  // Cria o pedido (rascunho) e devolve o token que autoriza os envios de arquivo
  publico.post('/', limiteCriar, (req, res) => {
    const dados = limpaDados(req.body);
    if (!dados.contato.nome || !dados.contato.telefone) return res.status(400).json({ erro: 'Informe seu nome e WhatsApp.' });
    const agora = new Date();
    const p = {
      id: crypto.randomUUID(), token: crypto.randomBytes(32).toString('hex'),
      protocolo: `K${agora.toISOString().slice(2, 10).replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      criadoEm: agora.toISOString(), atualizadoEm: agora.toISOString(), status: 'rascunho', arquivos: [], historico: [], ...dados,
    };
    grava(p);
    res.json({ ...resumoPublico(p), token: p.token });
  });

  // Atualiza os dados enquanto o cliente ainda não concluiu
  publico.put('/:id', (req, res) => {
    const p = le(req.params.id);
    if (!tokenOk(p, req.get('x-token'))) return res.status(404).json({ erro: 'Pedido não encontrado.' });
    if (!EDITAVEL.has(p.status)) return res.status(409).json({ erro: 'Este pedido já foi enviado.' });
    const novos = limpaDados(req.body);
    // Depois de fechado, plano, situação e contato ficam como foram aceitos
    if (p.status !== 'rascunho') travaAceito(p, novos);
    else { delete p.contrato; delete p.codigo; } // mudou algum dado: o contrato é gerado de novo
    Object.assign(p, novos, { atualizadoEm: new Date().toISOString() });
    grava(p);
    res.json(resumoPublico(p));
  });

  // Recebe um documento (corpo bruto); ?doc=<id do documento>&nome=<nome do arquivo>
  publico.post('/:id/arquivos', limiteArquivo, express.raw({ type: () => true, limit: MAX_ARQUIVO }), (req, res) => {
    const p = le(req.params.id);
    if (!tokenOk(p, req.get('x-token'))) return res.status(404).json({ erro: 'Pedido não encontrado.' });
    if (!RECEBE_ARQUIVO.has(p.status)) return res.status(409).json({ erro: 'Este pedido já foi encerrado. Mande o documento pelo WhatsApp.' });
    const tipo = String(req.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const ext = TIPOS[tipo];
    if (!ext) return res.status(415).json({ erro: 'Envie PDF ou foto (JPG, PNG, HEIC).' });
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ erro: 'Arquivo vazio.' });
    if (p.arquivos.length >= MAX_ARQUIVOS) return res.status(400).json({ erro: 'Limite de arquivos atingido.' });
    const doc = txt(req.query.doc, 60).replace(/[^a-z0-9-]/gi, '') || 'outros';
    const id = crypto.randomUUID();
    fs.mkdirSync(pastaDe(p.id), { recursive: true });
    fs.writeFileSync(path.join(pastaDe(p.id), id + ext), req.body);
    p.arquivos.push({ id, doc, nome: txt(req.query.nome, 120) || `documento${ext}`, tipo, ext, tamanho: req.body.length, em: new Date().toISOString() });
    p.docsDepois = p.docsDepois.filter((d) => d !== doc);
    p.atualizadoEm = new Date().toISOString();
    if (p.cadastroEm) p.historico.push({ em: p.atualizadoEm, texto: `Documento enviado pelo cliente depois do cadastro: ${(documentosPedidos(p).find((d) => d.id === doc) || {}).nome || 'outro'}` });
    grava(p);
    res.json(resumoPublico(p));
  });

  publico.delete('/:id/arquivos/:arq', (req, res) => {
    const p = le(req.params.id);
    if (!tokenOk(p, req.get('x-token'))) return res.status(404).json({ erro: 'Pedido não encontrado.' });
    if (!ARQUIVOS_ABERTOS.has(p.status)) return res.status(409).json({ erro: 'Este pedido já foi enviado.' });
    const a = p.arquivos.find((x) => x.id === req.params.arq);
    if (a) { fs.rmSync(path.join(pastaDe(p.id), a.id + a.ext), { force: true }); p.arquivos = p.arquivos.filter((x) => x !== a); grava(p); }
    res.json(resumoPublico(p));
  });

  // Parte 1: fecha o contrato (plano + contato + aceite). O cadastro vem depois.
  publico.post('/:id/concluir', (req, res) => {
    const p = le(req.params.id);
    if (!tokenOk(p, req.get('x-token'))) return res.status(404).json({ erro: 'Pedido não encontrado.' });
    if (p.status !== 'rascunho') return res.json(resumoPublico(p));
    if (contrato.ativa()) return res.status(409).json({ erro: 'Agora o contrato é assinado aqui mesmo. Atualize a página para continuar.' });
    const b = req.body || {};
    Object.assign(p, limpaDados({ ...p, ...b }));
    if (p.contato.nome.split(/\s+/).length < 2 || p.contato.telefone.length < 10 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(p.contato.email)) return res.status(400).json({ erro: 'Informe nome completo, WhatsApp com DDD e e-mail.' });
    if (!b.aceiteTermos || !b.aceitePrivacidade) return res.status(400).json({ erro: 'Para enviar, aceite as condições do contrato e a política de privacidade.' });
    const { escritorio, servicos } = tabelaPrecos();
    const plano = servicos[p.plano] || {};
    const abertura = servicos.abertura_empresa || {};
    const comCarencia = p.situacao === 'abrir' && !!plano.aberturaGratis;
    p.aceite = {
      em: new Date().toISOString(), ip: req.ip, navegador: txt(req.get('user-agent'), 200),
      plano: plano.nome || p.plano, mensalidade: plano.valor || 0,
      carenciaMeses: comCarencia ? Number(escritorio.carenciaMeses) || 12 : 0,
      aberturaGratis: comCarencia, valorAbertura: comCarencia ? abertura.valor || 0 : 0,
    };
    p.status = 'cadastro';
    p.atualizadoEm = p.aceite.em;
    p.historico.push({ em: p.aceite.em, texto: 'Contrato fechado pelo cliente. Falta o cadastro da empresa.' });
    grava(p);
    console.log('[contratacao] contrato fechado', p.protocolo, p.plano, p.situacao);
    res.json(resumoPublico(p));
  });

  // ---- Assinatura eletrônica do contrato ----
  const limiteContrato = rateLimit({ windowMs: 60 * 60 * 1000, limit: 40, message: { erro: 'Muitas tentativas seguidas. Tente de novo mais tarde.' } });
  const limiteCodigo = rateLimit({ windowMs: 60 * 60 * 1000, limit: 15, message: { erro: 'Muitos códigos pedidos. Tente de novo mais tarde.' } });
  const limiteAssina = rateLimit({ windowMs: 10 * 60 * 1000, limit: 30, message: { erro: 'Muitas tentativas seguidas. Espere alguns minutos.' } });
  // No Express 4, um erro solto em rota assíncrona derruba o servidor
  const seguro = (f) => (req, res) => f(req, res).catch((err) => { console.error('[contratacao]', req.path, err.message); if (!res.headersSent) res.status(500).json({ erro: 'Não foi possível agora. Tente de novo.' }); });
  const doCliente = (req, res) => {
    const p = le(req.params.id);
    if (!tokenOk(p, req.get('x-token'))) { res.status(404).json({ erro: 'Pedido não encontrado.' }); return null; }
    if (p.status !== 'rascunho') { res.status(409).json({ erro: 'Este contrato já foi fechado.' }); return null; }
    if (!contrato.ativa()) { res.status(503).json({ erro: 'A assinatura pelo site está em pausa. Atualize a página para continuar.' }); return null; }
    return p;
  };

  // 1) Monta o contrato com os dados do cliente. Com CNPJ, a razão social e o endereço vêm da Receita.
  publico.post('/:id/contrato', limiteContrato, seguro(async (req, res) => {
    let p = doCliente(req, res); if (!p) return;
    const a = p.assinante || {};
    if (p.contato.nome.split(/\s+/).length < 2 || p.contato.telefone.length < 10 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(p.contato.email)) return res.status(400).json({ erro: 'Informe nome completo, WhatsApp com DDD e e-mail.' });
    if (!cpfValido(a.cpf || '')) return res.status(400).json({ erro: 'CPF inválido. Confira os números.' });
    let conferencia;
    if (p.situacao === 'abrir') {
      const e = a.endereco;
      if (e.cep.length !== 8 || !e.logradouro || !e.numero || !e.municipio || !e.uf) return res.status(400).json({ erro: 'Complete o seu endereço.' });
    } else {
      if (!cnpjUtil.valido(a.cnpj)) return res.status(400).json({ erro: 'CNPJ inválido. Confira os números.' });
      let emp = null;
      try { emp = buscaCnpj ? await buscaCnpj(a.cnpj) : null; } catch (err) { if (err.status === 404) return res.status(400).json({ erro: 'CNPJ não encontrado na Receita Federal.' }); }
      p = doCliente(req, res); if (!p) return; // relê: pode ter mudado durante a consulta
      if (p.assinante.cnpj !== a.cnpj) return res.status(409).json({ erro: 'Os dados mudaram. Tente de novo.' });
      if (emp && emp.razaoSocial) {
        p.assinante.razaoSocial = txt(emp.razaoSocial, 160);
        p.assinante.endereco = limpaEndereco({ ...emp.endereco, municipio: emp.municipio, uf: emp.uf });
        const nome = semAcento(p.contato.nome);
        conferencia = { receita: true, situacao: txt(emp.situacao, 40), mei: !!emp.mei, assinanteNoQuadro: (emp.socios || []).some((s) => semAcento(s.nome) === nome) || semAcento(emp.razaoSocial).includes(nome) };
      } else conferencia = { receita: false };
      if (!p.assinante.razaoSocial) return res.status(502).json({ erro: 'Não conseguimos consultar a Receita agora. Tente de novo em alguns minutos.' });
    }
    const { doc, hash, resumo } = contrato.monta(p, tabelaPrecos());
    p.conferencia = conferencia || null;
    p.contrato = { doc, hash, resumo, chave: crypto.randomBytes(24).toString('hex') };
    delete p.codigo;
    p.atualizadoEm = doc.geradoEm;
    grava(p);
    res.json({ contrato: doc, hash, canais: contrato.canaisCodigo() });
  }));

  // 2) Manda o código de uso único para o contato informado
  publico.post('/:id/codigo', limiteCodigo, seguro(async (req, res) => {
    const p = doCliente(req, res); if (!p) return;
    const b = req.body || {};
    if (!p.contrato || b.hash !== p.contrato.hash) return res.status(409).json({ erro: 'O contrato foi atualizado. Leia a versão nova antes de assinar.' });
    const marcadas = Array.isArray(b.declaracoes) ? b.declaracoes : [];
    if (p.contrato.doc.declaracoes.some((d) => !marcadas.includes(d.id))) return res.status(400).json({ erro: 'Marque todas as declarações para assinar.' });
    const canal = contrato.canaisCodigo().includes(b.canal) ? b.canal : contrato.canaisCodigo()[0];
    const agora = Date.now();
    p.envios = (p.envios || []).filter((t) => agora - t < 3600 * 1000);
    if (p.envios.length >= MAX_CODIGOS_HORA) return res.status(429).json({ erro: 'Você já pediu vários códigos. Espere uma hora ou chame a gente no WhatsApp.' });
    if (p.envios.length && agora - p.envios[p.envios.length - 1] < 30 * 1000) return res.status(429).json({ erro: 'Espere 30 segundos para pedir outro código.' });
    const codigo = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
    const destino = canal === 'email' ? p.contato.email : p.contato.telefone;
    p.envios.push(agora);
    p.codigo = { hash: hashCodigo(p, codigo), expira: agora + CODIGO_MS, tentativas: 0, canal, destino: mascaraContato(canal, destino), contrato: p.contrato.hash };
    grava(p);
    const envio = await (canal === 'email'
      ? canais.enviaEmail({ para: destino, assunto: `${codigo} é o seu código para assinar o contrato`, html: `<p>Olá, ${escHtml(p.contato.nome.split(' ')[0])}!</p><p>Use este código para assinar o contrato ${escHtml(p.protocolo)} com a Kontavy:</p><p style="font-size:32px;font-weight:800;letter-spacing:6px;color:#0d3b44">${codigo}</p><p>Ele vale por 10 minutos. Se você não pediu, ignore este e-mail. Não passe o código para ninguém.</p>` })
      : canais.enviaCodigoWhatsapp({ numero: destino, codigo })).catch((err) => ({ ok: false, erro: err.message }));
    if (!envio.ok) { console.error('[contratacao] código não enviado', p.protocolo, canal, envio.erro); return res.status(502).json({ erro: 'Não conseguimos enviar o código agora. Tente de novo em instantes.' }); }
    res.json({ ok: true, canal, destino: p.codigo.destino, minutos: CODIGO_MS / 60000 });
  }));

  // 3) Confere o código e assina
  publico.post('/:id/assinar', limiteAssina, (req, res) => {
    const p = doCliente(req, res); if (!p) return;
    const c = p.codigo, b = req.body || {};
    if (!p.contrato || !c || c.contrato !== p.contrato.hash || b.hash !== p.contrato.hash) return res.status(409).json({ erro: 'Peça um novo código para assinar.' });
    if (Date.now() > c.expira) return res.status(400).json({ erro: 'O código venceu. Peça outro.' });
    if (c.tentativas >= MAX_TENTATIVAS) return res.status(429).json({ erro: 'Muitas tentativas erradas. Peça um novo código.' });
    c.tentativas += 1;
    if (!crypto.timingSafeEqual(Buffer.from(hashCodigo(p, so(b.codigo, 6))), Buffer.from(c.hash))) { grava(p); return res.status(400).json({ erro: 'Código errado. Confira os 6 números.' }); }
    const em = new Date().toISOString();
    p.assinatura = { em, nome: p.contato.nome, cpf: p.assinante.cpf, ip: req.ip, navegador: txt(req.get('user-agent'), 200), canal: c.canal, destino: c.destino, versao: p.contrato.doc.versao, hash: p.contrato.hash };
    p.aceite = { em, ip: req.ip, navegador: p.assinatura.navegador, ...p.contrato.resumo };
    if (p.situacao !== 'abrir') Object.assign(p.empresa, { cnpj: p.assinante.cnpj, razaoSocial: p.assinante.razaoSocial });
    delete p.codigo; delete p.envios;
    p.status = 'cadastro';
    p.atualizadoEm = em;
    p.historico.push({ em, texto: `Contrato assinado pelo cliente com código por ${c.canal === 'email' ? 'e-mail' : 'WhatsApp'}. Falta o cadastro da empresa.` });
    if (p.conferencia && p.conferencia.receita && !p.conferencia.assinanteNoQuadro) p.historico.push({ em, texto: 'Conferir: quem assinou não aparece no quadro de sócios da Receita.' });
    if (p.conferencia && p.conferencia.receita && p.conferencia.situacao && p.conferencia.situacao.toUpperCase() !== 'ATIVA') p.historico.push({ em, texto: `Conferir: o CNPJ está ${p.conferencia.situacao} na Receita.` });
    if (p.conferencia && p.conferencia.receita && (p.plano === 'mensal_mei') !== p.conferencia.mei) p.historico.push({ em, texto: p.conferencia.mei ? 'Conferir: a empresa é MEI na Receita, mas o plano não é o de MEI.' : 'Conferir: o plano é de MEI, mas a empresa não aparece como MEI na Receita.' });
    if (p.conferencia && !p.conferencia.receita) p.historico.push({ em, texto: 'Conferir: a Receita não respondeu; a razão social foi informada pelo cliente.' });
    grava(p);
    console.log('[contratacao] contrato assinado', p.protocolo, p.plano, p.situacao);
    res.json(resumoPublico(p));
    entregaCopia(p.id).catch((err) => console.error('[contratacao] cópia do contrato', p.protocolo, err.message));
  });

  // Cópia em PDF para o cliente e para o escritório. Uma falha de envio fica no histórico, sem desfazer a assinatura.
  async function entregaCopia(id) {
    const p = le(id);
    const conteudo = await pdfAssinado(p);
    const anexos = [{ nome: `Contrato Kontavy ${p.protocolo}.pdf`, conteudo }];
    const nome = p.contato.nome.split(' ')[0];
    const feitos = [];
    if (canais.emailAtivo()) {
      const c = await canais.enviaEmail({ para: p.contato.email, assunto: `Seu contrato com a Kontavy está assinado (${p.protocolo})`, html: `<p>Olá, ${escHtml(nome)}!</p><p>Seu contrato está assinado. A cópia em PDF segue anexa: guarde este e-mail.</p><p>Falta só completar o cadastro da empresa, com os dados dos sócios e os documentos: <a href="${site}/contratar">continuar o cadastro</a>. Use o mesmo aparelho em que você assinou, ou responda pelo WhatsApp da Kontavy.</p>`, anexos }).catch((err) => ({ ok: false, erro: err.message }));
      const e = await canais.enviaEmail({ para: tabelaPrecos().escritorio.email, assunto: `Contrato assinado: ${p.contato.nome} (${p.protocolo})`, html: `<p><b>${escHtml(p.contato.nome)}</b> assinou o contrato do plano ${escHtml(p.aceite.plano)}.</p><p>Confira os dados no painel: <a href="${site}/escritorio#/contratacoes/${p.id}">abrir a contratação</a>.</p>`, anexos }).catch((err) => ({ ok: false, erro: err.message }));
      feitos.push(c.ok ? 'Cópia do contrato enviada ao cliente por e-mail' : 'A cópia do contrato NÃO foi enviada ao cliente por e-mail', ...(e.ok ? [] : ['A cópia do contrato NÃO foi enviada ao e-mail do escritório']));
      if (!c.ok || !e.ok) console.error('[contratacao] e-mail do contrato', p.protocolo, c.erro || e.erro);
    }
    if (canais.whatsappBase() && process.env.WHATSAPP_TPL_CONTRATO) {
      const w = await canais.enviaModelo({ numero: p.contato.telefone, modelo: process.env.WHATSAPP_TPL_CONTRATO, variaveis: [nome, p.protocolo], documento: { link: site + linkPdf(p), nome: anexos[0].nome } }).catch((err) => ({ ok: false, erro: err.message }));
      feitos.push(w.ok ? 'Cópia do contrato enviada ao cliente por WhatsApp' : 'A cópia do contrato NÃO foi enviada ao cliente por WhatsApp');
      if (!w.ok) console.error('[contratacao] WhatsApp do contrato', p.protocolo, w.erro);
    }
    const atual = le(id); // relê: o cliente pode ter seguido com o cadastro enquanto o envio acontecia
    feitos.forEach((texto) => atual.historico.push({ em: new Date().toISOString(), texto }));
    grava(atual);
  }

  const mandaPdf = (res, buf, nome) => { res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${nome}.pdf"`, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }); res.send(buf); };
  publico.get('/:id/contrato.pdf', async (req, res) => {
    const p = le(req.params.id);
    const k = String(req.query.k || '');
    if (!p || !p.assinatura || !/^[0-9a-f]{48}$/.test(k) || !crypto.timingSafeEqual(Buffer.from(k), Buffer.from(p.contrato.chave))) return res.status(404).send('Contrato não encontrado.');
    try { mandaPdf(res, await pdfAssinado(p), `Contrato-${p.protocolo}`); } catch (err) { console.error('[contratacao] pdf', err.message); res.status(500).send('Não foi possível abrir o contrato agora.'); }
  });

  // Parte 2: o cliente termina o cadastro (empresa, sócios e documentos) e manda para a equipe
  publico.post('/:id/cadastro', (req, res) => {
    const p = le(req.params.id);
    if (!tokenOk(p, req.get('x-token'))) return res.status(404).json({ erro: 'Pedido não encontrado.' });
    if (p.status === 'rascunho') return res.status(409).json({ erro: 'Feche o contrato antes de enviar o cadastro.' });
    if (p.status !== 'cadastro') return res.json(resumoPublico(p));
    const b = req.body || {};
    const novos = limpaDados({ ...p, ...b });
    Object.assign(p, travaAceito(p, novos));
    const e = p.empresa;
    if (e.atividade.length < 10 || !(p.situacao === 'abrir' ? e.nomes.length : e.cnpj.length === 14)) return res.status(400).json({ erro: 'Complete os dados da empresa.' });
    if (!p.socios.length || p.socios.some((s) => !s.nome || s.cpf.length !== 11)) return res.status(400).json({ erro: 'Complete os dados dos sócios.' });
    const falta = documentosPedidos(p).find((d) => d.obrigatorio && !p.arquivos.some((a) => a.doc === d.id) && !p.docsDepois.includes(d.id));
    if (falta) return res.status(400).json({ erro: `Falta: ${falta.nome}. Envie ou marque "envio depois".` });
    const agora = new Date().toISOString();
    p.status = 'novo';
    p.cadastroEm = agora;
    p.atualizadoEm = agora;
    p.historico.push({ em: agora, texto: 'Cadastro da empresa enviado pelo cliente' });
    grava(p);
    console.log('[contratacao] cadastro completo', p.protocolo);
    res.json(resumoPublico(p));
  });

  // ---- Painel do escritório ----
  const admin = express.Router();
  admin.use((req, res, next) => (adminOk(req) ? next() : res.status(401).json({ erro: 'Senha incorreta.' })));

  admin.get('/', (req, res) => {
    let ids = [];
    try { ids = fs.readdirSync(PASTA); } catch { /* sem pedidos ainda */ }
    const pedidos = ids.map(le).filter((p) => p && p.status !== 'rascunho')
      .sort((a, b) => b.criadoEm.localeCompare(a.criadoEm))
      .map(paraPainel);
    const { servicos } = tabelaPrecos();
    res.json({ pedidos, planos: Object.fromEntries([...PLANOS].map((id) => [id, servicos[id] ? servicos[id].nome : id])) });
  });

  admin.patch('/:id', (req, res) => {
    const p = le(req.params.id);
    if (!p) return res.status(404).json({ erro: 'Pedido não encontrado.' });
    const b = req.body || {};
    const agora = new Date().toISOString();
    const quem = (req.acesso && req.acesso.usuario && req.acesso.usuario.nome) || 'Escritório';
    if (b.status && STATUS.has(b.status) && b.status !== 'rascunho' && b.status !== p.status) {
      p.status = b.status;
      p.historico.push({ em: agora, texto: `Status: ${b.status.replace('_', ' ')}`, por: quem });
    }
    if (b.nota) p.historico.push({ em: agora, texto: txt(b.nota, 1000), por: quem });
    p.atualizadoEm = agora;
    grava(p);
    res.json(paraPainel(p));
  });

  // Dados do contrato automático (só o gestor muda) e os modelos em PDF para conferência
  const estadoContrato = (req) => { const c = contrato.leConfig(); return { ...c, pendencias: contrato.pendencias(c), ligado: contrato.ativa(c), canais: contrato.canaisCodigo(), gestor: !!(req.acesso && req.acesso.gestor) }; };
  admin.get('/contrato-config', (req, res) => res.json(estadoContrato(req)));
  admin.put('/contrato-config', (req, res) => {
    if (!req.acesso || !req.acesso.gestor) return res.status(403).json({ erro: 'Só o responsável pelo escritório pode mudar o contrato.' });
    const novo = req.body || {};
    const c = contrato.gravaConfig(novo);
    if (c.ativo && contrato.pendencias(c).length) contrato.gravaConfig({ ...c, ativo: false });
    res.json(estadoContrato(req));
  });
  admin.get('/contrato-modelo/:tipo', seguro(async (req, res) => {
    const doc = contrato.exemplo(req.params.tipo, tabelaPrecos());
    if (!doc) return res.status(404).json({ erro: 'Modelo não encontrado.' });
    mandaPdf(res, await contrato.pdf(doc, null, { modelo: true }), `Modelo-${req.params.tipo}`);
  }));
  admin.get('/:id/contrato', async (req, res) => {
    const p = le(req.params.id);
    if (!p || !p.assinatura) return res.status(404).json({ erro: 'Contrato não encontrado.' });
    try { mandaPdf(res, await pdfAssinado(p), `Contrato-${p.protocolo}`); } catch (err) { res.status(500).json({ erro: err.message }); }
  });

  admin.get('/:id/arquivos/:arq', (req, res) => {
    const p = le(req.params.id);
    const a = p && p.arquivos.find((x) => x.id === req.params.arq);
    if (!a) return res.status(404).json({ erro: 'Arquivo não encontrado.' });
    res.set('Content-Type', a.tipo);
    res.set('Content-Disposition', `inline; filename="${encodeURIComponent(a.nome)}"`);
    res.set('Cache-Control', 'no-store');
    res.sendFile(path.join(pastaDe(p.id), a.id + a.ext));
  });

  return { publico, admin, documentosPedidos, limpaDados };
};
