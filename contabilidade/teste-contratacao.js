// Teste da contratação em duas partes (fechar o plano, depois o cadastro): node teste-contratacao.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contrat-'));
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

(async () => {
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const req = async (metodo, url, body, extra = {}) => {
    const r = await fetch(base + url, { method: metodo, headers: { 'Content-Type': 'application/json', ...extra }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };
  const admin = { 'x-admin-senha': 'senha-de-teste' };
  const pedidoNoDisco = (id) => JSON.parse(fs.readFileSync(path.join(dir, 'contratacoes', id, 'pedido.json'), 'utf8'));
  try {
    const contato = { nome: 'Ana Souza', telefone: '15991234567', email: 'ana@ex.com' };
    // Parte 1: cria o pedido só com plano e contato e fecha o contrato
    let r = await req('POST', '/api/contratacao', { plano: 'mensal_simples', situacao: 'abrir', contato });
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    const { id, token } = r.json;
    const tk = { 'x-token': token };
    assert.strictEqual((await req('POST', `/api/contratacao/${id}/cadastro`, {}, tk)).status, 409, 'cadastro só depois de fechar');
    assert.strictEqual((await req('POST', `/api/contratacao/${id}/concluir`, { aceiteTermos: true }, tk)).status, 400, 'precisa dos dois aceites');
    r = await req('POST', `/api/contratacao/${id}/concluir`, { plano: 'mensal_simples', situacao: 'abrir', contato, aceiteTermos: true, aceitePrivacidade: true }, tk);
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.strictEqual(r.json.status, 'cadastro');
    let p = pedidoNoDisco(id);
    assert.strictEqual(p.aceite.aberturaGratis, true, 'Simples abrindo empresa ganha a abertura');

    // Fechado aparece no painel como "falta cadastro"
    r = await req('GET', '/api/admin/contratacoes', null, admin);
    assert.strictEqual(r.json.pedidos.find((x) => x.id === id).status, 'cadastro');

    // Parte 2: dados da empresa; plano e contato não mudam mais
    const empresa = { nomes: ['Souza Design'], atividade: 'Design gráfico para pequenas empresas', tipoAtividade: 'servico', local: 'residencia', endereco: { cep: '18000000', numero: '10', municipio: 'Sorocaba', uf: 'SP' } };
    const socios = [{ nome: 'Ana Souza', cpf: '52998224725', estadoCivil: 'Solteiro(a)' }];
    r = await req('PUT', `/api/contratacao/${id}`, { plano: 'mensal_presumido', contato: { nome: 'Outro Nome', telefone: '1100000000' }, empresa, socios }, tk);
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    p = pedidoNoDisco(id);
    assert.strictEqual(p.plano, 'mensal_simples', 'plano aceito não muda');
    assert.strictEqual(p.contato.nome, 'Ana Souza', 'contato aceito não muda');
    assert.strictEqual(p.empresa.nomes[0], 'Souza Design');

    // Sem documentos obrigatórios não envia
    r = await req('POST', `/api/contratacao/${id}/cadastro`, { empresa, socios }, tk);
    assert.strictEqual(r.status, 400);
    assert.match(r.json.erro, /RG ou CNH/);

    // Um documento enviado + o resto "envio depois"
    const up = await fetch(`${base}/api/contratacao/${id}/arquivos?doc=socio0-identidade&nome=rg.pdf`, { method: 'POST', headers: { 'Content-Type': 'application/pdf', 'x-token': token }, body: Buffer.from('%PDF-1.4 teste') });
    assert.strictEqual(up.status, 200);
    r = await req('POST', `/api/contratacao/${id}/cadastro`, { empresa, socios, docsDepois: ['socio0-residencia', 'imovel-iptu'] }, tk);
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.strictEqual(r.json.status, 'novo');
    p = pedidoNoDisco(id);
    assert(p.cadastroEm);
    assert.strictEqual(p.historico.length, 2);

    // Depois de enviado ainda dá para mandar o documento que faltou, mas não apagar
    const sobe = (doc) => fetch(`${base}/api/contratacao/${id}/arquivos?doc=${doc}&nome=luz.pdf`, { method: 'POST', headers: { 'Content-Type': 'application/pdf', 'x-token': token }, body: Buffer.from('%PDF-1.4 teste') });
    const tarde = await sobe('socio0-residencia');
    assert.strictEqual(tarde.status, 200);
    const arqTarde = (await tarde.json()).arquivos.find((a) => a.doc === 'socio0-residencia');
    p = pedidoNoDisco(id);
    assert.deepStrictEqual(p.docsDepois, ['imovel-iptu'], 'sai da lista de pendentes');
    assert.match(p.historico.at(-1).texto, /Documento enviado pelo cliente depois do cadastro/);
    assert.strictEqual((await req('DELETE', `/api/contratacao/${id}/arquivos/${arqTarde.id}`, null, tk)).status, 409);
    await req('PATCH', `/api/admin/contratacoes/${id}`, { status: 'concluido' }, admin);
    assert.strictEqual((await sobe('outros')).status, 409, 'encerrado não recebe mais');

    // Depois de enviado, não edita mais
    assert.strictEqual((await req('PUT', `/api/contratacao/${id}`, { empresa }, tk)).status, 409);

    // Contato incompleto não fecha
    r = await req('POST', '/api/contratacao', { plano: 'mensal_mei', situacao: 'mei', contato: { nome: 'Joao', telefone: '15991234567' } });
    r = await req('POST', `/api/contratacao/${r.json.id}/concluir`, { aceiteTermos: true, aceitePrivacidade: true }, { 'x-token': r.json.token });
    assert.strictEqual(r.status, 400);

    console.log('ok contratação (fecha o plano, depois o cadastro)');
  } finally {
    srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
