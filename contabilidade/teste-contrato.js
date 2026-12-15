// Teste do contrato automático e da assinatura com código: node teste-contrato.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contrato-'));
Object.assign(process.env, { DADOS_DIR: dir, ARQ_PORTAL: path.join(dir, 'portal.json'), ARQ_CONTATOS: path.join(dir, 'contatos.jsonl'), PASTA_CONTRATACOES: path.join(dir, 'contratacoes'), ARQ_CONTRATO_CONFIG: path.join(dir, 'contrato-config.json'), ADMIN_SENHA: 'senha-de-teste', CERT_CHAVE: 'chave-de-teste', LIMITE_API: '5000' });
['FOCUS_NFE_TOKEN', 'ASAAS_API_KEY', 'RESEND_API_KEY', 'WHATSAPP_TOKEN', 'WHATSAPP_PHONE_ID', 'WHATSAPP_TPL_CODIGO', 'WHATSAPP_TPL_CONTRATO'].forEach((k) => delete process.env[k]);

// E-mail de mentira e Receita de mentira: nada sai para a internet
const emails = []; let emailFalha = false; let receita = 'ok';
const fetchReal = global.fetch;
global.fetch = async (url, op) => {
  if (String(url).startsWith('http://127.0.0.1')) return fetchReal(url, op);
  if (String(url).startsWith('https://api.resend.com')) { if (emailFalha) return new Response('erro', { status: 500 }); emails.push(JSON.parse(op.body)); return new Response('{}', { status: 200 }); }
  throw new Error('sem internet no teste: ' + url);
};
const consulta = require('./consulta');
consulta.buscaEmpresa = async (c) => { if (receita === 'fora') throw new Error('fora do ar'); return receita === 'nao' ? null : { cnpj: c, razaoSocial: 'PADARIA EXEMPLO LTDA', situacao: 'ATIVA', abertura: '2020-01-01', municipio: 'CAMPINAS', uf: 'SP', mei: false, simples: true, capitalSocial: 1000, endereco: { cep: '13010000', logradouro: 'RUA DAS PADARIAS', numero: '100', complemento: '', bairro: 'CENTRO' }, socios: [{ nome: 'JOAO DA SILVA' }] }; };

const contrato = require('./contrato');
const app = require('./server');
const lePdf = async (buf) => (await require('pdf-parse/lib/pdf-parse.js')(new Uint8Array(buf))).text.replace(/\s+/g, ' ');

(async () => {
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const req = async (metodo, url, body, extra = {}) => {
    const r = await fetch(base + url, { method: metodo, headers: { 'Content-Type': 'application/json', ...extra }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };
  const admin = { 'x-admin-senha': 'senha-de-teste' };
  const arq = (id) => path.join(dir, 'contratacoes', id, 'pedido.json');
  const noDisco = (id) => JSON.parse(fs.readFileSync(arq(id), 'utf8'));
  const muda = (id, f) => { const p = noDisco(id); f(p); fs.writeFileSync(arq(id), JSON.stringify(p)); };
  const codigoDe = () => /(\d{6}) é o seu código/.exec(emails.filter((e) => /código/.test(e.subject)).pop().subject)[1];
  const outro = (c) => String((Number(c) + 1) % 1e6).padStart(6, '0');
  const espera = async (f) => { for (let i = 0; i < 100; i++) { if (f()) return; await new Promise((r) => setTimeout(r, 30)); } throw new Error('demorou demais'); };
  try {
    // ---- desligado por padrão; só liga quando nada falta ----
    assert.strictEqual((await req('GET', '/api/contratacao/assinatura')).json.ativa, false);
    assert.strictEqual((await req('GET', '/api/admin/contratacoes/contrato-config')).status, 401);
    const cfg = { crc: '2SP000000/O-0', responsavel: 'Fulano Contador', crcResponsavel: '1SP000000/O-0', diaVencimento: 12, revisado: true, ativo: true };
    let r = await req('PUT', '/api/admin/contratacoes/contrato-config', cfg, admin);
    assert.strictEqual(r.json.ligado, false, 'sem e-mail nem WhatsApp não liga');
    assert.strictEqual(r.json.ativo, false);
    process.env.RESEND_API_KEY = 'teste';
    r = await req('PUT', '/api/admin/contratacoes/contrato-config', { ...cfg, revisado: false }, admin);
    assert.strictEqual(r.json.ligado, false, 'sem revisão não liga');
    r = await req('PUT', '/api/admin/contratacoes/contrato-config', cfg, admin);
    assert.strictEqual(r.json.ligado, true, JSON.stringify(r.json));

    // ---- abertura grátis, quem assina é a pessoa ----
    const contato = { nome: 'Ana Souza', telefone: '15991234567', email: 'ana@ex.com' };
    const endereco = { cep: '18000000', logradouro: 'Rua A', numero: '10', bairro: 'Centro', municipio: 'Sorocaba', uf: 'SP' };
    const dados = { plano: 'mensal_simples', situacao: 'abrir', contato, assinante: { cpf: '52998224725', endereco } };
    r = await req('POST', '/api/contratacao', dados);
    const { id, token } = r.json; const tk = { 'x-token': token }; const u = `/api/contratacao/${id}`;
    assert.strictEqual((await req('POST', `${u}/contrato`, {}, { 'x-token': 'f'.repeat(64) })).status, 404, 'token de outro não serve');
    assert.strictEqual((await req('POST', `${u}/contrato`, {}, { 'x-token': '\u00e9'.repeat(64) })).status, 404, 'token com acento não derruba o servidor');
    assert.strictEqual((await req('POST', `${u}/concluir`, { ...dados, aceiteTermos: true, aceitePrivacidade: true }, tk)).status, 409, 'não fecha mais sem assinar');
    r = await req('POST', `${u}/contrato`, {}, tk);
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    const texto = JSON.stringify(r.json.contrato);
    for (const t of ['Ana Souza', '529.982.247-25', 'R$ 199,00', 'R$ 57,50 por mês que faltar', 'vence todo dia 12', '2SP000000/O-0', '12 meses']) assert(texto.includes(t), 'falta no contrato: ' + t);
    assert(!/\[a preencher\]|undefined|null/.test(texto));
    let { hash } = r.json; const todas = r.json.contrato.declaracoes.map((d) => d.id);
    assert(todas.includes('fidelidade'), 'fidelidade tem declaração própria');
    assert.strictEqual((await req('POST', `${u}/assinar`, { codigo: '000000', hash }, tk)).status, 409, 'sem código não assina');
    assert.strictEqual((await req('POST', `${u}/codigo`, { hash, declaracoes: todas.filter((x) => x !== 'fidelidade') }, tk)).status, 400);
    r = await req('POST', `${u}/codigo`, { canal: 'email', hash, declaracoes: todas }, tk);
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.strictEqual(r.json.destino, 'an•••@ex.com');
    let codigo = codigoDe();
    assert(!JSON.stringify(r.json).includes(codigo), 'o código nunca volta na resposta');
    assert(!fs.readFileSync(arq(id), 'utf8').includes(codigo), 'o código não fica gravado em claro');
    assert.strictEqual((await req('POST', `${u}/codigo`, { hash, declaracoes: todas }, tk)).status, 429, 'espera 30 s entre códigos');

    // Mudou um dado: o contrato e o código antigos perdem a validade
    await req('PUT', u, { ...dados, contato: { ...contato, nome: 'Ana Maria Souza' } }, tk);
    assert.strictEqual((await req('POST', `${u}/assinar`, { codigo, hash }, tk)).status, 409);
    r = await req('POST', `${u}/contrato`, {}, tk); hash = r.json.hash;
    const pede = async () => { muda(id, (p) => { p.envios = []; }); const x = await req('POST', `${u}/codigo`, { hash, declaracoes: todas }, tk); assert.strictEqual(x.status, 200, JSON.stringify(x.json)); return codigoDe(); };
    codigo = await pede();
    for (let i = 0; i < 5; i++) assert.strictEqual((await req('POST', `${u}/assinar`, { codigo: outro(codigo), hash }, tk)).status, 400);
    assert.strictEqual((await req('POST', `${u}/assinar`, { codigo, hash }, tk)).status, 429, 'depois de 5 erros nem o certo vale');
    codigo = await pede();
    muda(id, (p) => { p.codigo.expira = Date.now() - 1; });
    assert.match((await req('POST', `${u}/assinar`, { codigo, hash }, tk)).json.erro, /venceu/);
    emailFalha = true; muda(id, (p) => { p.envios = []; });
    assert.strictEqual((await req('POST', `${u}/codigo`, { hash, declaracoes: todas }, tk)).status, 502, 'falha de envio é avisada'); emailFalha = false;

    codigo = await pede();
    r = await req('POST', `${u}/assinar`, { codigo, hash }, { ...tk, 'User-Agent': 'Celular de teste' });
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.strictEqual(r.json.status, 'cadastro');
    const link = r.json.assinado.pdf;
    assert.strictEqual((await req('POST', `${u}/assinar`, { codigo, hash }, tk)).status, 409, 'não assina duas vezes');
    await espera(() => noDisco(id).historico.some((h) => /Cópia do contrato enviada/.test(h.texto)));
    const copias = emails.filter((e) => e.attachments);
    assert.deepStrictEqual(copias.map((e) => e.to[0]), ['ana@ex.com', require('./precos.json').escritorio.email]);
    let p = noDisco(id);
    assert.strictEqual(contrato.impressao(p.contrato.doc), p.assinatura.hash, 'o texto guardado é o que foi assinado');
    assert.strictEqual(p.aceite.carenciaMeses, 12);

    // PDF: só com a chave; traz o registro
    assert.strictEqual((await fetch(base + link.replace(/k=.*/, 'k=' + 'a'.repeat(48)))).status, 404);
    assert.strictEqual((await fetch(base + link.replace(/k=.*/, 'k=' + 'ã'.repeat(48)))).status, 404);
    const buf = Buffer.from(await (await fetch(base + link)).arrayBuffer());
    assert.strictEqual(buf.toString('base64'), copias[0].attachments[0].content, 'o PDF do link é o mesmo do e-mail');
    const pdfTxt = await lePdf(buf);
    for (const t of ['Ana Maria Souza', '529.982.247-25', 'Celular de teste', 'an•••@ex.com', 'Cláusula 12. Foro', 'Registro da assinatura']) assert(pdfTxt.includes(t), 'falta no PDF: ' + t);
    assert(pdfTxt.replace(/ /g, '').includes(p.assinatura.hash));

    // O que foi assinado não muda; o painel não recebe segredos
    await req('PUT', u, { assinante: { cpf: '11144477735' }, contato: { nome: 'Outra Pessoa' }, empresa: { nomes: ['X'] } }, tk);
    p = noDisco(id); assert.strictEqual(p.assinante.cpf, '52998224725'); assert.strictEqual(p.contato.nome, 'Ana Maria Souza');
    r = await req('GET', '/api/admin/contratacoes', null, admin);
    const cru = JSON.stringify(r.json); assert(!cru.includes(token) && !cru.includes(p.contrato.chave) && !cru.includes('"codigo"'));
    assert.strictEqual((await fetch(`${base}/api/admin/contratacoes/${id}/contrato`, { headers: admin })).headers.get('content-type'), 'application/pdf');
    assert.strictEqual((await fetch(`${base}/api/admin/contratacoes/${id}/contrato`)).status, 401);

    // ---- troca de contador: razão social e endereço vêm da Receita ----
    const troca = { plano: 'mensal_simples', situacao: 'trocar', contato: { ...contato, nome: 'Maria Lima' }, assinante: { cpf: '52998224725', cnpj: '11222333000181', razaoSocial: 'Nome inventado' } };
    r = await req('POST', '/api/contratacao', troca);
    const t2 = { 'x-token': r.json.token }, u2 = `/api/contratacao/${r.json.id}`, id2 = r.json.id;
    r = await req('POST', `${u2}/contrato`, {}, t2);
    const q = JSON.stringify(r.json.contrato.quadro);
    assert(q.includes('PADARIA EXEMPLO LTDA') && q.includes('RUA DAS PADARIAS') && !q.includes('inventado') && q.includes('sem fidelidade'));
    assert(!r.json.contrato.declaracoes.some((d) => d.id === 'fidelidade'));
    await req('POST', `${u2}/codigo`, { hash: r.json.hash, declaracoes: r.json.contrato.declaracoes.map((d) => d.id) }, t2);
    r = await req('POST', `${u2}/assinar`, { codigo: codigoDe(), hash: r.json.hash }, t2);
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert(noDisco(id2).historico.some((h) => /não aparece no quadro de sócios/.test(h.texto)));
    await espera(() => noDisco(id2).historico.some((h) => /Cópia do contrato enviada/.test(h.texto)));
    await req('PUT', u2, { empresa: { cnpj: '45997418000153' } }, t2);
    assert.strictEqual(noDisco(id2).empresa.cnpj, '11222333000181', 'o CNPJ do contrato não muda');

    // CNPJ que não existe e Receita fora do ar
    for (const [estado, cnpj, status] of [['nao', '45997418000153', 400], ['fora', '60746948000112', 502]]) {
      receita = estado;
      r = await req('POST', '/api/contratacao', { ...troca, assinante: { cpf: '52998224725', cnpj } });
      assert.strictEqual((await req('POST', `/api/contratacao/${r.json.id}/contrato`, {}, { 'x-token': r.json.token })).status, status);
    }

    // Modelos para conferência
    for (const m of ['mei', 'troca', 'abertura', 'presumido']) { const x = await fetch(`${base}/api/admin/contratacoes/contrato-modelo/${m}`, { headers: admin }); assert((await lePdf(Buffer.from(await x.arrayBuffer()))).includes('MODELO PARA CONFERÊNCIA')); }
    assert.strictEqual((await fetch(`${base}/api/admin/contratacoes/contrato-modelo/constructor`, { headers: admin })).status, 404);
    console.log('ok contrato automático (gera, código, assina, PDF e registro)');
  } finally { srv.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
