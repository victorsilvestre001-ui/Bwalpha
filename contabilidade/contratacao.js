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

const PASTA = process.env.PASTA_CONTRATACOES || path.join(DADOS_DIR, 'contratacoes');
const MAX_ARQUIVO = 10 * 1024 * 1024;
const MAX_ARQUIVOS = 40;
const TIPOS = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/heic': '.heic', 'image/heif': '.heif' };
const PLANOS = new Set(['mensal_mei', 'mensal_simples', 'mensal_presumido']);
const SITUACOES = new Set(['abrir', 'trocar', 'mei']);
const EDITAVEL = new Set(['rascunho', 'cadastro']);
const ARQUIVOS_ABERTOS = new Set(['rascunho', 'cadastro', 'aguardando_cliente']);
const STATUS = new Set(['rascunho', 'cadastro', 'novo', 'em_analise', 'aguardando_cliente', 'concluido', 'cancelado']);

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
  if (!p || typeof token !== 'string' || token.length !== 64) return false;
  return crypto.timingSafeEqual(Buffer.from(p.token), Buffer.from(token));
}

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
    empresa: {
      cnpj: so(e.cnpj, 14),
      razaoSocial: txt(e.razaoSocial, 160),
      nomes: (Array.isArray(e.nomes) ? e.nomes : []).map((n) => txt(n, 120)).filter(Boolean).slice(0, 3),
      fantasia: txt(e.fantasia, 120),
      atividade: txt(e.atividade, 1500),
      tipoAtividade: ['servico', 'comercio', 'industria', 'misto'].includes(e.tipoAtividade) ? e.tipoAtividade : '',
      local: ['residencia', 'comercial', 'virtual', 'sem_ponto'].includes(e.local) ? e.local : '',
      endereco: { cep: so(end.cep, 8), logradouro: txt(end.logradouro, 120), numero: txt(end.numero, 12), complemento: txt(end.complemento, 60), bairro: txt(end.bairro, 80), municipio: txt(end.municipio, 80), uf: txt(end.uf, 2).toUpperCase() },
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
  return { id: p.id, protocolo: p.protocolo, status: p.status, documentos: documentosPedidos(p), arquivos: p.arquivos.map(({ id, doc, nome, tamanho }) => ({ id, doc, nome, tamanho })) };
}

module.exports = function contratacao({ tabelaPrecos, adminOk }) {
  const publico = express.Router();
  const limiteCriar = rateLimit({ windowMs: 60 * 60 * 1000, limit: 20, message: { erro: 'Muitos pedidos seguidos. Tente de novo mais tarde.' } });
  const limiteArquivo = rateLimit({ windowMs: 10 * 60 * 1000, limit: 120, message: { erro: 'Muitos envios seguidos. Espere alguns minutos.' } });

  publico.get('/cep/:cep', async (req, res) => {
    const r = await buscaCep(req.params.cep).catch(() => null);
    if (!r) return res.status(404).json({ erro: 'CEP não encontrado.' });
    res.json(r);
  });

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
    if (p.status !== 'rascunho') Object.assign(novos, { plano: p.plano, situacao: p.situacao, ramo: p.ramo, contato: p.contato });
    Object.assign(p, novos, { atualizadoEm: new Date().toISOString() });
    grava(p);
    res.json(resumoPublico(p));
  });

  // Recebe um documento (corpo bruto); ?doc=<id do documento>&nome=<nome do arquivo>
  publico.post('/:id/arquivos', limiteArquivo, express.raw({ type: () => true, limit: MAX_ARQUIVO }), (req, res) => {
    const p = le(req.params.id);
    if (!tokenOk(p, req.get('x-token'))) return res.status(404).json({ erro: 'Pedido não encontrado.' });
    if (!ARQUIVOS_ABERTOS.has(p.status)) return res.status(409).json({ erro: 'Este pedido já foi enviado.' });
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
    p.atualizadoEm = new Date().toISOString();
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

  // Parte 2: o cliente termina o cadastro (empresa, sócios e documentos) e manda para a equipe
  publico.post('/:id/cadastro', (req, res) => {
    const p = le(req.params.id);
    if (!tokenOk(p, req.get('x-token'))) return res.status(404).json({ erro: 'Pedido não encontrado.' });
    if (p.status === 'rascunho') return res.status(409).json({ erro: 'Feche o contrato antes de enviar o cadastro.' });
    if (p.status !== 'cadastro') return res.json(resumoPublico(p));
    const b = req.body || {};
    const novos = limpaDados({ ...p, ...b });
    Object.assign(p, novos, { plano: p.plano, situacao: p.situacao, ramo: p.ramo, contato: p.contato });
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
      .map(({ token, ...p }) => ({ ...p, documentos: documentosPedidos(p) }));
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
    const { token, ...semToken } = p;
    res.json({ ...semToken, documentos: documentosPedidos(p) });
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
