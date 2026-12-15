const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { fork } = require('child_process');
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const cnpj = require('./cnpj');
const { buscaEmpresa } = require('./consulta');
const { diagnostico, orcamento } = require('./diagnostico');
const assistente = require('./assistente');
const { planoReforma } = require('./reforma');
const { radar, OPORTUNIDADES } = require('./radar');
const pgfn = require('./pgfn/busca');
const { trimestreMaisRecente } = require('./pgfn/atualiza');
const rotasPortal = require('./portal/rotas');
const { router: webhookAsaas } = require('./portal/pagamentos');

const PORT = process.env.PORT || 3100;
const ARQ_PRECOS = path.join(__dirname, 'precos.json');
const ARQ_CONTATOS = process.env.ARQ_CONTATOS || path.join(__dirname, 'contatos.jsonl');

// Lido a cada consulta para que mudanças de preço valham sem reiniciar o servidor.
function tabelaPrecos() {
  return JSON.parse(fs.readFileSync(ARQ_PRECOS, 'utf8'));
}

// As APIs públicas limitam requisições; guarda cada CNPJ por 1 hora.
const cache = new Map();
const CACHE_MS = 60 * 60 * 1000;

class ErroConsulta extends Error {
  constructor(status, mensagem) { super(mensagem); this.status = status; }
}

async function analisa(doc) {
  const c = cnpj.limpa(doc);
  if (!cnpj.valido(c)) throw new ErroConsulta(400, 'CNPJ inválido. Confira os números digitados.');
  let emp = cache.get(c);
  if (!emp || Date.now() - emp.em > CACHE_MS) {
    const dados = await buscaEmpresa(c);
    if (!dados) throw new ErroConsulta(404, 'CNPJ não encontrado na Receita Federal.');
    emp = { dados, em: Date.now() };
    cache.set(c, emp);
  }
  const tabela = tabelaPrecos();
  const dados = { ...emp.dados, pgfn: pgfn.dividaAtiva(c) };
  const { regime, itens } = diagnostico(dados);
  return {
    empresa: { ...dados, cnpjFormatado: cnpj.formata(c), regime },
    orcamento: orcamento(itens, tabela),
    reforma: planoReforma(dados),
    radar: radar(dados),
    escritorio: tabela.escritorio,
    servicos: tabela.servicos,
  };
}

const authPortal = require('./portal/auth');

// Acesso ao painel do escritório: senha do admin, login do dono ou de um funcionário.
// Marca em req.acesso quem entrou; só o gestor (senha ou dono) mexe na equipe.
function adminOk(req) {
  if (senhaOk(req.get('x-admin-senha'))) { req.acesso = { gestor: true, usuario: null }; return true; }
  authPortal.leCookies(req, null, () => {});
  const u = authPortal.usuarioDaSessao(req);
  if (!authPortal.ehEquipe(u)) return false;
  req.acesso = { gestor: authPortal.ehDono(u), usuario: u };
  return true;
}

function senhaOk(recebida) {
  const certa = process.env.ADMIN_SENHA;
  if (!certa || typeof recebida !== 'string') return false;
  const a = crypto.createHash('sha256').update(recebida).digest();
  const b = crypto.createHash('sha256').update(certa).digest();
  return crypto.timingSafeEqual(a, b);
}

const app = express();
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
// JSON pequeno em tudo; o anexo do PDF do DAS pelo escritório precisa de mais espaço
const jsonPequeno = express.json({ limit: '50kb' });
const jsonGuia = express.json({ limit: '4mb' });
// Versão desta publicação: o painel compara e recarrega quando sai versão nova
const VERSAO = process.env.RAILWAY_DEPLOYMENT_ID || String(Date.now());
app.use('/api/', (req, res, next) => {
  res.set('x-versao', VERSAO);
  // Tela aberta com versão antiga tentando agir (POST/PUT/DELETE): recusa para ela recarregar antes
  const doCliente = req.get('x-versao-painel');
  if (doCliente && doCliente !== VERSAO && req.method !== 'GET') return res.status(409).json({ erro: 'Saiu uma versão nova do painel. Atualizando a página…', versaoNova: true });
  next();
});
app.use((req, res, next) => (/^\/api\/admin\/portal\/(apuracoes\/[^/]+\/[^/]+\/das|escritorio\/certidoes\/pedidos\/[^/]+)$/.test(req.path) ? jsonGuia : jsonPequeno)(req, res, next));
app.use('/api/', rateLimit({ windowMs: 60 * 1000, limit: Number(process.env.LIMITE_API) || 120 }));
// Simulador de impostos e Recuperar impostos são exclusivos da Área do Cliente (plano ativo)
const PAGINAS_ASSINANTE = new Set(['/planejamento', '/planejamento.html', '/economia', '/economia.html']);
app.use((req, res, next) => {
  if (!PAGINAS_ASSINANTE.has(req.path)) return next();
  authPortal.leCookies(req, res, () => {});
  if (authPortal.planoAtivo(authPortal.usuarioDaSessao(req))) return next();
  res.redirect(302, '/area');
});
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

// Ligação do app Android (Trusted Web Activity) com o site: sem isto o app abre com a barra de endereço.
// ANDROID_PACKAGE = nome do pacote na Play Store; ANDROID_SHA256 = impressões digitais da chave de
// assinatura (a da Play Console e, se houver, a de upload), separadas por vírgula.
app.get('/.well-known/assetlinks.json', (req, res) => {
  const digitais = String(process.env.ANDROID_SHA256 || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  res.json(digitais.length ? [{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: { namespace: 'android_app', package_name: process.env.ANDROID_PACKAGE || 'br.com.kontaby.app', sha256_cert_fingerprints: digitais },
  }] : []);
});

app.get('/api/oportunidades', (req, res) => res.json({ oportunidades: OPORTUNIDADES }));

app.get('/api/config', (req, res) => {
  const { escritorio, servicos } = tabelaPrecos();
  res.json({ escritorio, servicos, ia: assistente.ativo() });
});

app.get('/api/empresa/:cnpj', async (req, res) => {
  try {
    res.json(await analisa(req.params.cnpj));
  } catch (err) {
    if (err instanceof ErroConsulta) return res.status(err.status).json({ erro: err.message });
    console.error('[consulta]', req.params.cnpj, err.message);
    res.status(502).json({ erro: 'Não conseguimos consultar a Receita agora. Tente de novo em alguns minutos.' });
  }
});

// Contador virtual: responde em streaming (Server-Sent Events).
const limiteIa = rateLimit({ windowMs: 60 * 1000, limit: 8, message: { erro: 'Muitas perguntas seguidas. Espere um minuto.' } });
app.post('/api/assistente', limiteIa, async (req, res) => {
  if (!assistente.ativo()) return res.status(503).json({ erro: 'Assistente indisponível.' });
  const mensagens = assistente.limpaMensagens(req.body && req.body.mensagens);
  if (!mensagens) return res.status(400).json({ erro: 'Mensagem inválida.' });

  let dados;
  try {
    dados = await analisa(req.body.cnpj);
  } catch (err) {
    return res.status(err.status || 502).json({ erro: err.message });
  }

  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  const envia = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
  try {
    await assistente.responde({ ...dados, mensagens }, (texto) => envia({ texto }));
  } catch (err) {
    console.error('[assistente]', err instanceof assistente.Anthropic.APIError ? `${err.status} ${err.message}` : err.message);
    const ocupado = err instanceof assistente.Anthropic.RateLimitError || (err instanceof assistente.Anthropic.APIError && err.status >= 500);
    envia({ erro: ocupado ? 'O assistente está muito ocupado agora. Tente de novo em instantes.' : 'Não consegui responder agora.' });
  }
  envia({ fim: true });
  res.end();
});

// Guarda quem pediu contato, para o escritório retornar mesmo se a pessoa não chamar no WhatsApp.
app.post('/api/contato', (req, res) => {
  const { nome, telefone, cnpj: doc, servicos, total, email, assunto, mensagem } = req.body || {};
  if (!nome || !telefone) return res.status(400).json({ erro: 'Informe nome e telefone.' });
  const registro = {
    id: crypto.randomUUID(),
    em: new Date().toISOString(),
    nome: String(nome).slice(0, 120),
    telefone: String(telefone).replace(/\D/g, '').slice(0, 15),
    cnpj: cnpj.limpa(doc).slice(0, 14),
    servicos: Array.isArray(servicos) ? servicos.map(String).slice(0, 30) : [],
    total: Number(total) || 0,
    email: String(email || '').slice(0, 120),
    assunto: String(assunto || '').slice(0, 80),
    mensagem: String(mensagem || '').slice(0, 2000),
  };
  fs.appendFile(ARQ_CONTATOS, JSON.stringify(registro) + '\n', (err) => {
    if (err) {
      console.error('[contato]', err.message);
      return res.status(500).json({ erro: 'Não foi possível registrar agora.' });
    }
    res.json({ ok: true });
  });
});

// Painel do escritório: lista os contatos (senha em ADMIN_SENHA).
app.get('/api/admin/contatos', (req, res) => {
  if (!adminOk(req)) return res.status(401).json({ erro: 'Senha incorreta.' });
  if (!req.acesso.gestor) return res.status(403).json({ erro: 'Só o responsável pelo escritório pode ver os contatos.' });
  fs.readFile(ARQ_CONTATOS, 'utf8', (err, txt) => {
    if (err && err.code !== 'ENOENT') return res.status(500).json({ erro: err.message });
    const contatos = (txt || '').split('\n').filter(Boolean).map((l) => {
      try { return JSON.parse(l); } catch { return null; }
    }).filter(Boolean).reverse();
    const { servicos } = tabelaPrecos();
    res.json({ contatos, nomes: Object.fromEntries(Object.entries(servicos).map(([id, s]) => [id, s.nome])) });
  });
});

// Com PGFN_AUTO=1, confere uma vez por dia se a PGFN publicou trimestre novo e
// regera o índice da dívida ativa num processo separado (o site segue no ar).
let atualizandoPgfn = false;
async function verificaPgfn() {
  if (atualizandoPgfn) return;
  try {
    const recente = await trimestreMaisRecente();
    const atual = pgfn.info();
    if (atual && atual.trimestre === recente) return;
    atualizandoPgfn = true;
    console.log(`[pgfn] atualizando índice: ${atual ? atual.trimestre : 'nenhum'} -> ${recente}`);
    fork(path.join(__dirname, 'pgfn', 'atualiza.js'), ['--trimestre', recente])
      .on('exit', (codigo) => {
        atualizandoPgfn = false;
        console.log(`[pgfn] atualização terminou (código ${codigo})`);
      });
  } catch (err) {
    console.error('[pgfn] verificação falhou:', err.message);
  }
}

if (require.main === module) {
  if (process.env.PGFN_AUTO === '1') {
    setTimeout(verificaPgfn, 15 * 1000);
    setInterval(verificaPgfn, 24 * 60 * 60 * 1000);
  }
  app.listen(PORT, () => console.log(`Consulta de empresas rodando em http://localhost:${PORT}${assistente.ativo() ? ' (com IA)' : ' (sem IA: defina ANTHROPIC_API_KEY)'}`));
}

// Área do Cliente (login + plano pago): notas fiscais, orçamentos e painel da empresa
const SITE = process.env.SITE_URL || 'https://site-production-3edd.up.railway.app';
const portal = rotasPortal({ analisa, buscaEmpresa, tabelaPrecos, assistente, site: SITE });
if (require.main === module) {
  require('./portal/resumo').agenda({ site: SITE });
  require('./portal/captura').agenda();
  // Rotinas do escritório uma vez por dia, depois das 8h (horário de Brasília)
  let ultimoDia = '';
  const rodaRotinas = () => {
    const agora = new Date(Date.now() - 3 * 3600 * 1000);
    const dia = agora.toISOString().slice(0, 10);
    if (dia === ultimoDia || agora.getUTCHours() < 8) return;
    ultimoDia = dia;
    portal.rotinas().then((r) => console.log('[rotinas]', dia, JSON.stringify(r))).catch((e) => console.error('[rotinas]', e.message));
  };
  setTimeout(rodaRotinas, 2 * 60 * 1000);
  setInterval(rodaRotinas, 30 * 60 * 1000).unref();
}
app.use('/api/portal', portal.portal);
app.use('/api/orcamento-publico', portal.publico);
app.use('/api/asaas/webhook', webhookAsaas);
// Contratação do plano mensal pelo site (dados da empresa, sócios e documentos)
const contratacao = require('./contratacao')({ tabelaPrecos, adminOk, site: SITE, buscaCnpj: async (c) => (await analisa(c)).empresa });
app.use('/api/contratacao', contratacao.publico);
app.use('/api/admin/contratacoes', contratacao.admin);
app.get('/contratar', (req, res) => res.sendFile(path.join(__dirname, 'public', 'contratar.html')));
// Páginas de venda por ramo (caminhoneiro, comércio, prestador de serviço)
const paginasRamo = require('./paginas-ramo');
app.get(Object.keys(paginasRamo.PAGINAS).map((s) => `/${s}`), (req, res) => {
  res.type('html').send(paginasRamo.render(req.path.slice(1), tabelaPrecos(), SITE));
});
app.use('/api/admin/portal', (req, res, next) => {
  if (!adminOk(req)) return res.status(401).json({ erro: 'Senha incorreta.' });
  next();
}, portal.admin);
app.get('/o/:token', (req, res) => res.sendFile(path.join(__dirname, 'public', 'orcamento.html')));
app.get('/nf/:token', portal.enviaPdfNota);
app.get('/das/:token', portal.enviaPdfDas);

app.rotinas = portal.rotinas; // testes chamam a rotina diária com uma data fixa
module.exports = app;
