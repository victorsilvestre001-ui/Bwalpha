// Teste da tela por ramo (caminhoneiro, comércio, serviço) e das páginas de venda: node teste-ramo.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ramo-'));
process.env.DADOS_DIR = dir;
process.env.ARQ_PORTAL = path.join(dir, 'portal.json');
process.env.ARQ_CONTATOS = path.join(dir, 'contatos.jsonl');
process.env.PASTA_CONTRATACOES = path.join(dir, 'contratacoes');
process.env.ADMIN_SENHA = 'senha-de-teste';
process.env.CERT_CHAVE = 'chave-de-teste';
process.env.LIMITE_API = '5000';
delete process.env.FOCUS_NFE_TOKEN;
delete process.env.ASAAS_API_KEY;

const app = require('./server');
const db = require('./portal/db');
const ramo = require('./portal/ramo');
const paginas = require('./paginas-ramo');

// ---------- Regras puras ----------
assert.strictEqual(ramo.ramoPorCnae('4930-2/02'), 'transporte');
assert.strictEqual(ramo.ramoPorCnae('4930201'), 'transporte');
assert.strictEqual(ramo.ramoPorCnae('4711-3/02'), 'comercio');
assert.strictEqual(ramo.ramoPorCnae('4637107'), 'comercio');
assert.strictEqual(ramo.ramoPorCnae('1091-1/02'), 'comercio', 'indústria usa a tela de vendas');
assert.strictEqual(ramo.ramoPorCnae('6201-5/01'), 'servico');
assert.strictEqual(ramo.ramoPorCnae('3314-7/10'), 'servico', 'divisão 33 (manutenção) é serviço');
assert.strictEqual(ramo.ramoPorCnae(''), null);
assert.deepStrictEqual(ramo.ramoDe({ empresa: {} }), { ramo: 'servico', origem: 'padrao' });
assert.deepStrictEqual(ramo.ramoDe({ ramo: 'comercio', empresa: { cnae: '6201501' } }), { ramo: 'comercio', origem: 'escritorio' });
assert.deepStrictEqual(ramo.ramoDe({ ramo: 'xxx', empresa: { cnae: '4930202' } }), { ramo: 'transporte', origem: 'cnae' });

let f = ramo.faixaSimples('I', 168400);
assert.strictEqual(f.faixa, 1);
assert.strictEqual(f.falta, 11600);
assert.strictEqual(f.proximaNominal, 0.073);
f = ramo.faixaSimples('I', 180000);
assert.strictEqual(f.faixa, 1, 'o limite da faixa ainda é dela');
f = ramo.faixaSimples('III', 200000);
assert.strictEqual(f.faixa, 2);
assert.strictEqual(f.falta, 160000);
f = ramo.faixaSimples('I', 4000000);
assert.strictEqual(f.faixa, 6);
assert.strictEqual(f.proximaNominal, null);
f = ramo.faixaSimples('I', 9000000);
assert.strictEqual(f.faixa, 6, 'acima do teto fica na última faixa');
assert.strictEqual(f.falta, 0);

// ---------- Páginas de venda ----------
const tabela = JSON.parse(fs.readFileSync(path.join(__dirname, 'precos.json'), 'utf8'));
for (const [slug, p] of Object.entries(paginas.PAGINAS)) {
  const html = paginas.render(slug, tabela, 'https://exemplo.test');
  assert(html.includes(`ramo=${p.ramo}`), `${slug}: link de contratação leva o ramo`);
  assert(html.includes(`<link rel="canonical" href="https://exemplo.test/${slug}">`), `${slug}: canonical`);
  for (const [id] of p.planos) {
    assert(tabela.servicos[id], `${slug}: plano ${id} existe em precos.json`);
    const valor = tabela.servicos[id].valor.toLocaleString('pt-BR', { minimumFractionDigits: tabela.servicos[id].valor % 1 ? 2 : 0 });
    assert(html.includes(`R$ ${valor}<small>/mês</small>`), `${slug}: preço de ${id} vem do precos.json`);
  }
  assert(!/undefined|NaN/.test(html), `${slug}: sem undefined/NaN`);
  JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
}
assert.strictEqual(paginas.render('nao-existe', tabela), null);

(async () => {
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  let cookie = '';
  const req = async (metodo, url, body, extra = {}) => {
    const r = await fetch(base + url, { method: metodo, headers: { 'Content-Type': 'application/json', cookie, ...extra }, body: body ? JSON.stringify(body) : undefined });
    const c = r.headers.get('set-cookie');
    if (c) cookie = c.split(';')[0];
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };
  const admin = { 'x-admin-senha': 'senha-de-teste' };
  try {
    // Páginas públicas
    for (const slug of Object.keys(paginas.PAGINAS)) {
      const r = await fetch(`${base}/${slug}`);
      assert.strictEqual(r.status, 200, slug);
      assert.match(r.headers.get('content-type'), /html/);
    }
    assert.strictEqual((await fetch(`${base}/ramo.css`)).status, 200);

    // Cliente sem plano não vê a tela; com plano vê
    let r = await req('POST', '/api/portal/cadastro', { nome: 'Roberto', email: 'roberto@ex.com', senha: '12345678', cnpj: '12.345.678/0001-95' });
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.strictEqual((await req('GET', '/api/portal/inicio')).status, 402);
    const u = db.acha('usuarios', (x) => x.email === 'roberto@ex.com');
    assert.strictEqual((await req('POST', `/api/admin/portal/assinantes/${u.id}/liberar`, { dias: 30 }, admin)).json.usuario.assinante, true);

    // MEI Caminhoneiro: limite de R$ 251.600 e soma das notas do ano
    const hoje = new Date(Date.now() - 3 * 3600 * 1000).toISOString();
    db.atualiza('usuarios', u.id, { empresa: { ...(u.empresa || {}), razaoSocial: 'R ALVES TRANSPORTES', cnae: '4930202', mei: true, simples: true } });
    db.insere('notas', { usuarioId: u.id, status: 'emitida', valor: 4800, emitidaEm: hoje, enviadaEm: hoje, tomador: { nome: 'Cliente', cnpj: '11222333000181' }, descricao: 'Frete' });
    db.insere('notas', { usuarioId: u.id, status: 'cancelada', valor: 9999, emitidaEm: hoje, enviadaEm: hoje, tomador: { nome: 'Cliente', cnpj: '11222333000181' }, descricao: 'Frete' });
    r = await req('GET', '/api/portal/inicio');
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.strictEqual(r.json.ramo, 'transporte');
    assert.strictEqual(r.json.origem, 'cnae');
    assert.strictEqual(r.json.regime, 'mei');
    assert.strictEqual(r.json.limiteMei.limite, 251600);
    assert.strictEqual(r.json.limiteMei.caminhoneiro, true);
    assert.strictEqual(r.json.limiteMei.usado, 4800, 'nota cancelada não conta');
    assert.strictEqual(r.json.limiteMei.resta, 246800);
    assert.strictEqual(r.json.mes.total, 4800);
    assert.strictEqual(r.json.faixa, undefined, 'MEI não tem faixa do Simples');
    assert.strictEqual(r.json.guia, undefined, 'MEI não usa a apuração do Simples');
    assert.strictEqual(r.json.compras.certificado, false);
    assert.strictEqual(r.json.fretes.quantidade, 0);

    // Escritório troca o ramo; valor inválido é recusado; vazio volta para o CNAE
    assert.strictEqual((await req('POST', `/api/admin/portal/escritorio/empresas/${u.id}/ramo`, { ramo: 'comercio' })).status, 401);
    assert.strictEqual((await req('POST', `/api/admin/portal/escritorio/empresas/${u.id}/ramo`, { ramo: 'padaria' }, admin)).status, 400);
    r = await req('POST', `/api/admin/portal/escritorio/empresas/${u.id}/ramo`, { ramo: 'comercio' }, admin);
    assert.deepStrictEqual(r.json, { ramo: 'comercio', origem: 'escritorio' });
    r = await req('GET', '/api/portal/inicio');
    assert.strictEqual(r.json.ramo, 'comercio');
    assert.strictEqual(r.json.limiteMei.limite, 81000, 'fora do transporte vale o limite do MEI comum');
    r = await req('GET', `/api/admin/portal/escritorio/empresas/${u.id}`, null, admin);
    assert.deepStrictEqual(r.json.empresa.ramo, { ramo: 'comercio', origem: 'escritorio' });
    r = await req('POST', `/api/admin/portal/escritorio/empresas/${u.id}/ramo`, { ramo: '' }, admin);
    assert.deepStrictEqual(r.json, { ramo: 'transporte', origem: 'cnae' });

    // Serviço no Simples: faixa do Anexo III com o faturamento das notas
    db.atualiza('usuarios', u.id, { ramo: null, empresa: { ...db.acha('usuarios', (x) => x.id === u.id).empresa, cnae: '6201501', mei: false, simples: true, abertura: '2020-01-01' } });
    r = await req('GET', '/api/portal/inicio');
    assert.strictEqual(r.json.ramo, 'servico');
    assert.strictEqual(r.json.regime, 'simples');
    assert.strictEqual(r.json.limiteMei, undefined);
    assert(r.json.faixa, 'com notas, mostra a faixa');
    assert.strictEqual(r.json.faixa.anexo, 'III');
    assert.strictEqual(r.json.mes.servicos, 4800);

    // Contratação guarda o ramo que veio da página de venda (e ignora valor estranho)
    r = await req('POST', '/api/contratacao', { plano: 'mensal_mei', situacao: 'mei', ramo: 'transporte', contato: { nome: 'Roberto Alves', telefone: '15991234567', email: 'r@ex.com' } });
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    const pedido = JSON.parse(fs.readFileSync(path.join(dir, 'contratacoes', r.json.id, 'pedido.json'), 'utf8'));
    assert.strictEqual(pedido.ramo, 'transporte');
    r = await req('POST', '/api/contratacao', { plano: 'mensal_mei', ramo: '<script>', contato: { nome: 'X Y', telefone: '15991234567', email: 'x@ex.com' } });
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'contratacoes', r.json.id, 'pedido.json'), 'utf8')).ramo, '');

    console.log('ok ramos (tela do app, escritório, contratação e páginas de venda)');
  } finally {
    srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
