// Teste de ponta a ponta da Área do Cliente: node teste-portal.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-'));
process.env.DADOS_DIR = dir;
process.env.ARQ_PORTAL = path.join(dir, 'portal.json');
process.env.ARQ_CONTATOS = path.join(dir, 'contatos.jsonl');
process.env.ADMIN_SENHA = 'senha-de-teste';
process.env.CERT_CHAVE = 'chave-de-teste';
process.env.LIMITE_API = '5000'; // o teste faz muitas chamadas seguidas
delete process.env.FOCUS_NFE_TOKEN;
delete process.env.ASAAS_API_KEY;

const app = require('./server');
const notas = require('./portal/notas');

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

  // Cadastro com CNPJ de demonstração (não depende de rede)
  let r = await req('POST', '/api/portal/cadastro', { nome: 'Maria', email: 'maria@ex.com', senha: '12345678', cnpj: '12.345.678/0001-95', telefone: '15999990000' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(r.json.usuario.assinante, false);
  assert(!('senha' in r.json.usuario), 'senha nunca vai para o navegador');
  assert.strictEqual((await req('POST', '/api/portal/cadastro', { nome: 'X', email: 'maria@ex.com', senha: '12345678', cnpj: '12345678000195' })).status, 409);

  // Sem plano: ferramentas bloqueadas
  assert.strictEqual((await req('GET', '/api/portal/notas')).status, 402);
  r = await req('POST', '/api/portal/assinar', { planoId: 'completo' });
  assert.strictEqual(r.json.semPagamentoOnline, true);

  // Simulador e Recuperar impostos: fechados sem plano (vão para o login da Área do Cliente)
  const pagina = (url) => fetch(base + url, { headers: { cookie }, redirect: 'manual' });
  for (const url of ['/planejamento', '/economia', '/economia.html']) {
    const p = await pagina(url);
    assert.strictEqual(p.status, 302, `${url} bloqueada sem plano`);
    assert.strictEqual(p.headers.get('location'), '/area');
  }
  assert.strictEqual((await fetch(base + '/planejamento', { redirect: 'manual' })).status, 302, 'bloqueada sem login');

  // Equipe libera pelo admin
  assert.strictEqual((await req('GET', '/api/admin/portal/assinantes')).status, 401);
  const { assinantes } = (await req('GET', '/api/admin/portal/assinantes', null, admin)).json;
  r = await req('POST', `/api/admin/portal/assinantes/${assinantes[0].id}/liberar`, { dias: 30 }, admin);
  assert.strictEqual(r.json.usuario.assinante, true);

  // Com plano, as páginas abrem
  assert.strictEqual((await pagina('/planejamento')).status, 200);
  assert.strictEqual((await pagina('/economia')).status, 200);

  // Painel da empresa
  r = await req('GET', '/api/portal/painel');
  assert.strictEqual(r.status, 200);
  assert.ok(r.json.analise.reforma, 'painel traz o plano da Reforma');

  // Nota: rascunho -> confirma -> fila da equipe -> anexada
  r = await req('POST', '/api/portal/notas', { documento: '123.456.789-09', nome: 'João', descricao: 'Consultoria contábil de novembro', valor: '1500.50' });
  assert.strictEqual(r.json.nota.status, 'rascunho');
  assert.strictEqual(r.json.nota.valor, 1500.5);
  const idNota = r.json.nota.id;
  r = await req('POST', `/api/portal/notas/${idNota}/emitir`);
  assert.strictEqual(r.json.nota.status, 'fila');
  r = await req('GET', '/api/admin/portal/notas', null, admin);
  assert.strictEqual(r.json.notas.length, 1);
  assert.strictEqual((await req('POST', `/api/admin/portal/notas/${idNota}/anexar`, { numero: '123', pdf: 'javascript:alert(1)' }, admin)).status, 400, 'só aceita link https');
  r = await req('POST', `/api/admin/portal/notas/${idNota}/anexar`, { numero: '123', pdf: 'https://exemplo.com/nota.pdf' }, admin);
  assert.strictEqual(r.json.nota.status, 'emitida');
  r = await req('GET', '/api/portal/notas');
  assert.strictEqual(r.json.usadas, 1);
  assert.strictEqual(r.json.tomadores.length, 1, 'cliente frequente aparece para repetir a nota');
  assert.strictEqual(r.json.tomadores[0].documento, '12345678909');
  assert.strictEqual(r.json.tomadores[0].ultimoValor, 1500.5);

  // Nome do tomador na hora (CNPJ de demonstração, sem rede)
  r = await req('GET', '/api/portal/tomador/11222333000181');
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.ok(r.json.nome, 'devolve a razão social');
  assert.strictEqual((await req('GET', '/api/portal/tomador/11222333000100')).status, 400, 'CNPJ inválido');

  // Configuração fiscal feita pelo contador no /admin
  assert.strictEqual((await req('POST', `/api/admin/portal/assinantes/${assinantes[0].id}/fiscal`, { codigoMunicipio: '123', codigoServico: '010701' }, admin)).status, 400);
  r = await req('POST', `/api/admin/portal/assinantes/${assinantes[0].id}/fiscal`, { codigoMunicipio: '3552205', codigoServico: '010701', proximoDps: 5 }, admin);
  assert.strictEqual(r.json.usuario.fiscal.codigoMunicipio, '3552205');
  assert.strictEqual(r.json.usuario.proximoDps, 5);
  assert.strictEqual((await req('GET', '/api/portal/notas')).json.fiscalOk, true);

  // Orçamento + página pública (sem dados internos)
  r = await req('POST', '/api/portal/orcamentos', { documento: '12345678909', nomeCliente: 'João', titulo: 'Contabilidade 2027', itens: [{ descricao: 'Abertura', quantidade: 1, valor: 690 }, { descricao: 'Mensalidade', quantidade: 12, valor: 270 }], desconto: 100, validadeDias: 10 });
  assert.strictEqual(r.json.orcamento.total, 690 + 12 * 270 - 100);
  const pub = await req('GET', `/api/orcamento-publico/${r.json.orcamento.token}`);
  assert.strictEqual(pub.status, 200);
  assert(!('usuarioId' in pub.json.orcamento) && !('token' in pub.json.orcamento));
  assert.strictEqual((await req('GET', '/api/orcamento-publico/nao-existe')).status, 404);

  // Resumo do dia antes da resposta: o orçamento aparece como pendente
  r = await req('GET', '/api/portal/resumo');
  assert.strictEqual(r.json.resumo.pendentes.length, 1);
  assert.ok(r.json.resumo.agenda.every((e) => e.emDias >= 0 && e.emDias <= 10));

  // O cliente aprova pela página pública; o assinante recebe um alerta e não dá para responder duas vezes
  const tokenOrc = pub.json.orcamento ? (await req('GET', '/api/portal/orcamentos')).json.orcamentos[0].token : null;
  r = await req('POST', `/api/orcamento-publico/${tokenOrc}/resposta`, { acao: 'aprovar', nome: 'João' });
  assert.strictEqual(r.json.status, 'aprovado');
  assert.strictEqual((await req('POST', `/api/orcamento-publico/${tokenOrc}/resposta`, { acao: 'recusar' })).status, 409);
  r = await req('GET', '/api/portal/painel');
  assert.ok(r.json.alertas.some((a) => /APROVOU/.test(a.texto)));
  assert.strictEqual((await req('GET', '/api/portal/resumo')).json.resumo.pendentes.length, 0);

  // Preferências do resumo
  r = await req('PUT', '/api/portal/preferencias', { resumo: true, resumoEmail: false, funcionarios: true, telefone: '(15) 98888-7777' });
  assert.strictEqual(r.json.usuario.preferencias.funcionarios, true);
  assert.strictEqual(r.json.usuario.telefone, '15988887777');

  // Admin: prévia em HTML e envio (sem canais configurados, nada sai e o motivo volta)
  const idMaria = (await req('GET', '/api/admin/portal/assinantes', null, admin)).json.assinantes[0].id;
  const previa = await fetch(`${base}/api/admin/portal/assinantes/${idMaria}/resumo`, { headers: admin });
  assert.ok((await previa.text()).includes('Seu resumo do dia'));
  r = await req('POST', `/api/admin/portal/assinantes/${idMaria}/resumo`, {}, admin);
  assert.strictEqual(r.json.resultado.email, null, 'e-mail desligado nas preferências');
  assert.strictEqual(r.json.resultado.whatsapp.ok, false);

  // Mensagem do WhatsApp: partes em uma linha cada (regra dos modelos da Meta)
  const resumoMod = require('./portal/resumo');
  const db = require('./portal/db');
  const partes = resumoMod.partesWhatsapp(resumoMod.monta(db.acha('usuarios', (u) => u.id === idMaria)));
  for (const v of Object.values(partes)) assert(!/[\n\t]/.test(v), 'variável sem quebra de linha');

  // Dono do site: acesso total sem plano e /admin pelo próprio login, sem a senha
  const cookieAntesDono = cookie;
  cookie = '';
  await req('POST', '/api/portal/cadastro', { nome: 'Dono', email: 'dono@ex.com', senha: '12345678', cnpj: '43403653000124' });
  assert.strictEqual((await req('GET', '/api/portal/notas')).status, 402, 'antes de virar dono, sem plano');
  assert.strictEqual((await req('GET', '/api/admin/portal/assinantes')).status, 401, 'cliente comum não entra no admin');
  const idDono = (await req('GET', '/api/admin/portal/assinantes', null, admin)).json.assinantes.find((u) => u.email === 'dono@ex.com').id;
  r = await req('POST', `/api/admin/portal/assinantes/${idDono}/papel`, { papel: 'dono' }, admin);
  assert.strictEqual(r.json.usuario.dono, true);
  assert.strictEqual(r.json.usuario.assinante, true);
  assert.strictEqual((await req('GET', '/api/portal/notas')).status, 200, 'dono usa tudo sem plano');
  assert.strictEqual((await req('GET', '/api/admin/portal/assinantes')).status, 200, 'dono entra no admin sem senha');
  assert.strictEqual((await req('GET', '/api/admin/contatos')).status, 200);

  // Equipe do escritório: o dono cria o acesso do funcionário com senha provisória
  r = await req('GET', '/api/admin/portal/equipe/eu');
  assert.strictEqual(r.json.gestor, true);
  assert.strictEqual(r.json.usuario.email, 'dono@ex.com');
  assert.strictEqual((await req('POST', '/api/admin/portal/equipe', { nome: 'Ana', email: 'maria@ex.com' })).status, 409, 'e-mail já usado');
  r = await req('POST', '/api/admin/portal/equipe', { nome: 'Ana Souza', email: 'Func@Ex.com' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(r.json.membro.papel, 'equipe');
  assert(!('senha' in r.json.membro));
  const idAna = r.json.membro.id;
  let provisoria = r.json.senhaProvisoria;
  assert(provisoria.length >= 10);
  assert.strictEqual((await req('GET', '/api/admin/portal/equipe')).json.equipe.length, 2);
  const cookieDono = cookie;

  cookie = '';
  assert.strictEqual((await req('POST', '/api/portal/login', { email: 'func@ex.com', senha: provisoria })).status, 200);
  r = await req('GET', '/api/admin/portal/equipe/eu');
  assert.strictEqual(r.json.gestor, false);
  assert.strictEqual(r.json.usuario.trocarSenha, true);
  assert.strictEqual((await req('GET', '/api/admin/portal/escritorio/empresas')).status, 200, 'funcionário usa o painel');
  assert.strictEqual((await req('GET', '/api/admin/portal/equipe')).status, 403, 'funcionário não gerencia a equipe');
  assert.strictEqual((await req('POST', '/api/admin/portal/equipe', { nome: 'X', email: 'x@ex.com' })).status, 403);
  assert.strictEqual((await req('POST', `/api/admin/portal/assinantes/${idAna}/papel`, { papel: 'dono' })).status, 403, 'não se promove');
  assert.strictEqual((await req('POST', '/api/admin/portal/equipe-minha-senha', { atual: 'errada', nova: 'nova-senha-ana' })).status, 401);
  assert.strictEqual((await req('POST', '/api/admin/portal/equipe-minha-senha', { atual: provisoria, nova: 'curta' })).status, 400);
  assert.strictEqual((await req('POST', '/api/admin/portal/equipe-minha-senha', { atual: provisoria, nova: 'nova-senha-ana' })).status, 200);
  assert.strictEqual((await req('GET', '/api/admin/portal/equipe/eu')).json.usuario.trocarSenha, false);
  const cookieAna = cookie;

  // Dono redefine a senha (derruba a sessão) e desativa o acesso
  cookie = cookieDono;
  r = await req('POST', `/api/admin/portal/equipe/${idAna}/senha`);
  assert.notStrictEqual(r.json.senhaProvisoria, provisoria);
  provisoria = r.json.senhaProvisoria;
  cookie = cookieAna;
  assert.strictEqual((await req('GET', '/api/admin/portal/escritorio/empresas')).status, 401, 'sessão antiga cai na troca de senha');
  cookie = cookieDono;
  assert.strictEqual((await req('POST', `/api/admin/portal/equipe/${idDono}`, { ativo: false })).status, 409, 'sempre fica um responsável');
  assert.strictEqual((await req('POST', `/api/admin/portal/equipe/${idAna}`, { ativo: false })).json.membro.ativo, false);
  cookie = '';
  assert.strictEqual((await req('POST', '/api/portal/login', { email: 'func@ex.com', senha: provisoria })).status, 403, 'desativado não entra');
  cookie = cookieDono;
  assert.strictEqual((await req('POST', `/api/admin/portal/equipe/${idAna}`, { ativo: true, nome: 'Ana S.' })).json.membro.nome, 'Ana S.');
  assert(!(await req('GET', '/api/admin/portal/escritorio/empresas')).json.empresas.some((e) => e.id === idAna), 'funcionário não vira empresa');

  // Carteira: o funcionário só vê as empresas dele e o que ele cadastra fica com ele
  r = await req('POST', '/api/admin/portal/empresas', { cnpj: '60.701.190/0001-04' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  const idEmpExtra = r.json.usuario.id;
  const empresasDono = (await req('GET', '/api/admin/portal/escritorio/empresas')).json.empresas;
  assert(empresasDono.length >= 2);
  const [empA, empB] = empresasDono;
  r = await req('POST', `/api/admin/portal/equipe/${idAna}`, { empresas: [empA.id] });
  assert.deepStrictEqual(r.json.membro.empresas, [empA.id]);
  r = await req('POST', `/api/admin/portal/equipe/${idAna}/senha`);
  provisoria = r.json.senhaProvisoria;
  cookie = '';
  await req('POST', '/api/portal/login', { email: 'func@ex.com', senha: provisoria });
  const minhas = (await req('GET', '/api/admin/portal/escritorio/empresas')).json.empresas;
  assert.deepStrictEqual(minhas.map((e) => e.id), [empA.id], 'vê só a empresa dele');
  assert.strictEqual((await req('GET', `/api/admin/portal/escritorio/empresas/${empA.id}`)).status, 200);
  assert.strictEqual((await req('GET', `/api/admin/portal/escritorio/empresas/${empB.id}`)).status, 404, 'empresa de outro some');
  assert.strictEqual((await req('POST', `/api/admin/portal/assinantes/${empB.id}/fiscal`, { codigoMunicipio: '3552205' })).status, 404);
  assert.strictEqual((await req('POST', `/api/admin/portal/apuracoes/${empB.id}/2026-09/pago`)).status, 404);
  assert(!(await req('GET', '/api/admin/portal/apuracoes')).json.empresas.some((e) => e.id === empB.id));
  assert(!(await req('GET', '/api/admin/portal/assinantes')).json.assinantes.some((e) => e.id === empB.id));
  assert(!(await req('GET', '/api/admin/portal/notas')).json.notas.some((n) => n.usuarioId !== empA.id));
  assert.strictEqual((await req('GET', '/api/admin/contatos')).status, 403, 'contatos só do responsável');
  assert.strictEqual((await req('GET', '/api/admin/portal/analises')).status, 403);
  r = await req('POST', '/api/admin/portal/empresas', { cnpj: '19.131.243/0001-97' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  const idNovaEmp = r.json.usuario.id;
  assert.strictEqual((await req('GET', '/api/admin/portal/escritorio/empresas')).json.empresas.length, 2, 'cadastrou e já é dele');
  cookie = cookieDono;
  const vistaDono = (await req('GET', '/api/admin/portal/escritorio/empresas')).json.empresas;
  assert.strictEqual(vistaDono.length, empresasDono.length + 1, 'responsável vê todas');
  assert.deepStrictEqual(vistaDono.find((e) => e.id === idNovaEmp).equipe.map((m) => m.nome), ['Ana S.']);
  assert.deepStrictEqual((await req('GET', '/api/admin/portal/equipe')).json.equipe.find((m) => m.id === idAna).empresas.sort(), [empA.id, idNovaEmp].sort());
  // Carteira privada: o que é do funcionário some do painel do responsável
  r = await req('POST', `/api/admin/portal/equipe/${idAna}`, { carteiraPrivada: true, privadas: [empA.id] });
  assert.strictEqual(r.json.membro.carteiraPrivada, true);
  assert.strictEqual(r.json.membro.privadas, 1);
  assert(!(await req('GET', '/api/admin/portal/escritorio/empresas')).json.empresas.some((e) => e.id === empA.id), 'responsável não vê a privada');
  assert.strictEqual((await req('GET', `/api/admin/portal/escritorio/empresas/${empA.id}`)).status, 404);
  assert(!(await req('GET', '/api/admin/portal/equipe')).json.empresas.some((e) => e.id === empA.id));
  assert.strictEqual((await req('GET', `/api/admin/portal/escritorio/empresas/${empA.id}`, null, admin)).status, 404, 'nem pela senha geral');
  cookie = '';
  await req('POST', '/api/portal/login', { email: 'func@ex.com', senha: provisoria });
  assert((await req('GET', '/api/admin/portal/escritorio/empresas')).json.empresas.some((e) => e.id === empA.id), 'funcionário continua vendo');
  r = await req('POST', '/api/admin/portal/empresas', { cnpj: '33.000.167/0001-01' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  const idPriv = r.json.usuario.id;
  // Fila de certidões: funcionário pede, responsável (tarefa no computador dele) devolve o PDF
  r = await req('POST', `/api/admin/portal/escritorio/empresas/${idPriv}/certidoes/pedido`);
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  const idPed = r.json.pedido.id;
  assert.strictEqual(r.json.pedido.pedidoPor, 'Ana S.');
  assert.strictEqual((await req('POST', `/api/admin/portal/escritorio/empresas/${idPriv}/certidoes/pedido`)).json.jaExistia, true, 'não duplica pedido aberto');
  assert.strictEqual((await req('GET', '/api/admin/portal/escritorio/certidoes/pedidos')).status, 403, 'fila só para o responsável');
  const cookieAnaPriv = cookie;
  cookie = cookieDono;
  r = await req('GET', '/api/admin/portal/escritorio/certidoes/pedidos?status=abertos');
  assert.ok(r.json.pedidos.some((x) => x.id === idPed && x.cnpj === '33000167000101'), 'responsável vê o pedido mesmo da carteira privada');
  const pdfCert = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(50, 32)]).toString('base64');
  assert.strictEqual((await req('POST', `/api/admin/portal/escritorio/certidoes/pedidos/${idPed}`, { itens: { federal: { status: 'emitida', pdf: Buffer.from('nao').toString('base64') } } })).status, 400);
  r = await req('POST', `/api/admin/portal/escritorio/certidoes/pedidos/${idPed}`, { itens: { federal: { status: 'emitida', validade: '2027-05-18', tipoCertidao: 'CPEND', pdf: pdfCert }, fgts: { status: 'indisponivel', obs: 'Sem cadastro na Caixa' }, trabalhista: { status: 'aguardando' } } });
  assert.strictEqual(r.json.pedido.status, 'aguardando');
  cookie = cookieAnaPriv;
  r = await req('GET', `/api/admin/portal/escritorio/empresas/${idPriv}/obrigacoes`);
  assert.deepStrictEqual([r.json.certidoes.ultimas.federal.validade, r.json.certidoes.ultimas.federal.tipoCertidao, !!r.json.certidoes.pedido], ['2027-05-18', 'CPEND', true]);
  assert.strictEqual((await fetch(base + new URL(r.json.certidoes.ultimas.federal.pdf).pathname)).status, 200, 'PDF da certidão abre');
  cookie = cookieDono;
  r = await req('POST', `/api/admin/portal/escritorio/certidoes/pedidos/${idPed}`, { status: 'concluido' });
  assert.strictEqual(r.json.pedido.status, 'concluido');
  console.log('ok certidões');
  cookie = cookieAnaPriv;
  cookie = cookieDono;
  assert(!(await req('GET', '/api/admin/portal/escritorio/empresas')).json.empresas.some((e) => e.id === idPriv), 'cadastrada por ele não aparece para o responsável');
  await req('POST', `/api/admin/portal/equipe/${idAna}`, { carteiraPrivada: false });
  const voltou = (await req('GET', '/api/admin/portal/escritorio/empresas')).json.empresas.map((e) => e.id);
  assert(voltou.includes(empA.id) && voltou.includes(idPriv), 'desligando, voltam para o responsável');
  await req('DELETE', `/api/admin/portal/empresas/${idPriv}`);
  console.log('ok carteira privada');
  await req('DELETE', `/api/admin/portal/empresas/${idNovaEmp}`);
  await req('DELETE', `/api/admin/portal/empresas/${idEmpExtra}`);
  cookie = cookieAntesDono;

  // Agenda: feriado de 20/11 antecipa FGTS/INSS e adia o DAS
  const { proximas } = require('./portal/agenda');
  const ag = proximas({ regime: 'simples', funcionarios: true }, { hoje: '2026-11-17' });
  assert.strictEqual(ag.find((e) => e.titulo.startsWith('DAS')).data, '2026-11-23');
  assert.strictEqual(ag.find((e) => e.titulo === 'FGTS Digital').data, '2026-11-19');

  // Outro usuário não vê nada do primeiro
  const cookieMaria = cookie; cookie = '';
  await req('POST', '/api/portal/cadastro', { nome: 'Ana', email: 'ana@ex.com', senha: '12345678', cnpj: '11222333000181' });
  assert.strictEqual((await req('POST', `/api/portal/notas/${idNota}/emitir`)).status, 402);
  cookie = cookieMaria;

  // Recuperar impostos: envio de XMLs (lote) e ZIP, leitura e envio ao contador
  const { nfe, cancelamento } = require('./teste-xml-util');
  const envia = async (id, corpo, nomeArq) => {
    const resp = await fetch(id === 'leitura' ? `${base}/api/portal/analises/leitura` : `${base}/api/portal/analises/${id}/arquivos`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/octet-stream', 'X-Nome-Arquivo': encodeURIComponent(nomeArq) }, body: corpo });
    return { status: resp.status, json: await resp.json() };
  };
  r = await req('POST', '/api/portal/analises');
  const idAn = r.json.analise.id;
  assert.strictEqual((await req('POST', '/api/portal/analises')).json.analise.id, idAn, 'reaproveita a análise em montagem');
  const xmls = [];
  for (let m = 1; m <= 6; m++) xmls.push(nfe({ chave: `N${m}`, data: `2026-0${m}-10`, itens: [{ ncm: '30049099', valor: 10000, desc: 'Dipirona' }, { ncm: '19059090', valor: 20000, desc: 'Pão' }, { ncm: '22021000', valor: 5000, csosn: '500', desc: 'Refri' }] }));
  xmls.push(nfe({ chave: 'C1', data: '2026-01-11', tpNF: 0, itens: [{ ncm: '30049099', valor: 999 }] }));
  xmls.push(nfe({ chave: 'O1', cnpj: '99888777000166', data: '2026-01-11', itens: [{ ncm: '30049099', valor: 999 }] }));
  let env = await envia(idAn, xmls.join('\n<!--VJ-SEP-->\n'), 'lote 1');
  assert.strictEqual(env.status, 200, JSON.stringify(env.json));
  assert.strictEqual(env.json.notasNovas, 6);
  // ZIP com uma nota nova, uma repetida e o cancelamento de outra
  {
    const yazl = require('yazl');
    const z = new yazl.ZipFile();
    z.addBuffer(Buffer.from(nfe({ chave: 'N7', data: '2026-07-10', itens: [{ ncm: '33049910', valor: 8000, desc: 'Creme' }] })), 'a/n7.xml');
    z.addBuffer(Buffer.from(xmls[0]), 'a/n1.xml');
    z.addBuffer(Buffer.from(cancelamento('N6')), 'a/canc.xml');
    z.end();
    const partes = [];
    for await (const c of z.outputStream) partes.push(c);
    env = await envia(idAn, Buffer.concat(partes), 'notas.zip');
    assert.strictEqual(env.json.notasNovas, 1);
  }
  assert.strictEqual((await envia(idAn, 'não sou xml', 'x.pdf')).status, 400);
  const rel = env.json.analise.relatorio;
  assert.strictEqual(rel.notas, 6, '7 notas de venda, menos 1 cancelada');
  assert.ok(rel.categorias.Medicamentos > 0 && rel.pisCofins > 0 && rel.icms > 0);
  assert.ok(rel.avisos.some((a) => /entrada/.test(a)) && rel.avisos.some((a) => /outra empresa/.test(a)));
  // Simulador: leitura das notas sem guardar nada (venda para empresa, compra de fornecedor, NFS-e)
  r = await envia('leitura', [nfe({ chave: 'V1', data: '2026-05-02', dest: '11222333000181', itens: [{ ncm: '1', valor: 1000 }] }), nfe({ chave: 'F1', cnpj: '11222333000181', dest: '12345678000195', data: '2026-05-03', itens: [{ ncm: '1', valor: 400 }] }), '<CompNfse><Nfse><InfNfse><Numero>9</Numero><DataEmissao>2026-05-04</DataEmissao><PrestadorServico><Cnpj>12345678000195</Cnpj></PrestadorServico><Servico><Valores><ValorServicos>250.00</ValorServicos></Valores></Servico></InfNfse></Nfse></CompNfse>', '<lixo/>'].join('\n<!--VJ-SEP-->\n'), 'sim');
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.deepStrictEqual(r.json.notas.map((n) => [n.tipo, n.emit, n.dest, n.valor]), [['nfe', '12345678', '11222333', 1000], ['nfe', '11222333', '12345678', 400], ['nfse', '12345678', '', 250]]);
  assert.strictEqual(r.json.ignorados, 1);

  // Outro cliente não vê a análise
  const cookieDona = cookie; cookie = '';
  await req('POST', '/api/portal/login', { email: 'dono@ex.com', senha: '12345678' });
  assert.strictEqual((await req('GET', `/api/portal/analises/${idAn}`)).status, 404);
  cookie = cookieDona;
  r = await req('POST', `/api/portal/analises/${idAn}/concluir`);
  assert.strictEqual(r.json.analise.status, 'em_revisao');
  assert.strictEqual((await envia(idAn, xmls[0], 'depois.xml')).status, 409);
  r = await req('GET', '/api/admin/portal/analises', null, admin);
  assert.strictEqual(r.json.analises.length, 1);
  r = await req('POST', `/api/admin/portal/analises/${idAn}/revisar`, { status: 'em_recuperacao', observacao: 'Conferido com o PGDAS-D' }, admin);
  assert.strictEqual(r.json.analise.status, 'em_recuperacao');
  assert.ok((await req('GET', '/api/portal/painel')).json.alertas.some((a) => /revisou sua análise/.test(a.texto)));

  // Certificado A1: conferência, guarda cifrada e busca das notas (serviços oficiais simulados)
  {
    const { pfxTeste } = require('./teste-xml-util');
    const zlib = require('zlib');
    const captura = require('./portal/captura');
    const gz = (x) => zlib.gzipSync(Buffer.from(x)).toString('base64');
    const chamadas = [];
    captura.transporte = async ({ url, body }) => {
      chamadas.push(url);
      if (url.includes('NFeDistribuicaoDFe')) {
        assert.ok(/<CNPJ>\d{14}<\/CNPJ>/.test(body) && body.includes('<cUFAutor>'));
        const res = '<resNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.01"><chNFe>35260511222333000181550010000000011000000011</chNFe><CNPJ>11222333000181</CNPJ><xNome>Fornecedor</xNome><dhEmi>2026-05-03T10:00:00-03:00</dhEmi><tpNF>1</tpNF><vNF>400.00</vNF><cSitNFe>1</cSitNFe></resNFe>';
        return { status: 200, texto: `<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body><nfeDistDFeInteresseResponse xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe"><nfeDistDFeInteresseResult><retDistDFeInt xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.01"><tpAmb>1</tpAmb><cStat>138</cStat><xMotivo>Documento localizado</xMotivo><ultNSU>000000000000001</ultNSU><maxNSU>000000000000001</maxNSU><loteDistDFeInt><docZip NSU="000000000000001" schema="resNFe_1.01.xsd">${gz(res)}</docZip></loteDistDFeInt></retDistDFeInt></nfeDistDFeInteresseResult></nfeDistDFeInteresseResponse></soap:Body></soap:Envelope>` };
      }
      if (/DFe\/1\?/.test(url)) {
        const nfse = '<NFSe><infNFSe><nNFSe>5</nNFSe><emit><CNPJ>12345678000195</CNPJ></emit><DPS><infDPS><dhEmi>2026-05-10T10:00:00-03:00</dhEmi><prest><CNPJ>12345678000195</CNPJ></prest><toma><CNPJ>11222333000181</CNPJ></toma><valores><vServPrest><vServ>900.00</vServ></vServPrest></valores></infDPS></DPS></infNFSe></NFSe>';
        return { status: 200, texto: JSON.stringify({ StatusProcessamento: 'DOCUMENTOS_LOCALIZADOS', LoteDFe: [{ NSU: 1, ChaveAcesso: 'X', TipoDocumento: 'NFSE', ArquivoXml: gz(nfse) }] }) };
      }
      return { status: 404, texto: '' };
    };
    const pfx = pfxTeste().toString('base64');
    assert.strictEqual((await req('POST', '/api/portal/certificado', { pfx, senha: 'errada', autorizo: true })).status, 400, 'senha errada');
    assert.strictEqual((await req('POST', '/api/portal/certificado', { pfx, senha: 'senha123' })).status, 400, 'sem autorização');
    r = await req('POST', '/api/portal/certificado', { pfx: pfxTeste({ cnpj: '99888777000166' }).toString('base64'), senha: 'senha123', autorizo: true });
    assert.match(r.json.erro, /não da empresa/);
    r = await req('POST', '/api/portal/certificado', { pfx, senha: 'senha123', autorizo: true });
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.strictEqual(r.json.certificado.cnpj, '12345678000195');
    assert.ok(!JSON.stringify(r.json).includes('senha123'), 'a senha nunca volta');
    const guardado = fs.readFileSync(path.join(dir, 'certificados', fs.readdirSync(path.join(dir, 'certificados'))[0]));
    assert.ok(!guardado.includes(Buffer.from('senha123')), 'guardado cifrado');

    // NFS-e Nacional: emissão direta na Receita com o certificado conectado (Sefin simulada)
    {
      const nacional = require('./portal/nfse-nacional');
      const crypto = require('crypto');
      process.env.NFSE_NACIONAL = '1';
      const chave = '35522052123456780001950000000000000526110000000017'.slice(0, 50);
      const enviados = [];
      nacional._setTransporte(async ({ url, method, body, binario }) => {
        enviados.push({ url, method, body });
        if (method === 'POST' && url.endsWith('/nfse')) {
          const xml = nacional.desgz64(body.dpsXmlGZipB64);
          if (xml.includes('<nDPS>6</nDPS>')) return { status: 400, json: { erros: [{ Codigo: 'E0014', Descricao: 'Conjunto de Série e Número da DPS já existe' }] } };
          const nfse = `<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse"><infNFSe><nNFSe>42</nNFSe></infNFSe></NFSe>`;
          return { status: 201, json: { chaveAcesso: chave, idDps: 'x', nfseXmlGZipB64: nacional.gz64(nfse), alertas: [] } };
        }
        if (binario && url.includes('/danfse/')) return { status: 200, buf: Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(600, 32)]) };
        if (method === 'POST' && url.endsWith(`/nfse/${chave}/eventos`)) return { status: 201, json: { eventoXmlGZipB64: 'x' } };
        return { status: 404, json: {} };
      });
      r = await req('POST', '/api/portal/notas', { documento: '11222333000181', descricao: 'Consultoria em gestão & processos', valor: '1250' });
      const idN = r.json.nota.id;
      r = await req('POST', `/api/portal/notas/${idN}/emitir`);
      assert.strictEqual(r.json.nota.status, 'emitida', JSON.stringify(r.json));
      assert.strictEqual(r.json.nota.via, 'nacional');
      assert.strictEqual(r.json.nota.chaveAcesso, chave);
      assert.strictEqual(r.json.nota.numero, '42', 'número lido do XML da NFS-e');
      assert.ok(!('nfseXml' in r.json.nota), 'XML fica em arquivo, não no banco');
      assert.match(r.json.nota.entrega.erro, /não configurado/, 'sem e-mail configurado, registra que não enviou');
      // DPS enviada: série/número configurados, assinada, digest confere com o infDPS
      const dps = nacional.desgz64(enviados[0].body.dpsXmlGZipB64);
      assert.ok(dps.includes('<nDPS>5</nDPS>') && dps.includes('<cTribNac>010701</cTribNac>') && dps.includes('<cLocEmi>3552205</cLocEmi>'));
      assert.ok(dps.includes('gestão &amp; processos'), 'texto escapado');
      const opSn = dps.match(/<opSimpNac>(\d)<\/opSimpNac>/)[1];
      if (opSn === '3') assert.ok(dps.includes('<totTrib><pTotTribSN>6.00</pTotTribSN></totTrib>') && !dps.includes('indTotTrib'), 'ME/EPP do Simples informa pTotTribSN (rejeição E0712)');
      else assert.ok(dps.includes('<totTrib><indTotTrib>0</indTotTrib></totTrib>'), `opSimpNac ${opSn} usa indTotTrib`);
      // ME/EPP sempre com pTotTribSN, na alíquota configurada
      const dpsEpp = nacional.montaDps({ numeroDps: 1, descricao: 'x', valor: 10, tomador: {} }, { cnpj: '12345678000195', fiscal: { codigoMunicipio: '3534401', codigoServico: '140101', aliquotaSN: 11.2 }, empresa: { simples: true } }).xml;
      assert.ok(dpsEpp.includes('<pTotTribSN>11.20</pTotTribSN>'));
      const inf = dps.match(/<infDPS[\s\S]*<\/infDPS>/)[0].replace('<infDPS Id=', '<infDPS xmlns="http://www.sped.fazenda.gov.br/nfse" Id=');
      assert.strictEqual(crypto.createHash('sha256').update(inf).digest('base64'), dps.match(/<DigestValue>([^<]+)</)[1]);
      const certPem = `-----BEGIN CERTIFICATE-----\n${dps.match(/<X509Certificate>([^<]+)</)[1]}\n-----END CERTIFICATE-----`;
      const signedInfo = dps.match(/<SignedInfo[\s\S]*<\/SignedInfo>/)[0];
      assert.ok(crypto.createVerify('RSA-SHA256').update(signedInfo).verify(certPem, dps.match(/<SignatureValue>([^<]+)</)[1], 'base64'), 'assinatura válida');
      // PDF por link público
      const pdfUrl = new URL(r.json.nota.pdf);
      const p = await fetch(base + pdfUrl.pathname);
      assert.strictEqual(p.status, 200);
      assert.match(p.headers.get('content-type'), /pdf/);
      assert.strictEqual((await fetch(base + '/nf/token-que-nao-existe')).status, 404);
      // Rejeição da Receita aparece como erro com a mensagem
      r = await req('POST', '/api/portal/notas', { documento: '11222333000181', descricao: 'Outro serviço prestado', valor: '10' });
      r = await req('POST', `/api/portal/notas/${r.json.nota.id}/emitir`);
      assert.strictEqual(r.json.nota.status, 'erro');
      assert.match(r.json.nota.erro, /E0014/);
      assert(!(await req('GET', '/api/portal/notas')).json.notas.some((x) => x.id === r.json.nota.id), 'recusada sai do sistema');
      assert(!(await req('GET', '/api/admin/portal/notas', null, admin)).json.notas.some((x) => x.status === 'erro'), 'fila sem recusadas');
      // Cancelamento pelo evento 101101
      assert.strictEqual((await req('POST', `/api/portal/notas/${idN}/cancelar`, { justificativa: 'curto' })).status, 400);
      r = await req('POST', `/api/portal/notas/${idN}/cancelar`, { justificativa: 'Valor informado errado na nota' });
      assert.strictEqual(r.json.nota.status, 'cancelada', JSON.stringify(r.json));
      const ev = nacional.desgz64(enviados.find((e) => e.url.endsWith('/eventos')).body.pedidoRegistroEventoXmlGZipB64);
      assert.ok(ev.includes(`Id="PRE${chave}101101"`) && ev.includes('<xDesc>Cancelamento de NFS-e</xDesc>') && ev.includes('<Signature'));
      // Sem resposta da Receita: fica processando e é retomada pela consulta da DPS
      nacional._setTransporte(async ({ url, method }) => { if (method === 'POST') throw new Error('ECONNRESET'); if (url.includes('/dps/')) return { status: 200, json: { chaveAcesso: chave } }; if (url.includes('/danfse/')) return { status: 500, buf: Buffer.alloc(0) }; return { status: 404, json: {} }; });
      r = await req('POST', '/api/portal/notas', { documento: '11222333000181', descricao: 'Serviço com queda de conexão', valor: '20' });
      r = await req('POST', `/api/portal/notas/${r.json.nota.id}/emitir`);
      assert.strictEqual(r.json.nota.status, 'processando');
      const retomada = (await req('GET', '/api/portal/notas')).json.notas.find((x) => x.id === r.json.nota.id);
      assert.strictEqual(retomada.status, 'emitida', 'retomada pela DPS');
      assert.match(retomada.pdf, /ConsultaPublica/, 'sem DANFSe, cai no link da consulta pública');
      // Já cancelada direto na Receita (E0840): o site só acerta a situação
      nacional._setTransporte(async ({ url }) => (url.endsWith('/eventos') ? { status: 400, json: { erros: [{ Codigo: 'E0840', Descricao: 'o evento de Cancelamento de NFS-e já está vinculado à NFS-e' }] } } : { status: 404, json: {} }));
      r = await req('POST', `/api/portal/notas/${retomada.id}/cancelar`, { justificativa: 'Dados incorretos da nota fiscal' });
      assert.strictEqual(r.json.nota && r.json.nota.status, 'cancelada', JSON.stringify(r.json));
      require('./portal/db').atualiza('notas', retomada.id, { status: 'emitida' }); // o resto do teste usa esta nota
      // Emissão escolhida por empresa no /admin (sem a variável geral): homologação + nota de teste
      delete process.env.NFSE_NACIONAL;
      const idMaria = (await req('GET', '/api/admin/portal/assinantes', null, admin)).json.assinantes.find((x) => x.cnpj === '12345678000195').id;
      assert.strictEqual((await req('POST', `/api/admin/portal/assinantes/${idMaria}/nota-teste`, {}, admin)).status, 409, 'só testa em homologação');
      await req('PUT', '/api/portal/fiscal', { codigoMunicipio: '3552205', codigoServico: '010701', emissao: 'producao' });
      assert.strictEqual((await req('GET', '/api/admin/portal/assinantes', null, admin)).json.assinantes.find((x) => x.id === idMaria).fiscal.emissao, undefined, 'cliente não liga a emissão sozinho');
      assert.strictEqual((await req('POST', `/api/admin/portal/assinantes/${idMaria}/fiscal`, { codigoMunicipio: '3552205', codigoServico: '010701', serieDps: 900, proximoDps: 1, emissao: 'qualquer' }, admin)).status, 400);
      r = await req('POST', `/api/admin/portal/assinantes/${idMaria}/fiscal`, { codigoMunicipio: '3552205', codigoServico: '010701', serieDps: 900, proximoDps: 1, emissao: 'homologacao' }, admin);
      assert.strictEqual(r.json.usuario.fiscal.emissao, 'homologacao');
      const urls = [];
      nacional._setTransporte(async ({ url, method, body, binario }) => {
        urls.push(url);
        if (method === 'POST') { const x = nacional.desgz64(body.dpsXmlGZipB64); assert.ok(x.includes('<tpAmb>2</tpAmb>') && x.includes('<finNFSe>0</finNFSe>') && x.includes('<serie>900</serie>')); return { status: 201, json: { chaveAcesso: chave } }; }
        if (binario) return { status: 200, buf: Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(600, 32)]) };
        return { status: 404, json: {} };
      });
      r = await req('POST', `/api/admin/portal/assinantes/${idMaria}/nota-teste`, {}, admin);
      assert.strictEqual(r.json.nota.status, 'emitida', JSON.stringify(r.json));
      assert.strictEqual(r.json.nota.ambiente, 'homologacao');
      assert.ok(urls.every((u) => u.includes('producaorestrita')), 'homologação usa a produção restrita');
      assert.ok(!(await req('GET', '/api/admin/portal/notas', null, admin)).json.notas.some((x) => x.teste), 'nota de teste não vai para a fila da equipe');
      const ut = (await req('GET', '/api/admin/portal/assinantes', null, admin)).json.assinantes.find((x) => x.id === idMaria).ultimoTeste;
      assert.strictEqual(ut.status, 'emitida');
      assert.strictEqual(ut.chaveAcesso, chave);
      assert.ok(/\/nf\//.test(ut.pdf), 'link do PDF da nota de teste no /admin');

      // Códigos de emissão a partir do CNPJ (empresa de demonstração: Campinas, padaria)
      const sv = require('./portal/servicos');
      assert.strictEqual(sv.sugereServico('3313901').codigo, '140101', 'manutenção de motores -> 14.01');
      assert.strictEqual(sv.sugereServico('8630504').codigo, '041201', 'odontologia -> 04.12');
      assert.strictEqual(sv.sugereServico('6920601').codigo, '171901', 'contabilidade -> 17.19');
      assert.strictEqual(sv.sugereServico('8211300').codigo, '170202', 'apoio administrativo -> 17.02');
      assert.strictEqual(sv.sugereServico('4520001').codigo, '140101', 'oficina de veículos -> 14.01');
      assert.ok(sv.LISTA.length > 300, 'lista oficial carregada');
      assert.ok(sv.buscaServicos('odontologia').some((s) => s.codigo === '041201'));
      r = await req('POST', `/api/admin/portal/escritorio/empresas/${idMaria}/preencher`, null, admin);
      assert.strictEqual(r.status, 200, JSON.stringify(r.json));
      assert.match(r.json.fiscal.codigoMunicipio, /^\d{7}$/, 'IBGE do município');
      assert.ok(r.json.fiscal.aliquotaSN > 0);

      // Cadastro de clientes (tomadores) da empresa no painel do escritório
      const baseCli = `/api/admin/portal/escritorio/empresas/${idMaria}/clientes`;
      r = await req('GET', baseCli, null, admin);
      assert.ok(r.json.clientes.some((c) => c.documento === '11222333000181' && !c.salvo && c.notas.quantidade >= 1), 'quem já recebeu nota aparece como "das notas"');
      assert.strictEqual((await req('POST', baseCli, { documento: '123' }, admin)).status, 400);
      r = await req('POST', baseCli, { documento: '11.222.333/0001-81', email: 'fin@padaria.com', valorPadrao: '1.250,00', descricaoPadrao: 'Consultoria mensal' }, admin);
      assert.strictEqual(r.status, 200, JSON.stringify(r.json));
      assert.ok(r.json.cliente.nome, 'nome vem da Receita');
      assert.strictEqual(r.json.cliente.valorPadrao, 1250);
      assert.strictEqual((await req('POST', baseCli, { documento: '11222333000181' }, admin)).status, 409, 'sem duplicar');
      const idCliT = r.json.cliente.id;
      r = await req('PUT', `${baseCli}/${idCliT}`, { nome: 'Padaria (financeiro)', email: 'contas@padaria.com' }, admin);
      assert.strictEqual(r.json.cliente.email, 'contas@padaria.com');
      r = await req('GET', baseCli, null, admin);
      assert.strictEqual(r.json.clientes.filter((c) => c.documento === '11222333000181').length, 1, 'cadastrado substitui o "das notas"');
      // Emitir pelo escritório salvando um cliente novo
      r = await req('POST', `/api/admin/portal/escritorio/empresas/${idMaria}/notas`, { documento: '12345678909', nome: 'João Cliente', descricao: 'Serviço avulso', valor: '50', salvarCliente: true }, admin);
      assert.strictEqual(r.json.nota.status, 'rascunho');
      assert.ok((await req('GET', baseCli, null, admin)).json.clientes.some((c) => c.documento === '12345678909' && c.salvo));
      await req('DELETE', `/api/admin/portal/escritorio/empresas/${idMaria}/notas/${r.json.nota.id}`, null, admin);
      await req('DELETE', `${baseCli}/${idCliT}`, null, admin);
      assert.ok(!(await req('GET', baseCli, null, admin)).json.clientes.some((c) => c.id === idCliT));

      // Obra: código de construção exige o endereço da obra (rejeição E0370 da Receita)
      const obraUtil = require('./portal/obra');
      obraUtil._setBusca(async (cep) => (cep === '18035000' ? { logradouro: 'Avenida Teste', bairro: 'Centro', localidade: 'Sorocaba', uf: 'SP', ibge: '3552205' } : { erro: true }));
      const fiscalAntes = (await req('GET', `/api/admin/portal/escritorio/empresas/${idMaria}`, null, admin)).json.empresa.fiscal;
      await req('POST', `/api/admin/portal/assinantes/${idMaria}/fiscal`, { ...fiscalAntes, codigoServico: '070202' }, admin);
      assert.strictEqual((await req('GET', `/api/admin/portal/escritorio/empresas/${idMaria}`, null, admin)).json.empresa.exigeObra, true);
      const notaObra = (obra) => req('POST', `/api/admin/portal/escritorio/empresas/${idMaria}/notas`, { documento: '12345678909', nome: 'João', descricao: 'Reforma elétrica', valor: '900', obra }, admin);
      assert.strictEqual((await notaObra()).status, 400, 'sem obra não cria');
      assert.strictEqual((await notaObra({ cep: '18035-000' })).status, 400, 'falta o número');
      assert.match((await notaObra({ cep: '99999-999', numero: '10' })).json.erro, /CEP/);
      r = await notaObra({ cep: '18035-000', numero: '120', complemento: 'Galpão 2' });
      assert.strictEqual(r.status, 200, JSON.stringify(r.json));
      assert.deepStrictEqual([r.json.nota.obra.logradouro, r.json.nota.obra.codigoMunicipio, r.json.nota.obra.numero], ['Avenida Teste', '3552205', '120']);
      assert.strictEqual((await req('GET', '/api/admin/portal/escritorio/cep/18035000', null, admin)).json.municipio, 'Sorocaba');
      const nacionalT = require('./portal/nfse-nacional');
      const prest = { cnpj: '12345678000195', fiscal: { ...fiscalAntes, codigoServico: '070202', codigoMunicipio: '3550308' }, empresa: { simples: true } };
      assert.throws(() => nacionalT.montaDps({ descricao: 'x', valor: 10, numeroDps: 1, tomador: { cpf: '12345678909', nome: 'J' } }, prest), /obra/);
      const xmlObra = nacionalT.montaDps({ ...r.json.nota, numeroDps: 7 }, prest).xml;
      assert.match(xmlObra, /<cLocPrestacao>3552205<\/cLocPrestacao>/, 'ISS no município da obra');
      assert.match(xmlObra, /<\/cServ><obra><end><CEP>18035000<\/CEP><xLgr>Avenida Teste<\/xLgr><nro>120<\/nro><xCpl>Galpão 2<\/xCpl><xBairro>Centro<\/xBairro><\/end><\/obra><\/serv>/);
      r = await notaObra({ cep: '18035-000', numero: 'S/N', cno: '123456789012' });
      assert.match(nacionalT.montaDps({ ...r.json.nota, numeroDps: 8 }, prest).xml, /<obra><cObra>123456789012<\/cObra><\/obra>/);
      for (const n of (await req('GET', `/api/admin/portal/escritorio/empresas/${idMaria}`, null, admin)).json.notas) if (n.obra && n.status === 'rascunho') await req('DELETE', `/api/admin/portal/escritorio/empresas/${idMaria}/notas/${n.id}`, null, admin);
      await req('POST', `/api/admin/portal/assinantes/${idMaria}/fiscal`, fiscalAntes, admin);
      console.log('ok obra');

      // Endereço do tomador: CNPJ vem do cadastro da Receita; CPF pelo CEP digitado
      r = await req('POST', `/api/admin/portal/escritorio/empresas/${idMaria}/notas`, { documento: '11222333000181', descricao: 'Consultoria', valor: '100' }, admin);
      assert.deepStrictEqual(r.json.nota.tomador.endereco, { cep: '13010000', logradouro: 'RUA DAS PADARIAS', numero: '100', bairro: 'CENTRO', codigoMunicipio: '3509502' });
      const xmlToma = nacionalT.montaDps({ ...r.json.nota, numeroDps: 9 }, { ...prest, fiscal: fiscalAntes }).xml;
      assert.match(xmlToma, /<xNome>PADARIA PAO QUENTE LTDA<\/xNome><end><endNac><cMun>3509502<\/cMun><CEP>13010000<\/CEP><\/endNac><xLgr>RUA DAS PADARIAS<\/xLgr><nro>100<\/nro><xBairro>CENTRO<\/xBairro><\/end><fone>1932320000<\/fone><\/toma>/);
      await req('DELETE', `/api/admin/portal/escritorio/empresas/${idMaria}/notas/${r.json.nota.id}`, null, admin);
      r = await req('POST', `/api/admin/portal/escritorio/empresas/${idMaria}/notas`, { documento: '12345678909', nome: 'Ana', descricao: 'Aula', valor: '80', endereco: { cep: '18035-000', numero: '45' } }, admin);
      assert.strictEqual(r.json.nota.tomador.endereco.logradouro, 'Avenida Teste');
      assert.strictEqual(r.json.nota.tomador.municipio, 'Sorocaba');
      await req('DELETE', `/api/admin/portal/escritorio/empresas/${idMaria}/notas/${r.json.nota.id}`, null, admin);
      assert.strictEqual((await req('POST', `/api/admin/portal/escritorio/empresas/${idMaria}/notas`, { documento: '12345678909', nome: 'Ana', descricao: 'Aula', valor: '80', endereco: { cep: '99999-999' } }, admin)).status, 400, 'CEP que não existe');
      r = await req('POST', `/api/admin/portal/escritorio/empresas/${idMaria}/notas`, { documento: '12345678909', nome: 'Ana', descricao: 'Aula', valor: '80' }, admin);
      assert.strictEqual(r.json.nota.tomador.endereco, undefined, 'CPF sem endereço continua valendo');
      assert.doesNotMatch(nacionalT.montaDps({ ...r.json.nota, numeroDps: 10 }, { ...prest, fiscal: fiscalAntes }).xml, /<toma>.*<end>/);
      await req('DELETE', `/api/admin/portal/escritorio/empresas/${idMaria}/notas/${r.json.nota.id}`, null, admin);
      console.log('ok endereço do tomador');

      // Não optante do Simples: % aproximado dos tributos (rejeição E0713 com indTotTrib/pTotTribSN)
      const notaNO = { descricao: 'x', valor: 10, numeroDps: 11, tomador: { cpf: '12345678909', nome: 'J' } };
      const xmlNO = nacionalT.montaDps(notaNO, { ...prest, fiscal: fiscalAntes, empresa: { simples: false } }).xml;
      assert.match(xmlNO, /<totTrib><pTotTrib><pTotTribFed>11\.33<\/pTotTribFed><pTotTribEst>0\.00<\/pTotTribEst><pTotTribMun>5\.00<\/pTotTribMun><\/pTotTrib><\/totTrib>/);
      assert.doesNotMatch(xmlNO, /indTotTrib|pTotTribSN/);
      assert.match(nacionalT.montaDps(notaNO, { ...prest, fiscal: { ...fiscalAntes, pTribFed: 13.65, pTribMun: 2 }, empresa: { simples: false } }).xml, /<pTotTribFed>13\.65<\/pTotTribFed><pTotTribEst>0\.00<\/pTotTribEst><pTotTribMun>2\.00<\/pTotTribMun>/);
      assert.match(nacionalT.montaDps(notaNO, { ...prest, fiscal: fiscalAntes, empresa: { simples: true } }).xml, /<pTotTribSN>/);
      assert.match(nacionalT.montaDps(notaNO, { ...prest, fiscal: fiscalAntes, empresa: { mei: true } }).xml, /<indTotTrib>0<\/indTotTrib>/);
      assert.strictEqual((await req('POST', `/api/admin/portal/assinantes/${idMaria}/fiscal`, { ...fiscalAntes, pTribFed: '11,33', pTribMun: '3' }, admin)).json.usuario.fiscal.pTribMun, 3);
      assert.strictEqual((await req('POST', `/api/admin/portal/assinantes/${idMaria}/fiscal`, { ...fiscalAntes, pTribFed: '150' }, admin)).status, 400);
      console.log('ok não optante');

      // Reforma tributária: grupo IBS/CBS no fim da DPS (fora do Simples já; Simples só em 2027)
      assert.strictEqual(require('./portal/servicos').indOpServico('010701'), '050101', 'cIndOp da tabela oficial (Anexo VIII)');
      assert.match(xmlNO, /<\/valores><IBSCBS><finNFSe>0<\/finNFSe><cIndOp>050101<\/cIndOp><indDest>0<\/indDest><valores><trib><gIBSCBS><CST>000<\/CST><cClassTrib>000001<\/cClassTrib><\/gIBSCBS><\/trib><\/valores><\/IBSCBS><\/infDPS>/);
      const xmlSN = nacionalT.montaDps(notaNO, { ...prest, fiscal: fiscalAntes, empresa: { simples: true } }, { agora: new Date('2026-11-18T15:00:00Z') }).xml;
      assert.doesNotMatch(xmlSN, /IBSCBS/, 'Simples em 2026 ainda não manda');
      const nbs0107 = require('./portal/servicos').nbsPadrao('010701');
      assert.ok(/^\d{9}$/.test(nbs0107), 'tabela oficial tem NBS para 01.07');
      assert.match(xmlNO, new RegExp(`<cNBS>${nbs0107}</cNBS>`), 'NBS obrigatório com IBS/CBS (E0322)');
      assert.doesNotMatch(xmlSN, /<cNBS>/, 'sem IBS/CBS não precisa de NBS');
      assert.match(nacionalT.montaDps(notaNO, { ...prest, fiscal: { ...fiscalAntes, codigoNbs: '115021000', cClassTrib: '200046', cstIbsCbs: '200' }, empresa: { simples: false } }).xml, /<cNBS>115021000<\/cNBS>[\s\S]*<CST>200<\/CST><cClassTrib>200046<\/cClassTrib>/);
      r = await req('GET', '/api/admin/portal/escritorio/rtc/070401', null, admin);
      assert.deepStrictEqual([r.json.indOp, r.json.cClassTribSugerido, r.json.nbs[0].codigo], ['020201', '200046', '101031000']);
      r = await req('POST', `/api/admin/portal/assinantes/${idMaria}/fiscal`, { ...fiscalAntes, codigoNbs: '1.1502.10.00', cClassTrib: '200046' }, admin);
      assert.deepStrictEqual([r.json.usuario.fiscal.codigoNbs, r.json.usuario.fiscal.cClassTrib, r.json.usuario.fiscal.cstIbsCbs], ['115021000', '200046', '200']);
      r = await req('POST', `/api/admin/portal/assinantes/${idMaria}/fiscal`, { ...fiscalAntes, codigoNbs: '', cClassTrib: '000001' }, admin);
      assert.deepStrictEqual([r.json.usuario.fiscal.codigoNbs, r.json.usuario.fiscal.cClassTrib], [undefined, undefined]);
      assert.match(nacionalT.montaDps(notaNO, { ...prest, fiscal: fiscalAntes, empresa: { simples: true } }, { agora: new Date('2027-01-05T15:00:00Z') }).xml, /<IBSCBS>/, 'Simples a partir de 2027');
      assert.match(nacionalT.montaDps(notaNO, { ...prest, fiscal: { ...fiscalAntes, ibscbs: 'sempre' }, empresa: { simples: true } }).xml, /<IBSCBS>/);
      assert.doesNotMatch(nacionalT.montaDps(notaNO, { ...prest, fiscal: { ...fiscalAntes, ibscbs: 'nunca' }, empresa: { simples: false } }).xml, /IBSCBS/);
      assert.match(nacionalT.montaDps({ ...notaNO, obra: { cep: '18035000', logradouro: 'R', numero: '1', bairro: 'B', codigoMunicipio: '3552205' } }, { ...prest, fiscal: { ...fiscalAntes, codigoServico: '070202' }, empresa: { simples: false } }).xml, /<cIndOp>020201<\/cIndOp>/, 'obra: local do imóvel');
      assert.match(nacionalT.montaDps(notaNO, { ...prest, fiscal: { ...fiscalAntes, codigoServico: '140101' }, empresa: { simples: false } }).xml, /<cIndOp>050101<\/cIndOp>/);
      const xmlHom = nacionalT.montaDps(notaNO, { ...prest, fiscal: fiscalAntes, empresa: { simples: false } }, { ambiente: 2 }).xml;
      assert.strictEqual((xmlHom.match(/<finNFSe>/g) || []).length, 1, 'na homologação só a finNFSe de fora');
      assert.match(xmlHom, /<tpEmit>1<\/tpEmit><finNFSe>0<\/finNFSe><cLocEmi>/);
      assert.match(xmlHom, /<trib><CST>000<\/CST><cClassTrib>000001<\/cClassTrib><\/trib>/, 'piloto sem gIBSCBS');
      assert.strictEqual((await req('POST', `/api/admin/portal/assinantes/${idMaria}/fiscal`, { ...fiscalAntes, ibscbs: 'talvez' }, admin)).status, 400);
      r = await req('POST', `/api/admin/portal/assinantes/${idMaria}/fiscal`, { ...fiscalAntes, ibscbs: 'sempre', cIndOp: '030101' }, admin);
      assert.deepStrictEqual([r.json.usuario.fiscal.ibscbs, r.json.usuario.fiscal.cIndOp], ['sempre', '030101']);
      await req('POST', `/api/admin/portal/assinantes/${idMaria}/fiscal`, { ...fiscalAntes, ibscbs: 'auto', cIndOp: '' }, admin);
      console.log('ok IBS/CBS');

      // Vendas: NF-e e NFC-e pela Focus (simulada)
      {
        const vendasT = require('./portal/vendas');
        const bv = `/api/admin/portal/escritorio/empresas/${idMaria}`;
        assert.strictEqual((await req('POST', `${bv}/produtos`, { descricao: 'Pastilha de freio', ncm: '123', valor: '50' }, admin)).status, 400, 'NCM com 8 dígitos');
        r = await req('POST', `${bv}/produtos`, { descricao: 'Pastilha de freio', codigo: 'PF01', ncm: '8708.30.90', valor: '89,90', pisCst: '04' }, admin);
        assert.strictEqual(r.status, 200, JSON.stringify(r.json));
        const idProd = r.json.produto.id;
        assert.strictEqual((await req('POST', `${bv}/vendas`, { modelo: 'nfce', itens: [{ produtoId: idProd, quantidade: 1 }] }, admin)).status, 409, 'sem token da Focus');
        process.env.FOCUS_NFE_TOKEN = 'tok-focus';
        const envFocus = [];
        vendasT._setTransporte(async (url, o) => {
          envFocus.push({ url, metodo: o.method, corpo: o.body ? JSON.parse(o.body) : null });
          if (o.method === 'POST' && url.includes('/v2/nfce')) return { status: 201, json: { status: 'autorizado', numero: '12', serie: '1', chave_nfe: '3526', caminho_danfe: '/notas_fiscais_consumidor/x.html', caminho_xml_nota_fiscal: '/arquivos/x.xml', qrcode_url: 'http://sefaz/qr' } };
          if (o.method === 'POST' && url.includes('/v2/nfe') && JSON.parse(o.body).items[0].quantidade_comercial === 9) return { status: 202, json: { status: 'processando_autorizacao' } };
          if (o.method === 'POST' && url.includes('/v2/nfe')) return { status: 202, json: { status: 'processando_autorizacao' } };
          if (o.method === 'GET' && url.includes('/v2/nfe/')) return { status: 200, json: envFocus.some((x) => x.corpo && x.corpo.items && x.corpo.items[0].quantidade_comercial === 9) && url.endsWith(envFocus.filter((x) => x.metodo === 'POST').slice(-1)[0].url.split('ref=')[1]) ? { status: 'erro_autorizacao', mensagem_sefaz: 'Rejeição 778: NCM inexistente' } : { status: 'autorizado', numero: '5', serie: '1', caminho_danfe: '/arquivos/123/DANFEs/d.pdf', caminho_xml_nota_fiscal: '/arquivos/123/d.xml' } };
          if (o.method === 'DELETE') return { status: 200, json: { status: 'cancelado' } };
          return { status: 404, json: { mensagem: 'não achei' } };
        });
        // Cupom (NFC-e): síncrono, consumidor sem CPF
        r = await req('POST', `${bv}/vendas`, { modelo: 'nfce', itens: [{ produtoId: idProd, quantidade: 2 }], pagamento: '17' }, admin);
        assert.strictEqual(r.status, 200, JSON.stringify(r.json));
        assert.deepStrictEqual([r.json.venda.status, r.json.venda.numero, r.json.venda.total], ['emitida', '12', 179.8]);
        assert.ok(r.json.venda.danfe.startsWith('https://homologacao.focusnfe.com.br/notas_fiscais_consumidor/'), 'começa em homologação, link completo');
        const cNfce = envFocus[0].corpo;
        assert.deepStrictEqual([cNfce.cnpj_emitente, cNfce.items[0].icms_situacao_tributaria, cNfce.items[0].pis_situacao_tributaria, cNfce.items[0].codigo_ncm, cNfce.formas_pagamento[0]], ['12345678000195', '102', '04', '87083090', { forma_pagamento: '17', valor_pagamento: 179.8 }]);
        assert.ok(!('cpf_destinatario' in cNfce));
        // NF-e para empresa de outro estado: CFOP 6102 e local_destino 2; assíncrona, sai na consulta
        r = await req('POST', `${bv}/vendas?espera=0`, { modelo: 'nfe', itens: [{ produtoId: idProd, quantidade: 1, valor: '100,00' }], destinatario: { documento: '11222333000181' } }, admin);
        assert.strictEqual(r.status, 200, JSON.stringify(r.json));
        assert.deepStrictEqual([r.json.venda.status, r.json.venda.numero], ['emitida', '5']);
        const cNfe = envFocus.find((x) => x.metodo === 'POST' && x.url.includes('/v2/nfe?')).corpo;
        assert.deepStrictEqual([cNfe.items[0].cfop, cNfe.local_destino, cNfe.uf_destinatario, cNfe.cnpj_destinatario, cNfe.consumidor_final], ['6102', 2, 'SP', '11222333000181', 1]);
        const idVendaNfe = r.json.venda.id;
        assert.strictEqual((await req('POST', `${bv}/vendas`, { modelo: 'nfe', itens: [{ produtoId: idProd, quantidade: 1 }] }, admin)).status, 400, 'NF-e exige cliente');
        // Recusa da SEFAZ: não fica guardada
        r = await req('POST', `${bv}/vendas?espera=0`, { modelo: 'nfe', itens: [{ produtoId: idProd, quantidade: 9 }], destinatario: { documento: '11222333000181' } }, admin);
        assert.strictEqual(r.status, 400);
        assert.match(r.json.erro, /NCM inexistente/);
        r = await req('GET', `${bv}/vendas`, null, admin);
        assert.strictEqual(r.json.vendas.length, 2, 'recusada não fica na lista');
        assert.strictEqual((await req('POST', `${bv}/vendas/${idVendaNfe}/cancelar`, { justificativa: 'curto' }, admin)).status, 400);
        assert.strictEqual((await req('POST', `${bv}/vendas/${idVendaNfe}/cancelar`, { justificativa: 'Venda desfeita a pedido do cliente' }, admin)).json.venda.status, 'cancelada');
        assert.strictEqual((await req('POST', `${bv}/vendas/ambiente`, { ambiente: 'producao' }, admin)).json.ambiente, 'producao');
        await req('POST', `${bv}/vendas/ambiente`, { ambiente: 'homologacao' }, admin);
        // Venda rápida: digita o produto, o sistema sugere o NCM e cria o produto na hora
        r = await req('GET', `${bv}/produtos/sugestoes?q=pastilha`, null, admin);
        assert.strictEqual(r.json.sugestoes[0].tipo, 'meu', 'produto da empresa vem primeiro');
        assert.ok(r.json.sugestoes.some((s) => s.tipo === 'ncm' && s.ncm === '68138190'), 'sugere o NCM de pastilha');
        r = await req('GET', '/api/portal/produtos/sugestoes?q=' + encodeURIComponent('óleo 10w30'));
        const sOleo = r.json.sugestoes.find((s) => s.ncm === '27101932');
        assert.ok(sOleo, JSON.stringify(r.json));
        assert.deepStrictEqual([sOleo.sugestao.csosn, sOleo.sugestao.cfop, sOleo.sugestao.pisCst], ['102', '5102', '04'], 'óleo fora de SP: monofásico, sem ST');
        const spOleo = require('./portal/ncm').sugestaoFiscal('27101932', { uf: 'SP' });
        assert.deepStrictEqual([spOleo.csosn, spOleo.cfop, spOleo.pisCst], ['500', '5405', '04'], 'óleo em SP: ST e monofásico');
        assert.strictEqual((await req('POST', '/api/portal/vendas', { modelo: 'nfce', itens: [{ descricao: 'Óleo 10W30 moto', valor: '38,50' }] })).status, 400, 'sem o tipo (NCM)');
        assert.strictEqual((await req('POST', '/api/portal/vendas', { modelo: 'nfce', itens: [{ descricao: 'Óleo 10W30 moto', ncm: '27101932' }] })).status, 400, 'sem valor');
        const antes = envFocus.length;
        r = await req('POST', '/api/portal/vendas?espera=0', { modelo: 'nfce', itens: [{ descricao: 'Óleo 10W30 moto', ncm: '27101932', quantidade: '2', valor: '38,50' }], pagamento: '01' });
        assert.strictEqual(r.status, 200, JSON.stringify(r.json));
        assert.deepStrictEqual([r.json.venda.status, r.json.venda.total, r.json.venda.pedidoPor], ['emitida', 77, 'Cliente']);
        const itOleo = envFocus[antes].corpo.items[0];
        assert.deepStrictEqual([itOleo.codigo_ncm, itOleo.cfop, itOleo.icms_situacao_tributaria, itOleo.pis_situacao_tributaria], ['27101932', '5102', '102', '04']);
        r = await req('GET', '/api/portal/vendas');
        const pOleo = r.json.produtos.find((p) => p.descricao === 'Óleo 10W30 moto');
        assert.deepStrictEqual([pOleo.conferir, pOleo.valor], [true, 38.5], 'produto novo fica para conferir, com o preço');
        assert.ok(r.json.vendas.some((v) => v.total === 77));
        await req('POST', '/api/portal/vendas?espera=0', { modelo: 'nfce', itens: [{ descricao: 'óleo 10w30 MOTO', ncm: '27101932', valor: '40' }] });
        assert.strictEqual((await req('GET', '/api/portal/vendas')).json.produtos.filter((p) => /10w30/i.test(p.descricao)).length, 1, 'não duplica o produto');
        r = await req('PUT', `${bv}/produtos/${pOleo.id}`, { ...pOleo, valor: '38,50' }, admin);
        assert.strictEqual(r.json.produto.conferir, false, 'escritório conferiu');
        console.log('ok venda rápida');
        // Impressão do cupom na térmica: página do nosso domínio com o DANFE oficial da Focus, 80/58 mm
        {
          const vImp = (await req('GET', '/api/portal/vendas')).json.vendas.find((x) => x.status === 'emitida' && x.modelo === 'nfce' && x.danfe);
          assert.ok(vImp, 'há cupom emitido para imprimir');
          const buscados = [];
          vendasT._setBuscaHtml(async (url) => { buscados.push(url); return '<html><head><title>DANFE</title></head><body><img src="qrcode.png"><script>alert(1)</script></body></html>'; });
          const pega = async (url, extra = {}) => { const x = await fetch(base + url, { headers: { cookie, ...extra } }); return { status: x.status, csp: x.headers.get('content-security-policy') || '', tipo: x.headers.get('content-type') || '', html: await x.text() }; };
          let p = await pega(`/api/portal/vendas/${vImp.id}/imprimir`);
          assert.strictEqual(p.status, 200, p.html);
          assert.match(p.tipo, /text\/html/);
          assert.strictEqual(buscados[0], vImp.danfe, 'busca o DANFE oficial');
          assert.ok(p.html.includes('<base href="https://homologacao.focusnfe.com.br/">'), 'imagens do DANFE continuam vindo da Focus');
          assert.match(p.html, /@page \{ size: 80mm auto/);
          assert.match(p.html, /window\.print\(\)/);
          const nonce = (p.csp.match(/'nonce-([^']+)'/) || [])[1];
          assert.ok(nonce && p.html.includes(`<script nonce="${nonce}">`), 'só o nosso script tem permissão');
          assert.ok(!/script-src[^;]*unsafe-inline/.test(p.csp), 'scripts da página de fora ficam bloqueados');
          p = await pega(`/api/portal/vendas/${vImp.id}/imprimir?largura=58`);
          assert.match(p.html, /@page \{ size: 58mm auto/);
          assert.strictEqual((await pega('/api/portal/vendas/nao-existe/imprimir')).status, 404);
          p = await pega(`/api/admin/portal/escritorio/empresas/${idMaria}/vendas/${vImp.id}/imprimir`, admin);
          assert.strictEqual(p.status, 200, 'painel do escritório também imprime');
          // Link que não é da Focus nunca é buscado
          require('./portal/db').atualiza('vendas', vImp.id, { danfe: 'http://169.254.169.254/latest' });
          assert.strictEqual((await pega(`/api/portal/vendas/${vImp.id}/imprimir`)).status, 502);
          assert.strictEqual(buscados.length, 3, 'não buscou o link de fora');
          require('./portal/db').atualiza('vendas', vImp.id, { danfe: vImp.danfe });
          vendasT._setBuscaHtml(null);
          console.log('ok impressão do cupom');
        }
        // Remessa para conserto (CFOP 5915/6915): itens da NF de compra, sem cobrança, com NF referenciada e transporte
        {
          const chaveCompra = '42261178658846000291550010000141571721486307';
          const remBase = {
            operacao: 'conserto', referenciada: chaveCompra, destinatario: { documento: '11222333000181', ie: '258365595' },
            itens: [{ codigo: 'Z7020.31117', descricao: 'SANDALIA FEMININA', ncm: '64029990', unidade: 'PAR', quantidade: '1', valor: '85,62' }],
            transporte: { modalidade: '1', cnpj: '88.380.498/0002-97', nome: 'RAPIDO LABARCA TRANS. LTDA', ie: '206058971117', uf: 'SP', volumes: { quantidade: '1', especie: 'CAIXA', pesoBruto: '2,5', pesoLiquido: '1,8' } },
            informacoes: 'Defeito no solado.',
          };
          const prodAntes = (await req('GET', `${bv}/vendas`, null, admin)).json.produtos.length;
          assert.strictEqual((await req('POST', `${bv}/vendas`, { ...remBase, referenciada: '123' }, admin)).status, 400, 'exige a chave da NF de compra');
          assert.strictEqual((await req('POST', `${bv}/vendas`, { ...remBase, destinatario: { documento: '11222333000181' } }, admin)).status, 400, 'exige a IE de quem vendeu');
          assert.strictEqual((await req('POST', `${bv}/vendas`, { ...remBase, itens: [{ ...remBase.itens[0], valor: '' }] }, admin)).status, 400, 'exige o valor da compra');
          const envRem = [];
          vendasT._setTransporte(async (url, o) => {
            envRem.push({ url, metodo: o.method, corpo: o.body ? JSON.parse(o.body) : null });
            if (o.method === 'POST') return { status: 202, json: { status: 'processando_autorizacao' } };
            return { status: 200, json: { status: 'autorizado', numero: '7', serie: '1', caminho_danfe: '/arquivos/r.pdf' } };
          });
          r = await req('POST', `${bv}/vendas?espera=0`, remBase, admin);
          assert.strictEqual(r.status, 200, JSON.stringify(r.json));
          assert.deepStrictEqual([r.json.venda.status, r.json.venda.operacao, r.json.venda.total], ['emitida', 'conserto', 85.62]);
          const cr = envRem.find((x) => x.metodo === 'POST' && x.url.includes('/v2/nfe?')).corpo;
          assert.strictEqual(cr.natureza_operacao, 'Remessa de mercadoria ou bem para conserto ou reparo');
          assert.deepStrictEqual([cr.items[0].cfop, cr.items[0].icms_situacao_tributaria, cr.items[0].codigo_produto, cr.items[0].unidade_comercial, cr.items[0].valor_unitario_comercial], ['6915', '400', 'Z7020.31117', 'PAR', 85.62], 'outro estado: 6915');
          assert.deepStrictEqual(cr.notas_referenciadas, [{ chave_nfe: chaveCompra }]);
          assert.deepStrictEqual(cr.formas_pagamento, [{ forma_pagamento: '90', valor_pagamento: 0 }], 'sem cobrança');
          assert.deepStrictEqual([cr.modalidade_frete, cr.consumidor_final, cr.indicador_inscricao_estadual_destinatario, cr.inscricao_estadual_destinatario], [1, 0, 1, '258365595']);
          assert.deepStrictEqual([cr.cnpj_transportador, cr.inscricao_estadual_transportador, cr.uf_transportador], ['88380498000297', '206058971117', 'SP']);
          assert.deepStrictEqual(cr.volumes, [{ quantidade: 1, especie: 'CAIXA', peso_bruto: 2.5, peso_liquido: 1.8 }]);
          assert.strictEqual(cr.informacoes_adicionais_contribuinte, 'Defeito no solado.');
          assert.strictEqual((await req('GET', `${bv}/vendas`, null, admin)).json.produtos.length, prodAntes, 'itens da remessa não viram produto');
          console.log('ok remessa para conserto');
          // Frete cobrado na NF-e de venda: entra no total, rateado nos itens, não vira produto
          {
            const antesFrete = envRem.length;
            const qtdProd = (await req('GET', `${bv}/vendas`, null, admin)).json.produtos.length;
            r = await req('POST', `${bv}/vendas?espera=0`, { modelo: 'nfe', itens: [{ produtoId: idProd, quantidade: 2, valor: '100,00' }, { produtoId: idProd, quantidade: 1, valor: '50' }], frete: '180,00', pagamento: '17', destinatario: { documento: '11222333000181' } }, admin);
            assert.strictEqual(r.status, 200, JSON.stringify(r.json));
            assert.deepStrictEqual([r.json.venda.total, r.json.venda.frete], [430, 180]);
            const cf = envRem.slice(antesFrete).find((x) => x.metodo === 'POST').corpo;
            assert.deepStrictEqual([cf.valor_produtos, cf.valor_frete, cf.valor_total, cf.modalidade_frete], [250, 180, 430, 0]);
            assert.deepStrictEqual(cf.items.map((i) => i.valor_frete), [144, 36], 'rateio proporcional ao valor de cada item');
            assert.deepStrictEqual(cf.formas_pagamento, [{ forma_pagamento: '17', valor_pagamento: 430 }]);
            assert.strictEqual((await req('GET', `${bv}/vendas`, null, admin)).json.produtos.length, qtdProd, 'frete não vira produto');
            console.log('ok frete na NF-e');
            // DAS: vendas de produção entram como mercadorias; teste, cancelada e remessa para conserto não
            {
              const apu = require('./portal/apuracao');
              const dbA = require('./portal/db');
              const uM = dbA.acha('usuarios', (x) => x.id === idMaria);
              const compAgora = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 7);
              const antesApu = (apu.receitas(uM)[compAgora] || { mercadorias: 0 }).mercadorias;
              const extras = [
                dbA.insere('vendas', { usuarioId: idMaria, modelo: 'nfe', ambiente: 'producao', status: 'emitida', total: 1000, chave: 'NFe35261100000000000000550020000000991000000001' }),
                dbA.insere('vendas', { usuarioId: idMaria, modelo: 'nfce', ambiente: 'producao', status: 'emitida', total: 50.5 }),
                dbA.insere('vendas', { usuarioId: idMaria, modelo: 'nfe', ambiente: 'producao', status: 'cancelada', total: 700 }),
                dbA.insere('vendas', { usuarioId: idMaria, modelo: 'nfe', ambiente: 'homologacao', status: 'emitida', total: 300 }),
                dbA.insere('vendas', { usuarioId: idMaria, modelo: 'nfe', ambiente: 'producao', status: 'emitida', operacao: 'conserto', total: 2003.94 }),
              ];
              const depoisApu = apu.receitas(uM)[compAgora].mercadorias;
              assert.strictEqual(Math.round((depoisApu - antesApu) * 100) / 100, 1050.5, 'só NF-e e cupom de produção, não cancelados, sem remessa');
              for (const x of extras) dbA.remove('vendas', (v) => v.id === x.id);
              console.log('ok DAS soma as vendas');
            }
          }
        }
        // Cupom fiscal: cadastro da empresa na Focus pelo painel e emissão com o token dela
        {
          const chamadas = [];
          vendasT._setTransporte(async (url, o) => {
            chamadas.push({ url, metodo: o.method, auth: o.headers.Authorization, corpo: o.body ? JSON.parse(o.body) : null });
            if (url === 'https://api.focusnfe.com.br/v2/empresas' && o.method === 'POST') return { status: 201, json: { id: 77, token_producao: 'tk-prod-maria', token_homologacao: 'tk-hom-maria', certificado_valido_ate: '2027-05-01T10:00:00-03:00' } };
            if (url === 'https://api.focusnfe.com.br/v2/empresas/77' && o.method === 'PUT') return { status: 200, json: { id: 77, token_producao: '', token_homologacao: '' } };
            if (url.includes('/v2/nfce')) return { status: 201, json: { status: 'autorizado', numero: '13', serie: '1' } };
            return { status: 404, json: {} };
          });
          r = await req('GET', '/api/admin/portal/escritorio/cupom', null, admin);
          assert.strictEqual(r.json.focus, true);
          assert.strictEqual(r.json.empresas.find((x) => x.id === idMaria).focus.configurada, false);
          const bf = `${bv}/focus`;
          assert.strictEqual((await req('POST', bf, { cscHomologacao: 'CSC-TESTE', idTokenHomologacao: '1', enviarCertificado: true }, admin)).status, 400, 'sem IE');
          assert.strictEqual((await req('POST', bf, { ie: '123456789110', cscHomologacao: 'CSC-TESTE', idTokenHomologacao: '1' }, admin)).status, 400, 'primeira vez exige certificado');
          r = await req('POST', bf, { ie: '123.456.789.110', cscHomologacao: 'CSC-TESTE', idTokenHomologacao: '1', enviarCertificado: true }, admin);
          assert.strictEqual(r.status, 400, 'sem rua no cadastro: recusa antes de mandar');
          assert.match(r.json.erro, /endereço da empresa está incompleto/);
          { const dbT = require('./portal/db'); const um = dbT.acha('usuarios', (x) => x.id === idMaria); dbT.atualiza('usuarios', idMaria, { empresa: { ...um.empresa, endereco: { ...(um.empresa.endereco || {}), logradouro: 'Rua das Flores', numero: '10', bairro: 'Centro', cep: '01001000' } } }); }
          r = await req('POST', bf, { ie: '123.456.789.110', cscHomologacao: 'CSC-TESTE', idTokenHomologacao: '1', enviarCertificado: true }, admin);
          assert.strictEqual(r.status, 200, JSON.stringify(r.json));
          assert.deepStrictEqual([r.json.focus.configurada, r.json.focus.homologacao, r.json.focus.producao, r.json.focus.ie], [true, true, false, '123456789110']);
          assert.ok(!/tk-|CSC-TESTE/.test(JSON.stringify(r.json)), 'tokens e CSC não voltam para a tela');
          const cad = chamadas[0];
          assert.strictEqual(cad.auth, `Basic ${Buffer.from('tok-focus:').toString('base64')}`, 'cadastro com o token master');
          assert.deepStrictEqual([cad.corpo.cnpj, cad.corpo.inscricao_estadual, cad.corpo.regime_tributario, cad.corpo.habilita_nfce, cad.corpo.csc_nfce_homologacao, cad.corpo.id_token_nfce_homologacao], ['12345678000195', 123456789110, 4, true, 'CSC-TESTE', 1], 'MEI = regime 4');
          assert.ok(cad.corpo.arquivo_certificado_base64 && cad.corpo.senha_certificado, 'manda o A1');
          assert.ok(cad.corpo.logradouro && cad.corpo.cep && cad.corpo.municipio && cad.corpo.uf, 'endereço completo do emitente: ' + JSON.stringify([cad.corpo.logradouro, cad.corpo.cep, cad.corpo.municipio, cad.corpo.uf]));
          const guardado = JSON.stringify(require('./portal/db').acha('usuarios', (x) => x.id === idMaria).fiscal.focus);
          assert.ok(!guardado.includes('tk-hom-maria'), 'token guardado cifrado');
          r = await req('POST', `${bv}/vendas`, { modelo: 'nfce', itens: [{ produtoId: idProd, quantidade: 1 }] }, admin);
          assert.strictEqual(r.status, 200, JSON.stringify(r.json));
          assert.strictEqual(chamadas.slice(-1)[0].auth, `Basic ${Buffer.from('tk-hom-maria:').toString('base64')}`, 'emite com o token da empresa');
          // Ajuste depois (sem reenviar certificado nem CSC): atualiza na Focus e mantém os tokens
          r = await req('POST', bf, { ie: '123456789110', cscProducao: 'CSC-PROD', idTokenProducao: '2', serieNfeProducao: '2', proximoNfeProducao: '1' }, admin);
          assert.strictEqual(r.status, 200, JSON.stringify(r.json));
          const aj = chamadas.slice(-1)[0];
          assert.deepStrictEqual([aj.metodo, aj.url, 'arquivo_certificado_base64' in aj.corpo, aj.corpo.csc_nfce_producao], ['PUT', 'https://api.focusnfe.com.br/v2/empresas/77', false, 'CSC-PROD']);
          assert.deepStrictEqual([r.json.focus.homologacao, r.json.focus.producao], [true, true]);
          assert.deepStrictEqual([aj.corpo.serie_nfe_producao, aj.corpo.proximo_numero_nfe_producao, r.json.focus.serieNfe], ['2', '1', '2'], 'série própria do painel');
          await req('POST', `${bv}/vendas`, { modelo: 'nfce', itens: [{ produtoId: idProd, quantidade: 1 }] }, admin);
          assert.strictEqual(chamadas.slice(-1)[0].auth, `Basic ${Buffer.from('tk-hom-maria:').toString('base64')}`, 'token mantido');
          assert.strictEqual((await req('GET', '/api/admin/portal/escritorio/cupom', null, admin)).json.empresas.find((x) => x.id === idMaria).focus.configurada, true);
          console.log('ok cupom fiscal: cadastro na Focus');
        }
        vendasT._setTransporte(null);
        delete process.env.FOCUS_NFE_TOKEN;
        console.log('ok vendas NF-e/NFC-e');
      }
      nacional._setTransporte(null);
    }
    await new Promise((ok) => setTimeout(ok, 200));
    r = await req('GET', '/api/portal/notas-capturadas');
    assert.deepStrictEqual(r.json.notas.map((n) => [n.tipo, n.emit, n.dest, n.valor]).sort(), [['nfe', '11222333', '12345678', 400], ['nfse', '12345678', '11222333', 900]]);
    assert.strictEqual((await req('POST', '/api/portal/certificado/buscar')).status, 429, 'respeita 1 hora');
    assert.strictEqual((await req('GET', '/api/portal/certificado')).json.certificado.totalNotas, 2);
    r = await req('DELETE', '/api/portal/certificado');
    assert.strictEqual(r.json.certificado.ativo, false);
    assert.strictEqual((await req('GET', '/api/portal/notas-capturadas')).json.notas.length, 0);
    // Carteira do contador: cadastra a empresa de um cliente, conecta o certificado dela e consulta as notas
    r = await req('POST', '/api/admin/portal/empresas', { cnpj: '11.444.777/0001-61', telefone: '(15) 97777-0000' }, admin);
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    const idCli = r.json.usuario.id;
    assert.strictEqual((await req('POST', '/api/admin/portal/empresas', { cnpj: '11444777000161' }, admin)).status, 409);
    assert.strictEqual((await req('POST', '/api/portal/login', { email: undefined, senha: '' })).status, 401, 'empresa da carteira não tem login');
    assert.strictEqual((await req('POST', `/api/admin/portal/assinantes/${idCli}/certificado`, { pfx, senha: 'senha123', autorizo: true }, admin)).status, 400, 'certificado de outra empresa');
    r = await req('POST', `/api/admin/portal/assinantes/${idCli}/certificado`, { pfx: pfxTeste({ cnpj: '11444777000161' }).toString('base64'), senha: 'senha123', autorizo: true }, admin);
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.strictEqual(r.json.certificado.autorizacao.por, 'contador');
    await new Promise((ok) => setTimeout(ok, 200));
    assert.strictEqual((await req('GET', `/api/portal/notas-capturadas?empresa=${idCli}`)).json.notas.length, 0, 'cliente comum não vê notas de outra empresa');
    const cookieCli = cookie; cookie = '';
    await req('POST', '/api/portal/login', { email: 'dono@ex.com', senha: '12345678' });
    assert.ok((await req('GET', `/api/portal/notas-capturadas?empresa=${idCli}`)).json.notas.length > 0, 'o dono vê as notas da empresa do cliente');
    // O dono envia pela própria Área do Cliente o certificado de outra empresa: entra na carteira
    r = await req('POST', '/api/portal/certificado', { pfx: pfxTeste({ cnpj: '33665544000121' }).toString('base64'), senha: 'senha123', autorizo: true });
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.strictEqual(r.json.carteira.cnpj, '33665544000121');
    const naCarteira = db.acha('usuarios', (x) => x.cnpj === '33665544000121');
    assert.ok(naCarteira.gerenciado && naCarteira.certificado.ativo && naCarteira.certificado.autorizacao.por === 'contador');
    assert.ok(!(db.acha('usuarios', (x) => x.email === 'dono@ex.com').certificado || {}).ativo, 'o certificado do cliente não vai para a conta do dono');
    cookie = cookieCli;
    assert.strictEqual((await req('DELETE', `/api/admin/portal/empresas/${idCli}`, null, admin)).status, 200);
    assert.ok(!fs.existsSync(path.join(dir, 'certificados', `${idCli}.bin`)), 'certificado apagado junto');
  }

  // Apuração do DAS: empresa de serviços aberta em jul/2026, NFS-e em ago e set (regra de início de atividade)
  {
    r = await req('POST', '/api/admin/portal/empresas', { cnpj: '33665544000121' }, admin);
    const idAp = r.status === 200 ? r.json.usuario.id : r.json.id;
    db.atualiza('usuarios', idAp, { empresa: { razaoSocial: 'SERVICOS TECNICOS TESTE', cnae: '3313901', abertura: '2026-07-21', simples: true } });
    fs.mkdirSync(path.join(dir, 'notas-capturadas'), { recursive: true });
    const nf = (n, data, valor) => ({ tipo: 'nfse', chave: `S33665544-${n}-${data}`, mes: data.slice(0, 7), emit: '33665544', dest: '11222333', saida: true, valor });
    fs.writeFileSync(path.join(dir, 'notas-capturadas', `${idAp}.json`), JSON.stringify({ nfe: { ultNSU: '0' }, nfse: { ultNSU: 3 }, canceladas: [], notas: Object.fromEntries([nf(1, '2026-08-24', 11500), nf(2, '2026-09-09', 27000), nf(3, '2026-09-22', 9500)].map((n) => [n.chave, n])) }));
    const apu = require('./portal/apuracao');
    const linhas = apu.painel(db.acha('usuarios', (x) => x.id === idAp), { quantas: 60 });
    const ago = linhas.find((l) => l.competencia === '2026-08');
    const set = linhas.find((l) => l.competencia === '2026-09');
    assert.strictEqual(ago.valor, 690);
    assert.strictEqual(ago.vencimento, '2026-09-21', 'dia 20 caiu no domingo');
    assert.strictEqual(set.rbt12, 69000);
    assert.strictEqual(set.valor, 2190);
    assert.strictEqual(set.partes[0].anexo, 'III', 'manutenção (divisão 33) é serviço');
    assert.ok(linhas.find((l) => l.competencia === '2026-07').semMovimento);
    // Fluxo: ajuste -> aprovar -> anexar DAS -> cliente vê -> pago
    // Mês sem faturamento: declarado sem movimento, sem guia
    assert.strictEqual((await req('POST', `/api/admin/portal/apuracoes/${idAp}/2026-08/zerada`, null, admin)).status, 409, 'agosto tem DAS a pagar');
    r = await req('POST', `/api/admin/portal/apuracoes/${idAp}/2026-07/zerada`, null, admin);
    assert.strictEqual(r.json.linha.status, 'entregue');
    // Gerar guia num passo só (aprova e anexa), com o PDF enviado do computador
    assert.strictEqual((await req('POST', `/api/admin/portal/apuracoes/${idAp}/2026-08/das`, { pdfArquivo: Buffer.from('nao e pdf').toString('base64') }, admin)).status, 400);
    r = await req('POST', `/api/admin/portal/apuracoes/${idAp}/2026-08/das`, { pdfArquivo: Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(200 * 1024, 32)]).toString('base64'), valor: '690,00' }, admin);
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.strictEqual(r.json.linha.status, 'das_disponivel');
    const guia = await fetch(base + new URL(r.json.linha.das.pdf).pathname);
    assert.strictEqual(guia.status, 200, 'guia anexada abre pelo link');
    // Puxar guia pelo Integra Contador (SERPRO simulado): vencida sai consolidada com multa e juros
    {
      const integra = require('./portal/integra');
      assert.strictEqual((await req('POST', `/api/admin/portal/apuracoes/${idAp}/2026-08/puxar`, null, admin)).status, 409, 'desligado sem chaves e certificado');
      process.env.INTEGRA_TRIAL = '1';
      const pedidos = [];
      integra._setTransporte(async ({ url, body }) => {
        pedidos.push({ url, body });
        const dados = JSON.parse(body.pedidoDados.dados);
        const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(300, 32)]).toString('base64');
        return { status: 200, json: { status: 200, mensagens: [], dados: JSON.stringify([{ pdf, cnpjCompleto: '00000000000100', detalhamentoDas: { periodoApuracao: dados.periodoApuracao, numeroDocumento: '07202600000000001', dataVencimento: '20260921', dataLimiteAcolhimento: dados.dataConsolidacao || '20260921', valores: { principal: 690, multa: 138, juros: 12.5, total: 840.5 } } }]) } };
      });
      assert.strictEqual((await req('GET', '/api/admin/portal/escritorio/integra', null, admin)).json.ativo, true);
      r = await req('POST', `/api/admin/portal/apuracoes/${idAp}/2026-08/puxar`, null, admin);
      assert.strictEqual(r.status, 200, JSON.stringify(r.json));
      assert.strictEqual(r.json.das.valor, 840.5, 'total com multa e juros');
      assert.strictEqual(r.json.das.origem, 'integra');
      assert.ok(pedidos[0].url.endsWith('/Emitir') && pedidos[0].body.pedidoDados.idServico === 'GERARDAS12');
      assert.ok(JSON.parse(pedidos[0].body.pedidoDados.dados).dataConsolidacao, 'vencida pede consolidação');
      assert.strictEqual((await fetch(base + new URL(r.json.das.pdf).pathname)).status, 200, 'PDF da guia puxada abre pelo link');
      assert.strictEqual((await req('POST', `/api/admin/portal/apuracoes/${idAp}/2026-07/puxar`, null, admin)).status, 409, 'competência concluída não puxa de novo');
      // Movimento de todas as empresas: declarado com DAS / sem DAS / não declarado
      integra._setTransporte(async ({ body }) => {
        const ano = JSON.parse(body.pedidoDados.dados).anoCalendario;
        const op = (n, das) => [{ tipoOperacao: 'Declaração Original', indiceDeclaracao: { numeroDeclaracao: `0${n}`, dataHoraTransmissao: '20260101' } }, ...(das ? [{ indiceDas: { numeroDas: `9${n}`, datahoraEmissaoDas: '20260101', dasPago: true } }] : [])];
        const periodos = ano === '2026' ? [{ periodoApuracao: 202609, operacoes: op(9, true) }, { periodoApuracao: 202608, operacoes: op(8, false) }] : [];
        return { status: 200, json: { status: 200, mensagens: [], dados: JSON.stringify({ periodos }) } };
      });
      const dbT = require('./portal/db');
      const antesMov = JSON.parse(JSON.stringify(dbT.lista('apuracoes', (x) => x.usuarioId === idAp)));
      r = await req('POST', '/api/admin/portal/escritorio/movimento?meses=6', null, admin);
      assert.strictEqual(r.status, 200, JSON.stringify(r.json));
      const mv = r.json.empresas.find((x) => x.id === idAp);
      assert.ok(mv && !mv.erro, JSON.stringify(mv));
      const sit = Object.fromEntries(mv.meses.map((m) => [m.competencia, m.situacao]));
      assert.strictEqual(sit['2026-09'], 'com_movimento');
      assert.strictEqual(sit['2026-08'], 'sem_movimento');
      assert.strictEqual(sit['2026-10'], 'nao_declarada');
      const regSet = dbT.acha('apuracoes', (x) => x.usuarioId === idAp && x.competencia === '2026-09');
      assert.ok(regSet && regSet.status === 'paga' && regSet.conferencia.dasPago, 'resultado da Receita gravado');
      // Restaura os meses para o resto do teste (que ainda ajusta setembro)
      for (const x of dbT.lista('apuracoes', (y) => y.usuarioId === idAp)) { const o = antesMov.find((y) => y.id === x.id); if (o) dbT.atualiza('apuracoes', x.id, { status: o.status, conferencia: o.conferencia || null }); else dbT.remove('apuracoes', (y) => y.id === x.id); }
      console.log('ok movimento');
      // Entrega do PGDAS-D sem movimento pelo Integra (TRANSDECLARACAO11), atrasado com MAED
      const enviados = [];
      const pdfB64 = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(100, 32)]).toString('base64');
      integra._setTransporte(async ({ url, body }) => {
        enviados.push({ url, body });
        const dd = JSON.parse(body.pedidoDados.dados);
        if (!dd.indicadorTransmissao) return { status: 200, json: { status: 200, mensagens: [{ codigo: 'Sucesso-PGDASD', texto: 'ok' }], dados: JSON.stringify([{ valoresDevidos: [] }]) } };
        return { status: 200, json: { status: 200, mensagens: [{ codigo: 'Aviso-PGDASD-MSG_ISN_034', texto: 'Declaração entregue em atraso.' }], dados: JSON.stringify([{ idDeclaracao: '00000000202605001', dataHoraTransmissao: '20261118120000', valoresDevidos: [], declaracao: pdfB64, recibo: pdfB64, notificacaoMaed: pdfB64, darf: pdfB64, detalhamentoDarfMaed: { periodoApuracao: '202605', numeroDocumento: '07202600000000099', dataVencimento: '20261218', valores: { principal: 50, multa: 0, juros: 0, total: 25 } } }]) } };
      });
      r = await req('POST', `/api/admin/portal/apuracoes/${idAp}/2026-05/zerada?validar=1`, null, admin);
      assert.strictEqual(r.json.validado, true, JSON.stringify(r.json));
      const dz = JSON.parse(enviados[0].body.pedidoDados.dados);
      assert.ok(enviados[0].url.endsWith('/Declarar') && enviados[0].body.pedidoDados.idServico === 'TRANSDECLARACAO11');
      assert.deepStrictEqual([dz.pa, dz.indicadorTransmissao, dz.declaracao.receitaPaCompetenciaInterno, dz.declaracao.estabelecimentos.length], [202605, false, 0, 1]);
      assert.strictEqual(dz.declaracao.estabelecimentos[0].atividades, undefined, 'sem atividades no mês zerado');
      r = await req('POST', `/api/admin/portal/apuracoes/${idAp}/2026-05/zerada`, null, admin);
      assert.strictEqual(r.status, 200, JSON.stringify(r.json));
      assert.strictEqual(r.json.entrega.idDeclaracao, '00000000202605001');
      assert.strictEqual(r.json.entrega.multa.total, 25);
      assert.strictEqual((await fetch(base + new URL(r.json.entrega.recibo).pathname)).status, 200, 'recibo abre pelo link');
      assert.strictEqual((await req('POST', `/api/admin/portal/apuracoes/${idAp}/2026-05/zerada`, null, admin)).status, 409, 'não entrega duas vezes');
      // Marcado "entregue" só no site (sem recibo): transmite de verdade
      assert.strictEqual((await req('POST', `/api/admin/portal/apuracoes/${idAp}/2026-04/zerada?local=1`, null, admin)).status, 200);
      r = await req('POST', `/api/admin/portal/apuracoes/${idAp}/2026-04/zerada`, null, admin);
      assert.strictEqual(r.status, 200, JSON.stringify(r.json));
      assert.ok(r.json.entrega && r.json.entrega.idDeclaracao, 'transmitiu o mês só marcado');
      console.log('ok entrega sem movimento');
      // Opção pelo regime de apuração: se o código não combinar com o texto, a Receita recusa e tenta o outro
      const regs = [];
      integra._setTransporte(async ({ url, body }) => {
        const dd = JSON.parse(body.pedidoDados.dados);
        regs.push({ url, sis: body.pedidoDados.idSistema, srv: body.pedidoDados.idServico, dd });
        if (dd.tipoRegime === 0) return { status: 400, json: { status: 400, mensagens: [{ codigo: 'EntradaIncorreta-REGIME-MSG_ISN_053', texto: 'Descritivo não confere com o tipo.' }] } };
        return { status: 200, json: { status: 200, mensagens: [{ codigo: 'Sucesso-REGIME-MSG_ISN_054', texto: 'Opção efetuada.' }], dados: JSON.stringify({ anoCalendario: 2026, regimeEscolhido: 'COMPETENCIA', dataHoraOpcao: 20261118120000 }) } };
      });
      r = await req('POST', `/api/admin/portal/escritorio/empresas/${idAp}/regime`, { ano: 2026, regime: 'COMPETENCIA' }, admin);
      assert.strictEqual(r.status, 200, JSON.stringify(r.json));
      assert.strictEqual(r.json.regime, 'COMPETENCIA');
      assert.deepStrictEqual(regs.map((x) => [x.sis, x.srv, x.dd.tipoRegime, x.dd.descritivoRegime, x.dd.deAcordoResolucao]), [['REGIMEAPURACAO', 'EFETUAROPCAOREGIME101', 0, 'COMPETENCIA', true], ['REGIMEAPURACAO', 'EFETUAROPCAOREGIME101', 1, 'COMPETENCIA', true]]);
      assert.ok(regs[0].url.endsWith('/Declarar'));
      console.log('ok regime de apuração');
      // DEFIS de empresa sem movimento
      let defisEnviada;
      integra._setTransporte(async ({ url, body }) => {
        defisEnviada = { url, sis: body.pedidoDados.idSistema, srv: body.pedidoDados.idServico, dd: JSON.parse(body.pedidoDados.dados) };
        return { status: 200, json: { status: 200, mensagens: [{ codigo: 'Sucesso-DEFIS', texto: 'ok' }], dados: JSON.stringify({ idDefis: '516497222025001', declaracaoPdf: pdfB64, reciboPdf: pdfB64 }) } };
      });
      assert.strictEqual((await req('POST', `/api/admin/portal/escritorio/empresas/${idAp}/defis`, { ano: 2025, socios: [{ cpf: '123', participacao: 100 }] }, admin)).status, 502, 'CPF inválido');
      assert.strictEqual((await req('POST', `/api/admin/portal/escritorio/empresas/${idAp}/defis`, { ano: 2025, socios: [{ cpf: '12345678909', participacao: 60 }] }, admin)).status, 502, 'soma diferente de 100%');
      r = await req('POST', `/api/admin/portal/escritorio/empresas/${idAp}/defis`, { ano: 2025, socios: [{ cpf: '123.456.789-09', participacao: 100 }] }, admin);
      assert.strictEqual(r.status, 200, JSON.stringify(r.json));
      assert.strictEqual(r.json.defis.idDefis, '516497222025001');
      assert.deepStrictEqual([defisEnviada.sis, defisEnviada.srv, defisEnviada.dd.ano, defisEnviada.dd.empresa.socios[0].cpf, defisEnviada.dd.empresa.socios[0].participacaoCapitalSocial, defisEnviada.dd.empresa.estabelecimentos[0].totalEntradas], ['DEFIS', 'TRANSDECLARACAO141', 2025, '12345678909', 100, 0]);
      assert.ok(!JSON.stringify(require('./portal/db').acha('usuarios', (x) => x.id === idAp)).includes('12345678909'), 'CPF do sócio não fica guardado');
      console.log('ok DEFIS');

      // Situação fiscal (SITFIS): protocolo, espera "em processamento" e o PDF com as pendências
      integra._setEspera(async () => {});
      const pdfSitfis = await (async () => { const t = '%PDF-1.4\n'; return Buffer.from(t).toString('base64'); })();
      let chamadasSit = 0;
      integra._setTransporte(async ({ url, body }) => {
        const srv = body.pedidoDados.idServico;
        if (srv === 'SOLICITARPROTOCOLO91') { assert.strictEqual(body.pedidoDados.dados, ''); assert.ok(url.endsWith('/Apoiar')); return { status: 200, json: { status: 200, mensagens: [{ codigo: 'Aviso-Sitfis-AV01', texto: 'ok' }], dados: JSON.stringify({ protocoloRelatorio: 'PROT123', tempoEspera: 4000 }) } }; }
        if (srv === 'RELATORIOSITFIS92') {
          chamadasSit++;
          assert.strictEqual(JSON.parse(body.pedidoDados.dados).protocoloRelatorio, 'PROT123');
          if (chamadasSit === 1) return { status: 202, json: { status: 202, mensagens: [{ codigo: '[Sucesso-Sitfis-SC02]', texto: 'em processamento' }], dados: JSON.stringify({ tempoEspera: 2000 }) } };
          return { status: 200, json: { status: 200, mensagens: [], dados: JSON.stringify({ pdf: pdfSitfis }) } };
        }
        throw new Error('serviço inesperado ' + srv);
      });
      r = await req('POST', `/api/admin/portal/escritorio/empresas/${idAp}/situacao`, null, admin);
      assert.strictEqual(r.status, 200, JSON.stringify(r.json));
      assert.ok(r.json.situacaoFiscal.pdf && chamadasSit === 2, 'esperou o processamento e trouxe o PDF');
      assert.deepStrictEqual(integra.resumoSitfis('Pendência - Débito (SIEF)\nPendência - Omissão de declaração (DCTFWeb)\nPendência - Débito (SIEF)'), { regular: false, pendencias: ['Débito (SIEF)', 'Omissão de declaração (DCTFWeb)'] });
      assert.strictEqual(integra.resumoSitfis('Não foram detectadas pendências/exigibilidades suspensas').regular, true);
      integra._setTransporte(async () => ({ status: 403, json: { status: 403, mensagens: [{ codigo: 'AcessoNegado-ICGERENCIADOR-022', texto: 'não tem procuração' }] } }));
      r = await req('POST', `/api/admin/portal/escritorio/empresas/${idAp}/situacao`, null, admin);
      assert.strictEqual(r.json.situacaoFiscal.semProcuracao, true);
      console.log('ok situação fiscal');

      // Parcelamento do Simples: pedidos, parcelas e guia da parcela (com WhatsApp)
      const canaisT = require('./portal/canais');
      const whatsEnviados = [];
      process.env.WHATSAPP_TOKEN = 'tok'; process.env.WHATSAPP_PHONE_ID = '123'; process.env.WHATSAPP_TPL_GUIA = 'guia_imposto'; process.env.WHATSAPP_TPL_LEMBRETE = 'lembrete_vencimento'; process.env.WHATSAPP_TPL_NOTA = 'nota_emitida';
      canaisT._setTransporteWhats(async (url, o) => { whatsEnviados.push(JSON.parse(o.body)); return { ok: true, text: async () => '' }; });
      await req('POST', `/api/admin/portal/assinantes/${idAp}/fiscal`, { codigoMunicipio: '3552205', codigoServico: '010701', whatsapp: '(15) 99999-1234' }, admin);
      const mesAtual = new Date().toISOString().slice(0, 7);
      integra._setTransporte(async ({ body }) => {
        const srv = body.pedidoDados.idServico;
        if (srv === 'PEDIDOSPARC163') return { status: 200, json: { status: 200, mensagens: [], dados: JSON.stringify({ parcelamentos: [{ numero: 1, dataDoPedido: 20260110, situacao: 'Em parcelamento', dataDaSituacao: 20260115 }] }) } };
        if (srv === 'PARCELASPARAGERAR162') return { status: 200, json: { status: 200, mensagens: [], dados: JSON.stringify({ listaParcela: [{ parcela: Number(mesAtual.replace('-', '')), valor: 312.45 }] }) } };
        if (srv === 'GERARDAS161') { assert.strictEqual(JSON.parse(body.pedidoDados.dados).parcelaParaEmitir, Number(mesAtual.replace('-', ''))); return { status: 200, json: { status: 200, mensagens: [], dados: JSON.stringify({ docArrecadacaoPdfB64: pdfB64 }) } }; }
        throw new Error('serviço inesperado ' + srv);
      });
      r = await req('GET', `/api/admin/portal/escritorio/empresas/${idAp}/parcelamentos?atualizar=1`, null, admin);
      assert.strictEqual(r.status, 200, JSON.stringify(r.json));
      assert.strictEqual(r.json.parcelamento.ativo, true);
      assert.strictEqual(r.json.parcelamento.parcelas[0].valor, 312.45);
      r = await req('POST', `/api/admin/portal/escritorio/empresas/${idAp}/parcelamentos/${mesAtual}/das`, null, admin);
      assert.strictEqual(r.status, 200, JSON.stringify(r.json));
      assert.ok(r.json.guia.pdf && r.json.whatsapp.ok);
      const wGuia = whatsEnviados[whatsEnviados.length - 1];
      assert.deepStrictEqual([wGuia.to, wGuia.template.name, wGuia.template.components[0].type], ['5515999991234', 'guia_imposto', 'header']);
      assert.strictEqual((await req('POST', `/api/admin/portal/escritorio/empresas/${idAp}/parcelamentos/${mesAtual}/das`, null, admin)).json.whatsapp.repetido, true, 'não manda a mesma guia duas vezes');
      console.log('ok parcelamento');

      // Calendário de obrigações: DAS, parcela e marcação manual
      r = await req('GET', `/api/admin/portal/escritorio/empresas/${idAp}/obrigacoes?de=2026-07`, null, admin);
      assert.ok(r.json.itens.some((x) => x.chave === 'parcela-parcelamento' && x.ref === mesAtual && x.status === 'guia'), 'parcela do mês com guia');
      const dasItem = r.json.itens.find((x) => /^DAS do Simples/.test(x.titulo) && x.competencia === '2026-08');
      assert.ok(dasItem && dasItem.status === 'atrasada' && dasItem.link, 'guia vencida e não paga aparece atrasada, com o link');
      const semReg = require('./portal/obrigacoes').daEmpresa({ id: 'sem-registro', empresa: { simples: true } }, { de: '2026-09', ate: '2026-09', hoje: '2026-11-18' });
      assert.deepStrictEqual(semReg.map((x) => [x.tipo, x.status]), [['das', 'conferir']], 'sem registro nenhum: a conferir, não atrasada');
      const qualquer = r.json.itens.find((x) => x.status !== 'ok' && !x.automatico) || r.json.itens.find((x) => x.status !== 'ok');
      assert.strictEqual((await req('POST', `/api/admin/portal/escritorio/empresas/${idAp}/obrigacoes`, { chave: qualquer.chave, ref: qualquer.ref }, admin)).status, 200);
      assert.ok((await req('GET', `/api/admin/portal/escritorio/empresas/${idAp}/obrigacoes?de=2026-07`, null, admin)).json.itens.find((x) => x.chave === qualquer.chave && x.ref === qualquer.ref).status === 'ok', 'marcado como feito');
      r = await req('GET', '/api/admin/portal/escritorio/obrigacoes', null, admin);
      assert.ok(r.json.itens.length && r.json.resumo && typeof r.json.resumo.atrasadas === 'number');
      console.log('ok obrigações');

      // WhatsApp: página de situação, teste e lembrete automático
      r = await req('GET', '/api/admin/portal/escritorio/whatsapp', null, admin);
      assert.strictEqual(r.json.ativo, true);
      assert.ok(r.json.modelos.length === 3 && r.json.envios.length >= 1);
      assert.ok(!JSON.stringify(r.json.envios).includes('99999'), 'número mascarado no histórico');
      assert.strictEqual((await req('POST', '/api/admin/portal/escritorio/whatsapp/teste', { numero: '15988887777' }, admin)).json.ok, true);
      delete process.env.WHATSAPP_TOKEN; delete process.env.WHATSAPP_PHONE_ID; delete process.env.WHATSAPP_TPL_GUIA; delete process.env.WHATSAPP_TPL_LEMBRETE; delete process.env.WHATSAPP_TPL_NOTA;
      canaisT._setTransporteWhats(null);
      integra._setEspera(null);
      console.log('ok whatsapp');
      // Rotina do dia 05: PGDAS-D com movimento, DAS ao cliente, DCTFWeb e lembretes nos dias 10, 15 e vencimento
      {
        const certT = require('./portal/certificado');
        const capT = require('./portal/captura');
        const { pfxTeste } = require('./teste-xml-util');
        const crypto = require('crypto');
        const forge = require('node-forge');
        certT.guarda(integra.ID_CERT, pfxTeste({ cnpj: '24961340000147' }), 'senha123');
        const capOrig = capT.transporte;
        capT.transporte = async () => ({ status: 204, texto: '' });
        integra._setEspera(async () => {});
        process.env.WHATSAPP_TOKEN = 'tok'; process.env.WHATSAPP_PHONE_ID = '123'; process.env.WHATSAPP_TPL_GUIA = 'guia_imposto'; process.env.WHATSAPP_TPL_LEMBRETE = 'lembrete_vencimento';
        canaisT._setTransporteWhats(async (url, o) => { whatsEnviados.push(JSON.parse(o.body)); return { ok: true, text: async () => '' }; });
        // Notas de novembro: duas com ISS do município, uma com ISS retido; certificado em dia
        const base0 = JSON.parse(fs.readFileSync(path.join(dir, 'notas-capturadas', `${idAp}.json`), 'utf8'));
        const nfN = (n, data, valor, extra) => ({ ...nf(n, data, valor), ...extra });
        for (const n of [nfN(11, '2026-11-05', 6000, { issRetido: false, municipioIss: '3552205', municipioPrestador: '3552205' }), nfN(12, '2026-11-18', 3000, { issRetido: false, municipioIss: '3552205', municipioPrestador: '3552205' }), nfN(13, '2026-11-25', 1000, { issRetido: true, municipioIss: '3552205', municipioPrestador: '3552205' })]) base0.notas[n.chave] = n;
        fs.writeFileSync(path.join(dir, 'notas-capturadas', `${idAp}.json`), JSON.stringify(base0));
        const uAp = db.atualiza('usuarios', idAp, { certificado: { ativo: true, ultimaBusca: '2026-12-05T09:00:00.000Z' }, prolabore: { socios: [{ nome: 'SOCIO TESTE', cpf: '', salariosMinimos: 1, valor: null, dependentes: 0 }], empregados: [], funcionarios: 0, inicio: '2026-07' } });
        const calcNov = apu.calcula(uAp, '2026-11', apu.receitas(uAp), {});
        const atv = apu.atividadesPgdas(uAp, calcNov);
        assert.deepStrictEqual([atv.pendencias, atv.atividades.map((a) => [a.idAtividade, a.valor]).sort(), atv.retido], [[], [[14, 9000], [15, 1000]], 1000], JSON.stringify(atv));
        // Pendências: venda sem classificação, nota sem informação de ISS, ISS de outro município
        const pend = apu.atividadesPgdas({ ...uAp, fiscal: {} }, { ...calcNov, receita: 500, partes: [{ tipo: 'mercadorias', anexo: 'I', receita: 200 }, { tipo: 'servicos', anexo: 'III', receita: 300 }], notas: [{ tipo: 'nfe', valor: 200 }, { tipo: 'nfse', valor: 100 }, { tipo: 'nfse', valor: 200, issRetido: false, municipioIss: '1', municipioPrestador: '2' }] });
        assert.strictEqual(pend.pendencias.length, 3, JSON.stringify(pend));
        assert.deepStrictEqual(apu.atividadesPgdas({ ...uAp, fiscal: { pgdasMercadorias: 2, pgdasServicos: 'proprio' } }, { ...calcNov, receita: 300, partes: [{ tipo: 'mercadorias', anexo: 'I', receita: 200 }, { tipo: 'servicos', anexo: 'III', receita: 100 }], notas: [{ tipo: 'nfe', valor: 200 }, { tipo: 'nfse', valor: 100 }] }).atividades.map((a) => a.idAtividade), [2, 14]);
        // Receita simulada
        const pedidosR = [];
        let devido = calcNov.valor - 20; // ISS retido diminui o DAS
        let xmlFalha = false;
        let assinaturaOk = null;
        const xmlDctf = '<?xml version="1.0" encoding="utf-8"?><ProcDctf xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns="http://www.serpro.gov.br/dctf/v1"><tns1:DctfXml xmlns:tns1="http://www.serpro.gov.br/dctf/v1" xsi:type="DctfXml_v3" versao="3.0"><ConteudoDeclaracao id="id_16436"><Ni>00000000000100</Ni><Valor total="151.80"/></ConteudoDeclaracao></tns1:DctfXml></ProcDctf>';
        integra._setTransporte(async ({ url, body }) => {
          const srvR = body.pedidoDados.idServico;
          const dd = body.pedidoDados.dados ? JSON.parse(body.pedidoDados.dados) : {};
          pedidosR.push({ url, srv: srvR, sis: body.pedidoDados.idSistema, dd });
          const ok = (dados) => ({ status: 200, json: { status: 200, mensagens: [], dados: JSON.stringify(dados) } });
          if (srvR === 'CONSDECLARACAO13') return ok({ periodos: [] });
          if (srvR === 'TRANSDECLARACAO11') return dd.indicadorTransmissao ? ok([{ idDeclaracao: `000000002026${String(dd.pa).slice(4)}001`, dataHoraTransmissao: '20261205090000', declaracao: pdfB64, recibo: pdfB64 }]) : ok([{ valoresDevidos: [{ codigoTributo: 1001, valor: Math.round(devido * 50) / 100 }, { codigoTributo: 1010, valor: Math.round(devido * 50) / 100 }] }]);
          if (srvR === 'GERARDAS12') return ok([{ pdf: pdfB64, detalhamentoDas: { numeroDocumento: '07202600000000777', dataVencimento: '20261221', valores: { principal: devido, multa: 0, juros: 0, total: devido } } }]);
          if (srvR === 'CONSXMLDECLARACAO38') return xmlFalha ? { status: 200, json: { status: 400, mensagens: [{ codigo: 'Erro-DCTFWEB', texto: 'Não há declaração em andamento.' }] } } : ok({ XMLStringBase64: Buffer.from(xmlDctf).toString('base64') });
          if (srvR === 'TRANSDECLARACAO310') {
            // Confere a assinatura como a Receita: digest da forma canônica de ConteudoDeclaracao + RSA com o certificado do KeyInfo
            const x = Buffer.from(dd.xmlAssinadoBase64, 'base64').toString('utf8');
            const semAss = x.replace(/<ds:Signature[\s\S]*<\/ds:Signature>/, '');
            const dig = crypto.createHash('sha256').update(integra.canonicoDe(semAss, 'ConteudoDeclaracao')).digest('base64');
            const si = x.match(/<ds:SignedInfo[\s\S]*<\/ds:SignedInfo>/)[0];
            const cert = forge.pki.certificateFromAsn1(forge.asn1.fromDer(forge.util.decode64(x.match(/<ds:X509Certificate>([^<]+)/)[1])));
            const pub = forge.pki.publicKeyToPem(cert.publicKey);
            assinaturaOk = x.includes(`<ds:DigestValue>${dig}</ds:DigestValue>`) && x.includes('URI="#id_16436"') && crypto.createVerify('RSA-SHA256').update(si).verify(pub, x.match(/<ds:SignatureValue>([^<]+)/)[1], 'base64') && semAss === xmlDctf;
            return ok({ NumeroRecibo: '12345' });
          }
          if (srvR === 'GERARGUIA31') return ok({ PDFByteArrayBase64: pdfB64 });
          return { status: 200, json: { status: 400, mensagens: [{ codigo: 'Erro', texto: `não simulado: ${srvR}` }] } };
        });
        const rot = await app.rotinas({ hoje: '2026-12-05' });
        assert.ok(rot.mensal && rot.mensal.competencia === '2026-11', JSON.stringify(rot));
        const regNov = db.acha('apuracoes', (x) => x.usuarioId === idAp && x.competencia === '2026-11');
        assert.strictEqual(regNov.status, 'das_disponivel', JSON.stringify(regNov.auto));
        assert.strictEqual(regNov.das.valor, devido);
        assert.ok(regNov.entrega && regNov.entrega.idDeclaracao && regNov.entrega.automatica, 'declaração transmitida e guardada');
        const minhas = pedidosR.filter((x) => x.dd.pa === 202611 || x.dd.periodoApuracao === '202611');
        assert.deepStrictEqual(minhas.map((x) => [x.srv, x.dd.indicadorTransmissao]), [['TRANSDECLARACAO11', false], ['TRANSDECLARACAO11', true], ['GERARDAS12', undefined]], 'Receita calcula antes, depois transmite e gera a guia');
        const decl = minhas[1].dd.declaracao;
        assert.deepStrictEqual(decl.estabelecimentos[0].atividades.map((a) => [a.idAtividade, a.valorAtividade]).sort(), [[14, 9000], [15, 1000]]);
        assert.strictEqual(decl.receitaPaCompetenciaInterno, 10000);
        assert.ok(decl.folhasSalario[0].valor > 1600, 'folha do pró-labore vai para o fator R');
        // DCTFWeb: XML assinado com o e-CNPJ do escritório, transmitido e DARF ao cliente
        assert.strictEqual(assinaturaOk, true, 'assinatura da DCTFWeb confere');
        assert.deepStrictEqual(pedidosR.filter((x) => x.sis === 'DCTFWEB').map((x) => [x.url.split('/').pop(), x.srv, x.dd.categoria]), [['Consultar', 'CONSXMLDECLARACAO38', 40], ['Declarar', 'TRANSDECLARACAO310', 40], ['Emitir', 'GERARGUIA31', 40]]);
        const dNov = db.acha('dctfweb', (x) => x.usuarioId === idAp && x.competencia === '2026-11');
        assert.deepStrictEqual([dNov.status, dNov.recibo, dNov.guia.vencimento], ['entregue', '12345', '2026-12-18']);
        assert.ok(whatsEnviados.some((w) => w.template.name === 'guia_imposto' && JSON.stringify(w).includes('DCTFWeb')), 'DARF ao cliente pelo WhatsApp');
        // Mesmo dia de novo: não repete nada
        const nAntes = pedidosR.length;
        await app.rotinas({ hoje: '2026-12-05' });
        assert.strictEqual(pedidosR.filter((x, i) => i >= nAntes && (x.dd.pa || x.sis === 'DCTFWEB')).length, 0, 'não transmite duas vezes');
        // Painel do escritório
        r = await req('GET', '/api/admin/portal/escritorio/rotina-mensal', null, admin);
        assert.strictEqual(r.status, 200);
        const linhaR = r.json.empresas.find((x) => x.id === idAp);
        assert.deepStrictEqual([linhaR.pgdas, linhaR.dctfweb.status], ['das_disponivel', 'entregue']);
        // Lembretes: dias 10 e 15 e no vencimento (DAS 21/12, DARF 18/12); dia 11 não
        // só as guias de novembro (um DAS atrasado de outro teste vence conforme a data de hoje)
        const lembDas = () => whatsEnviados.filter((w) => w.template.name === 'lembrete_vencimento' && JSON.stringify(w).includes('nov/2026')).length;
        const qtd = async (dia) => { const a = lembDas(); await app.rotinas({ hoje: dia }); return lembDas() - a; };
        assert.deepStrictEqual([await qtd('2026-12-10'), await qtd('2026-12-11'), await qtd('2026-12-15'), await qtd('2026-12-18'), await qtd('2026-12-21')], [2, 0, 2, 1, 1]);
        // Dezembro: a Receita calcula diferente -> fica para conferir, nada transmitido; DCTFWeb espera o eSocial
        base0.notas[nf(21, '2026-12-03', 4000).chave] = nfN(21, '2026-12-03', 4000, { issRetido: false, municipioIss: '3552205', municipioPrestador: '3552205' });
        fs.writeFileSync(path.join(dir, 'notas-capturadas', `${idAp}.json`), JSON.stringify(base0));
        db.atualiza('usuarios', idAp, { certificado: { ativo: true, ultimaBusca: '2027-01-05T09:00:00.000Z' } });
        devido = 9999;
        xmlFalha = true;
        const nDez = pedidosR.length;
        await app.rotinas({ hoje: '2027-01-05' });
        const regDez = db.acha('apuracoes', (x) => x.usuarioId === idAp && x.competencia === '2026-12');
        assert.ok(regDez.status === 'calculada' && regDez.auto.conferir && /Receita calculou/.test(regDez.auto.conferir[0]), JSON.stringify(regDez));
        assert.ok(!pedidosR.slice(nDez).some((x) => x.dd.indicadorTransmissao === true), 'não transmite quando não bate');
        const dDez = db.acha('dctfweb', (x) => x.usuarioId === idAp && x.competencia === '2026-12');
        assert.ok(dDez.status === 'aguardando' && /andamento/.test(dDez.erro), JSON.stringify(dDez));
        // Ajuste do contador limpa o "para conferir"
        assert.strictEqual((await req('POST', `/api/admin/portal/apuracoes/${idAp}/2026-12/ajuste`, { rbt12: '120000' }, admin)).status, 200);
        assert.ok(!db.acha('apuracoes', (x) => x.id === regDez.id).auto, 'volta para a rotina');
        // Empresa com a rotina desligada fica de fora
        await req('POST', `/api/admin/portal/assinantes/${idAp}/fiscal`, { codigoMunicipio: '3552205', codigoServico: '010701', automatico: false }, admin);
        const nOff = pedidosR.length;
        await app.rotinas({ hoje: '2027-01-06' });
        assert.ok(!pedidosR.slice(nOff).some((x) => x.dd.pa === 202612), 'rotina desligada não declara');
        await req('POST', `/api/admin/portal/assinantes/${idAp}/fiscal`, { codigoMunicipio: '3552205', codigoServico: '010701', automatico: true }, admin);
        capT.transporte = capOrig;
        canaisT._setTransporteWhats(null);
        integra._setEspera(null);
        certT.apaga(integra.ID_CERT);
        delete process.env.WHATSAPP_TOKEN; delete process.env.WHATSAPP_PHONE_ID; delete process.env.WHATSAPP_TPL_GUIA; delete process.env.WHATSAPP_TPL_LEMBRETE;
        console.log('ok rotina do dia 05');
      }
      integra._setTransporte(null);
      delete process.env.INTEGRA_TRIAL;
    }
    // Procurador (e-CPF): termo de autorização assinado e repetição da chamada como procurador
    {
      const integra = require('./portal/integra');
      const procT = require('./portal/procurador');
      const forge = require('node-forge');
      const { pfxTeste } = require('./teste-xml-util');
      const nacionalP = require('./portal/nfse-nacional');
      // 1) Termo: forma canônica, digest do documento e assinatura conferidos com a chave pública
      const pfxCpf = pfxTeste({ cpf: '12345678909', nomeTitular: 'MARIA PROCURADORA' });
      const { chavePem, certB64 } = nacionalP.abreCertificado(pfxCpf, 'senha123');
      const xml = procT.termoAssinado({ contratante: { numero: '24961340000147', nome: 'VIMARI & CIA' }, procurador: { numero: '12345678909', nome: 'MARIA PROCURADORA' }, chavePem, certB64, hoje: new Date('2026-11-19T15:00:00Z') });
      assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?><termoDeAutorizacao><dados><sistema id="API Integra Contador"></sistema>'));
      assert.match(xml, /<dataAssinatura data="20261119"><\/dataAssinatura><vigencia data="20261219"><\/vigencia><destinatario nome="VIMARI &amp; CIA" numero="24961340000147" papel="contratante" tipo="PJ"><\/destinatario><assinadoPor nome="MARIA PROCURADORA" numero="12345678909" papel="autor pedido de dados" tipo="PF"><\/assinadoPor><\/dados><Signature/);
      const semAss = xml.replace('<?xml version="1.0" encoding="UTF-8"?>', '').replace(/<Signature[\s\S]*<\/Signature>/, '');
      const digest = require('crypto').createHash('sha256').update(semAss, 'utf8').digest('base64');
      assert.ok(xml.includes(`<DigestValue>${digest}</DigestValue>`), 'digest do documento sem a assinatura');
      const signedInfo = xml.match(/<SignedInfo[\s\S]*<\/SignedInfo>/)[0];
      const valor = xml.match(/<SignatureValue>([^<]+)<\/SignatureValue>/)[1];
      const pub = forge.pki.certificateToPem(forge.pki.certificateFromAsn1(forge.asn1.fromDer(forge.util.decode64(certB64))));
      assert.ok(require('crypto').createVerify('RSA-SHA256').update(signedInfo, 'utf8').verify(pub, valor, 'base64'), 'assinatura confere');
      assert.ok(xml.includes('<Reference URI="">') && xml.includes(procT.TERMO.slice(0, 40)));

      // 2) Fluxo: empresa sem procuração para o CNPJ -> termo -> token -> repete como procurador
      process.env.INTEGRA_CONSUMER_KEY = 'k'; process.env.INTEGRA_CONSUMER_SECRET = 's';
      const certificadoT = require('./portal/certificado');
      certificadoT.guarda(integra.ID_CERT, pfxTeste({ cnpj: '24961340000147' }), 'senha123');
      assert.strictEqual((await req('POST', '/api/admin/portal/escritorio/integra/procurador', { pfx: pfxTeste({ cnpj: '11444777000161' }).toString('base64'), senha: 'senha123' }, admin)).status, 400, 'e-CNPJ não serve como procurador');
      const chamadas = [];
      integra._setTransporte(async ({ url, headers, body }) => {
        chamadas.push({ url, headers, body });
        if (url.includes('/authenticate')) return { status: 200, json: { access_token: 'acc', jwt_token: 'jwt', expires_in: 1800 } };
        if (url.endsWith('/Apoiar') && body.pedidoDados.idSistema === 'AUTENTICAPROCURADOR') return { status: 200, json: { status: 200, mensagens: [{ codigo: '200', texto: 'Sucesso na execução.' }], dados: JSON.stringify({ autenticar_procurador_token: 'tok-proc-1', data_hora_expiracao: '2099-01-01T00:00:01' }) } };
        if (!headers.autenticar_procurador_token) return { status: 403, json: { status: 403, mensagens: [{ codigo: 'AcessoNegado-ICGERENCIADOR-022', texto: 'O autor do pedido de dados não tem procuração' }] } };
        return { status: 200, json: { status: 200, mensagens: [], dados: JSON.stringify({ periodos: [] }) } };
      });
      r = await req('POST', '/api/admin/portal/escritorio/integra/procurador', { pfx: pfxCpf.toString('base64'), senha: 'senha123' }, admin);
      assert.strictEqual(r.status, 200, JSON.stringify(r.json));
      assert.deepStrictEqual([r.json.teste.ok, r.json.procurador.nome, r.json.procurador.cpf], [true, 'MARIA PROCURADORA', '123.•••.•••-09']);
      const envioTermo = chamadas.find((c) => c.body && c.body.pedidoDados && c.body.pedidoDados.idSistema === 'AUTENTICAPROCURADOR');
      assert.deepStrictEqual([envioTermo.body.autorPedidoDados, envioTermo.body.pedidoDados.idServico], [{ numero: '12345678909', tipo: 1 }, 'ENVIOXMLASSINADO81']);
      assert.ok(Buffer.from(JSON.parse(envioTermo.body.pedidoDados.dados).xml, 'base64').toString('utf8').includes('<termoDeAutorizacao>'));
      chamadas.length = 0;
      await integra.declaracoesDoAno('11444777000161', '2026');
      const [primeira, segunda] = chamadas.filter((c) => c.url.endsWith('/Consultar'));
      assert.deepStrictEqual(primeira.body.autorPedidoDados, { numero: '24961340000147', tipo: 2 }, 'tenta primeiro como escritório');
      assert.deepStrictEqual([segunda.body.autorPedidoDados, segunda.headers.autenticar_procurador_token], [{ numero: '12345678909', tipo: 1 }, 'tok-proc-1'], 'repete como procurador com o token');
      assert.strictEqual((await req('DELETE', '/api/admin/portal/escritorio/integra/procurador', null, admin)).json.procurador, null);
      certificadoT.apaga(integra.ID_CERT);
      delete process.env.INTEGRA_CONSUMER_KEY; delete process.env.INTEGRA_CONSUMER_SECRET;
      integra._setTransporte(null);
      console.log('ok procurador');
    }
    r = await req('POST', `/api/admin/portal/apuracoes/${idAp}/2026-09/ajuste`, { extra: { servicos: '1.000,00' } }, admin);
    assert.strictEqual(r.json.linha.receita, 37500);
    r = await req('POST', `/api/admin/portal/apuracoes/${idAp}/2026-09/ajuste`, {}, admin);
    r = await req('POST', `/api/admin/portal/apuracoes/${idAp}/2026-09/aprovar`, null, admin);
    assert.strictEqual(r.json.linha.status, 'aprovada');
    assert.strictEqual(r.json.linha.valor, 2190);
    r = await req('POST', `/api/admin/portal/apuracoes/${idAp}/2026-09/das`, { pdf: 'https://exemplo.com/das.pdf', linhaDigitavel: '8566 0000 0219 0000' }, admin);
    assert.strictEqual(r.json.linha.status, 'das_disponivel');
    assert.ok(db.acha('usuarios', (x) => x.id === idAp).alertas[0].texto.includes('2.190,00'));
    assert.strictEqual((await req('POST', `/api/admin/portal/apuracoes/${idAp}/2026-09/ajuste`, { rbt12: 1 }, admin)).status, 409, 'depois do DAS não muda');
    assert.strictEqual((await req('POST', `/api/admin/portal/apuracoes/${idAp}/2026-09/pago`, null, admin)).json.linha.status, 'paga');
    r = await req('GET', '/api/admin/portal/apuracoes', null, admin);
    assert.ok(r.json.empresas.some((e) => e.id === idAp));
    assert.ok(!r.json.empresas.some((e) => e.cnpj === '43403653000124'), 'o próprio escritório (dono) fica de fora');
    // O cliente com login vê o próprio DAS
    assert.ok(Array.isArray((await req('GET', '/api/portal/das')).json.meses));
  }

  // Assistente (chat) do painel: IA simulada; consulta roda sozinha, ação espera o cartão ser confirmado
  {
    const chat = require('./portal/chat');
    const db = require('./portal/db');
    const sse = async (url, body) => {
      const r = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...admin }, body: JSON.stringify(body) });
      const t = await r.text();
      if (r.status !== 200) return { status: r.status, json: JSON.parse(t) };
      return { status: 200, eventos: t.split('\n\n').filter((p) => p.startsWith('data: ')).map((p) => JSON.parse(p.slice(6))) };
    };
    // Sem chave da IA: avisa que falta ligar
    assert.strictEqual((await req('GET', '/api/admin/portal/escritorio/assistente', null, admin)).json.ativo, false);
    assert.strictEqual((await sse('/api/admin/portal/escritorio/assistente/mensagem', { texto: 'oi' })).status, 503);
    const roteiro = [];
    const pedidos = [];
    chat._setCliente({ beta: { messages: { stream(p) {
      pedidos.push(JSON.parse(JSON.stringify(p)));
      const final = roteiro.shift()(p);
      return {
        async *[Symbol.asyncIterator]() {
          for (const b of final.content) {
            if (b.type === 'text') yield { type: 'content_block_delta', delta: { type: 'text_delta', text: b.text } };
            if (b.type === 'tool_use') yield { type: 'content_block_start', content_block: b };
          }
        },
        finalMessage: async () => final,
      };
    } } } });
    const ultimo = (p) => p.messages[p.messages.length - 1];
    const fim = (r) => r.eventos.find((e) => e.fim).conversa;
    // Anexo: só tipos aceitos; volta como imagem para a IA
    let a = await fetch(base + '/api/admin/portal/escritorio/assistente/anexos', { method: 'POST', headers: { ...admin, 'Content-Type': 'application/zip', 'x-nome': 'x.zip' }, body: Buffer.from('PK') });
    assert.strictEqual(a.status, 400);
    a = await fetch(base + '/api/admin/portal/escritorio/assistente/anexos', { method: 'POST', headers: { ...admin, 'Content-Type': 'image/png', 'x-nome': encodeURIComponent('cartão cnpj.png') }, body: Buffer.from([137, 80, 78, 71, 1, 2, 3]) });
    const anexo = await a.json();
    assert.strictEqual(anexo.nome, 'cartão cnpj.png');
    roteiro.push((p) => {
      assert.strictEqual(p.model, 'claude-opus-5-5');
      assert.ok(p.tools.some((t) => t.name === 'emitir_nfe'));
      const c = p.messages[0].content;
      assert.strictEqual(c[0].type, 'image', 'o anexo vai como imagem');
      assert.strictEqual(c[0].source.data, Buffer.from([137, 80, 78, 71, 1, 2, 3]).toString('base64'));
      return { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'tu1', name: 'listar_empresas', input: {} }] };
    });
    roteiro.push((p) => {
      const res = ultimo(p).content[0];
      assert.strictEqual(res.tool_use_id, 'tu1');
      assert.ok(JSON.parse(res.content).some((e) => e.id === idMaria), 'a consulta rodou sozinha com o login de quem pediu');
      return { stop_reason: 'tool_use', content: [{ type: 'text', text: 'Achei a empresa.' }, { type: 'tool_use', id: 'tu2', name: 'pedir_certidoes', input: { empresa_id: idMaria } }] };
    });
    let r2 = await sse('/api/admin/portal/escritorio/assistente/mensagem', { texto: 'Pede as certidões da Maria', anexos: [anexo.id] });
    let conv = fim(r2);
    assert.ok(r2.eventos.some((e) => e.texto === 'Achei a empresa.'));
    assert.ok(r2.eventos.some((e) => e.cartoes && e.cartoes[0].titulo === 'Pedir certidões negativas'));
    assert.strictEqual(conv.pendente, true);
    assert.ok(!db.acha('certidoes', (x) => x.empresaId === idMaria && x.status !== 'concluido'), 'nada acontece antes de confirmar');
    assert.deepStrictEqual(conv.itens.map((i) => i.quem), ['eu', 'ia', 'cartao']);
    assert.strictEqual(conv.itens[0].anexos[0].nome, 'cartão cnpj.png');
    // Confirmar: a ação roda e a IA recebe o resultado
    roteiro.push((p) => {
      const res = ultimo(p).content.find((b) => b.tool_use_id === 'tu2');
      assert.ok(!res.is_error, res.content);
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Pedido feito.' }] };
    });
    r2 = await sse(`/api/admin/portal/escritorio/assistente/${conv.id}/confirmar`, { decisoes: { tu2: true } });
    assert.ok(r2.eventos.some((e) => e.acao && e.acao.ok && /certidões/.test(e.acao.texto)));
    assert.ok(db.acha('certidoes', (x) => x.empresaId === idMaria && x.status !== 'concluido'), 'certidões pedidas depois do sim');
    conv = fim(r2);
    assert.deepStrictEqual(conv.itens.map((i) => i.quem), ['eu', 'ia', 'acao', 'ia']);
    assert.strictEqual((await sse(`/api/admin/portal/escritorio/assistente/${conv.id}/confirmar`, { decisoes: {} })).status, 409);
    // Entrada inválida volta como erro para a IA; cartão não confirmado + nova mensagem = "não fez"
    roteiro.push(() => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'tu3', name: 'emitir_nfse', input: { empresa_id: idMaria, documento_cliente: '52998224725', descricao: 'x' } }] }));
    roteiro.push((p) => {
      assert.ok(ultimo(p).content[0].is_error && /valor/.test(ultimo(p).content[0].content));
      return { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'tu4', name: 'gerar_guia_das', input: { empresa_id: idMaria, competencia: '2026-11' } }] };
    });
    r2 = await sse('/api/admin/portal/escritorio/assistente/mensagem', { conversa: conv.id, texto: 'Emite nota e gera o DAS' });
    assert.strictEqual(fim(r2).pendente, true);
    roteiro.push((p) => {
      const c = ultimo(p).content;
      assert.ok(c[0].tool_use_id === 'tu4' && c[0].is_error, 'cartão sem resposta vira "não fez"');
      assert.strictEqual(c[c.length - 1].text, 'Na verdade, deixa para amanhã');
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Combinado.' }] };
    });
    r2 = await sse('/api/admin/portal/escritorio/assistente/mensagem', { conversa: conv.id, texto: 'Na verdade, deixa para amanhã' });
    assert.strictEqual(fim(r2).pendente, false);
    // Lista e anexo só para quem criou
    const lista = (await req('GET', '/api/admin/portal/escritorio/assistente', null, admin)).json;
    assert.strictEqual(lista.ativo, true);
    assert.ok(lista.conversas.some((c) => c.id === conv.id && c.titulo === 'Pede as certidões da Maria'));
    assert.strictEqual((await fetch(`${base}/api/admin/portal/escritorio/assistente/anexos/${anexo.id}`, { headers: admin })).status, 200);
    assert.strictEqual((await req('GET', `/api/admin/portal/escritorio/assistente/${conv.id}`)).status, 401, 'sem login não lê');
    assert.strictEqual(roteiro.length, 0);
    chat._setCliente(null);
    db.remove('certidoes', (x) => x.empresaId === idMaria);
    console.log('ok assistente (chat)');
  }

  // Pró-labore: cálculo, Fator R no DAS, prazos, cadastro e Assistente
  {
    const pl = require('./portal/prolabore');
    const apu = require('./portal/apuracao');
    const db = require('./portal/db');
    const V = pl.valoresDe(2026);
    // INSS 11% até o teto; IR pela tabela com o desconto simplificado e a redução de 2026
    let c = pl.calculaSocio(2 * V.salarioMinimo, 0, V);
    assert.deepStrictEqual([c.bruto, c.inss, c.irrf, c.liquido], [3242, 356.62, 0, 2885.38]);
    c = pl.calculaSocio(6000, 0, V);
    assert.deepStrictEqual([c.inss, c.baseIr, c.irTabela, c.reducao, c.irrf], [660, 5340, 559.77, 179.75, 380.02]);
    c = pl.calculaSocio(12000, 2, V);
    assert.strictEqual(c.inss, 932.31, 'INSS limitado ao teto');
    assert.strictEqual(c.simplificado, false, 'INSS + dependentes vence o simplificado');
    assert.strictEqual(pl.valoresDe(2031).desatualizado, true);
    // Empregado: INSS progressivo até o teto, FGTS 8%
    c = pl.calculaEmpregado(2500, 0, V);
    assert.deepStrictEqual([c.inss, c.irrf, c.fgts, c.liquido], [200.69, 0, 200, 2299.31]);
    assert.strictEqual(pl.calculaEmpregado(9000, 0, V).inss, 988.09);
    // Empresa de TI no Simples (sujeita ao Fator R), 2 sócios da Receita
    const u0 = db.insere('usuarios', { nome: 'TI TESTE', cnpj: '45723174000110', gerenciado: true, alertas: [], empresa: { razaoSocial: 'TI TESTE LTDA', cnae: '6201501', simples: true, mei: false, abertura: '2020-01-10', socios: [{ nome: 'ANA LIMA', qualificacao: 'Sócio-Administrador' }, { nome: 'BRUNO LIMA', qualificacao: 'Sócio' }] } });
    const bPl = `/api/admin/portal/escritorio/empresas/${u0.id}/prolabore`;
    r = await req('GET', bPl, null, admin);
    assert.strictEqual(r.json.config, null);
    assert.deepStrictEqual(r.json.sociosReceita.map((x) => x.nome), ['ANA LIMA', 'BRUNO LIMA']);
    assert.strictEqual((await req('POST', `${bPl}/simular`, { socios: [{ nome: '' }] }, admin)).status, 400);
    r = await req('POST', `${bPl}/simular`, { socios: [{ nome: 'ANA LIMA', salariosMinimos: 2 }], rbt12: 300000 }, admin);
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    let fr = r.json.calculo.fatorR;
    assert.deepStrictEqual([fr.anexo, fr.fator, r.json.calculo.empresa.cpp], ['V', 0.1297, 0], 'Simples (anexo III/V): sem INSS patronal');
    assert.strictEqual(fr.minimo.totalMensal, 7000);
    assert.ok(fr.economiaMes > 0 && fr.dasV > fr.dasIII);
    // Salva com 5 SM: o DAS dos serviços passa a usar o Fator R
    r = await req('PUT', bPl, { socios: [{ nome: 'ANA LIMA', salariosMinimos: 5, dependentes: 1 }] }, admin);
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    let u = db.acha('usuarios', (x) => x.id === u0.id);
    assert.strictEqual(u.prolabore.socios[0].salariosMinimos, 5);
    const meses = {};
    for (let m = 1; m <= 12; m++) meses[`2025-${String(m).padStart(2, '0')}`] = { servicos: 25000, mercadorias: 0, transporte: 0, notas: [] };
    meses['2026-01'] = { servicos: 25000, mercadorias: 0, transporte: 0, notas: [] };
    let calc = apu.calcula(u, '2026-01', meses);
    assert.strictEqual(calc.rbt12, 300000);
    assert.strictEqual(calc.partes[0].anexo, 'III', '5 SM × 12 = 97.260 ÷ 300.000 = 32%');
    assert.ok(calc.fatorR && calc.fatorR.fator > 0.28 && calc.avisos.some((a) => /Fator R/.test(a)));
    db.atualiza('usuarios', u.id, { prolabore: { ...u.prolabore, socios: [{ nome: 'ANA LIMA', salariosMinimos: 2, dependentes: 0 }] } });
    u = db.acha('usuarios', (x) => x.id === u0.id);
    assert.strictEqual(apu.calcula(u, '2026-01', meses).partes[0].anexo, 'V');
    assert.strictEqual(apu.calcula(u, '2026-01', meses, { anexos: { servicos: 'III' } }).partes[0].anexo, 'III', 'o contador ainda pode forçar o anexo');
    db.atualiza('usuarios', u.id, { prolabore: { ...u.prolabore, inicio: '2025-10' } });
    u = db.acha('usuarios', (x) => x.id === u0.id);
    assert.strictEqual(apu.calcula(u, '2026-01', meses).fatorR.folha12, 9726, 'só os meses desde o início do pró-labore');
    // Sem pró-labore, o DAS segue o anexo padrão (III)
    assert.strictEqual(apu.calcula({ ...u, prolabore: null }, '2026-01', meses).partes[0].anexo, 'III');
    // Funcionário na mesma tela: entra no custo, na guia, no FGTS e no Fator R (com 13º)
    r = await req('POST', `${bPl}/simular`, { socios: [{ nome: 'ANA LIMA', salariosMinimos: 2 }], empregados: [{ nome: 'JOANA', salario: 2500 }], rbt12: 300000 }, admin);
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    let em = r.json.calculo.empresa;
    assert.deepStrictEqual([em.salarios, em.fgts, em.guiaInss, r.json.calculo.empregados[0].custo], [2500, 200, 557.31, 3225]);
    assert.strictEqual(r.json.calculo.fatorR.minimo.totalMensal, 4075, '7.000 − 2.500 × 1,08 × 13/12');
    assert.strictEqual((await req('POST', `${bPl}/simular`, { empregados: [{ nome: 'SEM SALARIO' }] }, admin)).status, 400);
    r = await req('POST', `${bPl}/simular`, { empregados: [{ nome: 'JOANA', salario: 2500 }] }, admin);
    assert.strictEqual(r.status, 200, 'só funcionários, sem pró-labore');
    // Prazos: eSocial (dia 15) e DCTFWeb (dia 20) entram na agenda da empresa
    r = await req('GET', `/api/admin/portal/escritorio/empresas/${u0.id}/obrigacoes?de=2026-12&ate=2026-12`, null, admin);
    assert.ok(r.json.itens.some((x) => /INSS e IRRF do pró-labore/.test(x.titulo)) && r.json.itens.some((x) => /eSocial do pró-labore/.test(x.titulo)), JSON.stringify(r.json.itens.map((x) => x.titulo)));
    db.atualiza('usuarios', u0.id, { prolabore: { ...db.acha('usuarios', (x) => x.id === u0.id).prolabore, empregados: [{ nome: 'JOANA', salario: 2500, dependentes: 0 }] } });
    r = await req('GET', `/api/admin/portal/escritorio/empresas/${u0.id}/obrigacoes?de=2026-12&ate=2026-12`, null, admin);
    assert.ok(r.json.itens.some((x) => /FGTS Digital/.test(x.titulo)) && r.json.itens.some((x) => /eSocial da folha/.test(x.titulo)), 'com funcionário: FGTS e eSocial');
    assert.strictEqual((await req('DELETE', bPl, null, admin)).status, 200);
    assert.strictEqual(db.acha('usuarios', (x) => x.id === u0.id).prolabore, null);
    // Fora do Simples: 20% de INSS patronal; cadastro já com pró-labore para o sócio administrador
    const jaTinha = db.acha('usuarios', (x) => x.cnpj === '11222333000181');
    if (jaTinha) db.atualiza('usuarios', jaTinha.id, { cnpj: '00000000000000' });
    r = await req('POST', '/api/admin/portal/empresas', { cnpj: '11.222.333/0001-81', prolabore: { salariosMinimos: 3 } }, admin);
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.deepStrictEqual(r.json.prolabore.config.socios.map((x) => [x.nome, x.salariosMinimos]), [['JOAO DA SILVA', 3]]);
    assert.strictEqual(r.json.prolabore.calculo.empresa.cpp, 972.6, '20% de 4.863');
    assert.strictEqual(r.json.prolabore.calculo.fatorR, null);
    const idPad = r.json.usuario.id;
    // Comércio/indústria sem serviço: salva a configuração sem código de serviço
    r = await req('POST', `/api/admin/portal/assinantes/${idPad}/fiscal`, { codigoMunicipio: '3509502', codigoServico: '', whatsapp: '11999990000' }, admin);
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.strictEqual((await req('POST', `/api/admin/portal/assinantes/${idPad}/fiscal`, { codigoMunicipio: '3509502', codigoServico: '0107' }, admin)).status, 400, 'código incompleto');
    // Preencher todas: só mexe em quem não tem código; padaria (CNAE 1091) fica na lista "sem serviço"
    const fiscaisAntes = db.lista('usuarios', (x) => x.id !== idPad).map((x) => [x.id, x.fiscal]);
    for (const [id, f] of fiscaisAntes) db.atualiza('usuarios', id, { fiscal: { ...(f || {}), codigoMunicipio: (f && f.codigoMunicipio) || '3552205', codigoServico: (f && f.codigoServico) || '010701' } });
    r = await req('POST', '/api/admin/portal/escritorio/preencher-codigos', null, admin);
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.deepStrictEqual(r.json.semServico.map((x) => x.id), [idPad]);
    assert.strictEqual(db.acha('usuarios', (x) => x.id === idPad).fiscal.preenchimento.semServico, true);
    for (const [id, f] of fiscaisAntes) db.atualiza('usuarios', id, { fiscal: f });
    // Assistente: calcular_prolabore roda direto; definir_prolabore mostra cartão e só salva no sim
    const chat = require('./portal/chat');
    const roteiro = [];
    const pedidos = [];
    chat._setCliente({ beta: { messages: { stream(p) {
      pedidos.push(JSON.parse(JSON.stringify(p)));
      const final = roteiro.shift()();
      return { async *[Symbol.asyncIterator]() {}, finalMessage: async () => final };
    } } } });
    const sse = async (url, body) => {
      const t = await (await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...admin }, body: JSON.stringify(body) })).text();
      return t.split('\n\n').filter((p) => p.startsWith('data: ')).map((p) => JSON.parse(p.slice(6)));
    };
    roteiro.push(() => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'p1', name: 'calcular_prolabore', input: { empresa_id: u0.id, salarios_minimos: 2, rbt12: 300000 } }] }));
    roteiro.push(() => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'p2', name: 'definir_prolabore', input: { empresa_id: u0.id, salarios_minimos: 3 } }] }));
    let ev = await sse('/api/admin/portal/escritorio/assistente/mensagem', { texto: 'Pró-labore da TI com 2 salários mínimos' });
    const conv = ev.find((e) => e.fim).conversa;
    const ultimaMsg = pedidos[1].messages[pedidos[1].messages.length - 1];
    const dadosCalc = JSON.parse(ultimaMsg.content.find((b) => b.tool_use_id === 'p1').content);
    assert.deepStrictEqual([dadosCalc.socios[0].nome, dadosCalc.socios[0].bruto, dadosCalc.fator_r.anexo], ['ANA LIMA', 3242, 'V']);
    const card = ev.find((e) => e.cartoes).cartoes[0];
    assert.ok(/pró-labore/i.test(card.titulo) && card.linhas.some((l) => /ANA LIMA/.test(l[0]) && /3 SM/.test(l[1])), JSON.stringify(card));
    assert.ok(!db.acha('usuarios', (x) => x.id === u0.id).prolabore, 'nada salvo antes do sim');
    roteiro.push(() => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Salvo.' }] }));
    ev = await sse(`/api/admin/portal/escritorio/assistente/${conv.id}/confirmar`, { decisoes: { p2: true } });
    const conv2 = conv;
    assert.ok(ev.some((e) => e.acao && e.acao.ok && /Folha salva/.test(e.acao.texto)), JSON.stringify(ev));
    assert.strictEqual(db.acha('usuarios', (x) => x.id === u0.id).prolabore.socios[0].salariosMinimos, 3);
    // Funcionário pelo Assistente: mantém os sócios salvos e mostra o custo no cartão
    roteiro.push(() => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'p3', name: 'definir_prolabore', input: { empresa_id: u0.id, funcionarios: [{ nome: 'JOANA SOUZA', salario: 2200 }] } }] }));
    ev = await sse('/api/admin/portal/escritorio/assistente/mensagem', { conversa: conv2.id, texto: 'Cadastra a Joana com 2.200' });
    const card2 = ev.find((e) => e.cartoes).cartoes[0];
    assert.ok(card2.linhas.some((l) => l[0] === 'JOANA SOUZA' && /FGTS R\$\s?176,00/.test(l[1])), JSON.stringify(card2.linhas));
    roteiro.push(() => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Feito.' }] }));
    await sse(`/api/admin/portal/escritorio/assistente/${conv2.id}/confirmar`, { decisoes: { p3: true } });
    const salvo = db.acha('usuarios', (x) => x.id === u0.id).prolabore;
    assert.deepStrictEqual([salvo.socios.length, salvo.empregados.map((x) => x.nome)], [1, ['JOANA SOUZA']]);
    assert.strictEqual(roteiro.length, 0);
    chat._setCliente(null);
    db.remove('usuarios', (x) => x.id === u0.id || x.id === idPad);
    if (jaTinha) db.atualiza('usuarios', jaTinha.id, { cnpj: '11222333000181' });
    console.log('ok pró-labore');
  }

  // eSocial: pró-labore e funcionário no ambiente de testes, com o eSocial simulado
  {
    const esocialT = require('./portal/esocial');
    const fluxoT = require('./portal/esocial-fluxo');
    const certT = require('./portal/certificado');
    const { pfxTeste } = require('./teste-xml-util');
    const crypto = require('crypto');
    const cnpjEs = '45997418000153';
    const uEs = db.insere('usuarios', {
      nome: 'ESOCIAL TESTE LTDA', email: 'esocial@ex.com', cnpj: cnpjEs, alertas: [], empresa: { razao: 'ESOCIAL TESTE LTDA', simples: true, cnae: '6201501' },
      prolabore: {
        inicio: '2026-01',
        socios: [{ nome: 'ANA SOCIA', cpf: '52998224725', nascimento: '1980-05-01', cbo: '121010', salariosMinimos: 2, valor: null, dependentes: 0 }],
        empregados: [{ nome: 'JOAO FUNC', cpf: '11144477735', nascimento: '1995-03-10', sexo: 'M', racaCor: '3', grauInstr: '07', admissao: '2026-10-01', cargo: 'Auxiliar administrativo', cbo: '411005', horasSemana: 44, jornada: 'Seg a sex 8h-17h', salario: 2000, dependentes: 1 }],
      },
    });
    certT.guarda(uEs.id, pfxTeste({ cnpj: cnpjEs }), 'senha123');
    fluxoT._setEspera(async () => {});
    const lotesEs = [];
    let recusaAdmissao = true;
    let limpeza = false;
    const verificaAssinatura = (ev) => {
      const sem = ev.replace(/<Signature xmlns="http:\/\/www\.w3\.org\/2000\/09\/xmldsig#">[\s\S]*<\/Signature>/, '');
      const dig = ev.match(/<DigestValue>([^<]+)<\/DigestValue>/)[1];
      assert.strictEqual(crypto.createHash('sha256').update(sem, 'utf8').digest('base64'), dig, 'digest do evento');
      const si = ev.match(/<SignedInfo[\s\S]*<\/SignedInfo>/)[0];
      const cert = `-----BEGIN CERTIFICATE-----\n${ev.match(/<X509Certificate>([^<]+)</)[1]}\n-----END CERTIFICATE-----`;
      assert.ok(crypto.createVerify('RSA-SHA256').update(si, 'utf8').verify(cert, ev.match(/<SignatureValue>([^<]+)</)[1], 'base64'), 'assinatura do evento');
      assert.ok(/<\/Signature><\/eSocial>$/.test(ev), 'assinatura no fim do evento');
    };
    const soap = (corpo) => `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><R><Result>${corpo}</Result></R></s:Body></s:Envelope>`;
    esocialT._setTransporte(async ({ url, headers, body, pfx }) => {
      assert.ok(url.includes('producaorestrita'), url);
      assert.ok(pfx && headers.SOAPAction);
      if (url.includes('enviarloteeventos')) {
        const grupo = body.match(/grupo="(\d)"/)[1];
        const eventos = [...body.matchAll(/<evento Id="([^"]+)">([\s\S]*?<\/eSocial>)<\/evento>/g)].map((m) => ({ id: m[1], xml: m[2], tipo: m[2].match(/<(evt\w+) Id=/)[1] }));
        eventos.forEach((e) => verificaAssinatura(e.xml));
        assert.ok(body.includes(`<ideTransmissor><tpInsc>1</tpInsc><nrInsc>${cnpjEs}</nrInsc></ideTransmissor>`));
        assert.ok(body.includes('<ideEmpregador><tpInsc>1</tpInsc><nrInsc>45997418</nrInsc></ideEmpregador>'));
        const protocolo = `1.2.202612.${lotesEs.length + 1}`;
        lotesEs.push({ grupo, eventos, protocolo });
        return { status: 200, texto: soap(`<eSocial xmlns="http://www.esocial.gov.br/schema/lote/eventos/envio/retornoEnvio/v1_1_0"><retornoEnvioLoteEventos><ideEmpregador><tpInsc>1</tpInsc></ideEmpregador><status><cdResposta>201</cdResposta><descResposta>Lote recebido com sucesso.</descResposta></status><dadosRecepcaoLote><protocoloEnvio>${protocolo}</protocoloEnvio></dadosRecepcaoLote></retornoEnvioLoteEventos></eSocial>`) };
      }
      const protocolo = body.match(/<protocoloEnvio>([^<]+)</)[1];
      const lote = lotesEs.find((l) => l.protocolo === protocolo);
      const evs = lote.eventos.map((e, i) => {
        const nega = (e.tipo === 'evtAdmissao' && recusaAdmissao) || (limpeza && e.tipo === 'evtInfoEmpregador');
        const proc = limpeza && e.tipo === 'evtInfoEmpregador'
          ? '<cdResposta>401</cdResposta><descResposta>Lote processado.</descResposta><ocorrencias><ocorrencia><tipo>3</tipo><codigo>1012</codigo><descricao>Empregador removido com sucesso da base de dados da Producao Restrita do eSocial</descricao></ocorrencia></ocorrencias>'
          : nega ? '<cdResposta>401</cdResposta><descResposta>Evento com erro.</descResposta><ocorrencias><ocorrencia><tipo>1</tipo><codigo>536</codigo><descricao>CBO inválido para o cargo.</descricao><localizacao>/eSocial/evtAdmissao</localizacao></ocorrencia></ocorrencias>'
            : '<cdResposta>201</cdResposta><descResposta>Sucesso.</descResposta>';
        return `<evento Id="${e.id}"><retornoEvento><eSocial><retornoEvento Id="${e.id}"><processamento>${proc}</processamento>${nega ? '' : `<recibo><nrRecibo>1.1.000000000000${protocolo.slice(-2)}${i}</nrRecibo></recibo>`}</retornoEvento></eSocial></retornoEvento></evento>`;
      }).join('');
      return { status: 200, texto: soap(`<eSocial><retornoProcessamentoLoteEventos><status><cdResposta>201</cdResposta><descResposta>Lote processado com sucesso.</descResposta></status><retornoEventos>${evs}</retornoEventos></retornoProcessamentoLoteEventos></eSocial>`) };
    });
    const base = `/api/admin/portal/escritorio/empresas/${uEs.id}/esocial`;
    let r = await req('GET', `${base}?comp=2026-11`, null, admin);
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.json.config.ambiente, 'testes');
    assert.strictEqual(r.json.certificado.fonte, 'empresa');
    assert.ok(r.json.pendencias.some((p) => /sindicato/.test(p)), JSON.stringify(r.json.pendencias));
    r = await req('POST', `${base}/enviar`, { comp: '2026-11' }, admin);
    assert.strictEqual(r.json.resultado.status, 'pendente');
    assert.strictEqual(lotesEs.length, 0);
    r = await req('PUT', base, { comp: '2026-11', ambiente: 'testes', inicio: '2026-11', sindicato: '12.345.678/0001-95', automatico: true }, admin);
    assert.deepStrictEqual([r.json.pendencias, r.json.config.automatico, r.json.config.classTrib, r.json.config.fpas], [[], false, '01', '515']);
    // 1º envio: empregador, tabelas e a admissão (recusada pelo eSocial)
    r = await req('POST', `${base}/enviar`, { comp: '2026-11' }, admin);
    assert.ok(r.json.resultado, JSON.stringify(r.json));
    assert.strictEqual(r.json.resultado.status, 'erro', JSON.stringify(r.json.resultado));
    assert.strictEqual(r.json.resultado.etapa, 'admissoes');
    assert.ok(r.json.resultado.erros.some((x) => /536 CBO inválido/.test(x)), JSON.stringify(r.json.resultado.erros));
    assert.deepStrictEqual(lotesEs.map((l) => [l.grupo, l.eventos.map((e) => e.tipo).join(',')]), [['1', 'evtInfoEmpregador'], ['1', 'evtTabEstab,evtTabRubrica,evtTabRubrica,evtTabRubrica,evtTabRubrica,evtTabLotacao'], ['2', 'evtAdmissao']]);
    const s1000 = lotesEs[0].eventos[0].xml;
    assert.ok(s1000.includes('<tpAmb>2</tpAmb>') && s1000.includes('<classTrib>01</classTrib>') && s1000.includes('<iniValid>2026-11</iniValid>'));
    assert.ok(/Id="ID1459974180000002\d{13}\d{5}"/.test(s1000) && s1000.match(/Id="([^"]+)"/)[1].length === 36);
    const adm = lotesEs[2].eventos[0].xml;
    for (const t of ['<cpfTrab>11144477735</cpfTrab>', '<dtAdm>2026-10-01</dtAdm>', '<cadIni>S</cadIni>', '<cnpjSindCategProf>12345678000195</cnpjSindCategProf>', '<vrSalFx>2000.00</vrSalFx>', '<codCateg>101</codCateg>', '<matricula>VJ11144477735</matricula>', '<racaCor>3</racaCor>', '<grauInstr>07</grauInstr>']) assert.ok(adm.includes(t), t);
    const sit = r.json.situacao.etapas.find((e) => e.etapa === 'admissoes');
    assert.strictEqual(sit.estado, 'erro');
    // Sem mudar nada, não reenvia o mesmo lote recusado
    r = await req('POST', `${base}/enviar`, { comp: '2026-11' }, admin);
    assert.deepStrictEqual([r.json.resultado.status, lotesEs.length], ['erro', 3]);
    // Corrigido: admissão aceita, remuneração, pagamento do pró-labore e fechamento
    recusaAdmissao = false;
    const plEs = db.acha('usuarios', (x) => x.id === uEs.id).prolabore;
    db.atualiza('usuarios', uEs.id, { prolabore: { ...plEs, empregados: [{ ...plEs.empregados[0], cbo: '411010' }] } });
    r = await req('POST', `${base}/enviar`, { comp: '2026-11' }, admin);
    assert.strictEqual(r.json.resultado.status, 'concluido', JSON.stringify(r.json.resultado));
    assert.deepStrictEqual(lotesEs.slice(3).map((l) => [l.grupo, l.eventos.map((e) => e.tipo).join(',')]), [['2', 'evtAdmissao'], ['3', 'evtRemun,evtRemun'], ['3', 'evtPgtos'], ['3', 'evtFechaEvPer']]);
    const remSocio = lotesEs[4].eventos.find((e) => e.xml.includes('52998224725')).xml;
    for (const t of ['<perApur>2026-11</perApur>', '<codCateg>723</codCateg>', '<nmTrab>ANA SOCIA</nmTrab>', '<codRubr>PROLABORE</codRubr>', '<codCBO>121010</codCBO>', '<ideDmDev>202611PL</ideDmDev>']) assert.ok(remSocio.includes(t), t);
    const remFunc = lotesEs[4].eventos.find((e) => e.xml.includes('11144477735')).xml;
    for (const t of ['<codCateg>101</codCateg>', '<matricula>VJ11144477735</matricula>', '<vrRubr>2000.00</vrRubr>', '<grauExp>1</grauExp>']) assert.ok(remFunc.includes(t), t);
    assert.ok(!remFunc.includes('infoComplem'));
    const pgNov = lotesEs[5].eventos[0].xml;
    assert.ok(pgNov.includes('<cpfBenef>52998224725</cpfBenef>') && pgNov.includes('<perRef>2026-11</perRef>') && pgNov.includes('<dtPgto>2026-11-30</dtPgto>'), pgNov);
    assert.ok(lotesEs[6].eventos[0].xml.includes('<evtRemun>S</evtRemun><evtPgtos>S</evtPgtos>'));
    r = await req('GET', `${base}?comp=2026-11`, null, admin);
    assert.ok(r.json.etapas.every((e) => e.estado === 'ok'), JSON.stringify(r.json.etapas));
    assert.strictEqual(r.json.etapas.find((e) => e.etapa === 'remuneracao').aceitos.length, 2);
    // Dezembro: o salário de novembro pago no 5º dia útil de dezembro entra no S-1210 de dezembro
    const rDez = await fluxoT.avanca(db.acha('usuarios', (x) => x.id === uEs.id), '2026-12', { hoje: '2027-01-06' });
    assert.strictEqual(rDez.status, 'concluido', JSON.stringify(rDez));
    assert.deepStrictEqual(lotesEs.slice(7).map((l) => l.eventos.map((e) => e.tipo).join(',')), ['evtRemun,evtRemun', 'evtPgtos,evtPgtos', 'evtFechaEvPer']);
    const pgFunc = lotesEs[8].eventos.find((e) => e.xml.includes('11144477735')).xml;
    assert.ok(pgFunc.includes('<perApur>2026-12</perApur>') && pgFunc.includes('<perRef>2026-11</perRef>') && pgFunc.includes('<ideDmDev>202611SAL</ideDmDev>') && pgFunc.includes('<dtPgto>2026-12-07</dtPgto>'), pgFunc);
    // Nada mais a enviar: não manda de novo
    assert.strictEqual((await fluxoT.avanca(db.acha('usuarios', (x) => x.id === uEs.id), '2026-12', { hoje: '2027-01-06' })).status, 'concluido');
    assert.strictEqual(lotesEs.length, 10);
    // Apagar os testes da produção restrita (S-1000 com classTrib 00)
    limpeza = true;
    r = await req('POST', `${base}/limpar-testes`, {}, admin);
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.ok(lotesEs[10].eventos[0].xml.includes('<classTrib>00</classTrib>'));
    assert.strictEqual(db.lista('esocial', (x) => x.usuarioId === uEs.id).length, 0);
    // Produção só com a escolha explícita; o envio automático só vale em produção
    r = await req('PUT', base, { ambiente: 'producao', inicio: '2026-11', sindicato: '12345678000195', automatico: true }, admin);
    assert.deepStrictEqual([r.json.config.ambiente, r.json.config.automatico], ['producao', true]);
    esocialT._setTransporte(null);
    fluxoT._setEspera(null);
    certT.apaga(uEs.id);
    db.remove('usuarios', (x) => x.id === uEs.id);
    console.log('ok esocial');
  }

  // Login e saída
  await req('POST', '/api/portal/sair');
  assert.strictEqual((await req('GET', '/api/portal/eu')).status, 401);
  assert.strictEqual((await req('POST', '/api/portal/login', { email: 'maria@ex.com', senha: 'errada' })).status, 401);
  assert.strictEqual((await req('POST', '/api/portal/login', { email: 'maria@ex.com', senha: '12345678' })).status, 200);

  // Corpo enviado à Focus (NFS-e Nacional) com os campos da documentação
  const corpo = notas.corpoDps({ id: 'x', numeroDps: 7, descricao: 'Serviço', valor: 100, tomador: { cnpj: '11222333000181' } }, { cnpj: '43403653000124', fiscal: { codigoMunicipio: '3552205', codigoServico: '010701' }, empresa: { simples: true } });
  assert.strictEqual(corpo.codigo_municipio_emissora, 3552205);
  assert.strictEqual(corpo.codigo_opcao_simples_nacional, 3);
  assert.strictEqual(corpo.numero_dps, 7);
  assert.strictEqual(corpo.cnpj_tomador, '11222333000181');

  srv.close();
  await new Promise((ok) => setTimeout(ok, 50));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('ok portal');
})().catch((e) => { console.error(e); process.exit(1); });
