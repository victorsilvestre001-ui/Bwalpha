// Contrato de prestação de serviços contábeis gerado pelo site: quadro-resumo por plano + condições gerais
// iguais para todos. Aqui ficam o texto, a impressão digital (SHA-256) do que o cliente leu e o PDF assinado.
// Mudou qualquer cláusula? Troque VERSAO: cada contrato guarda o texto e a versão que foram aceitos.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const PDFDocument = require('pdfkit');
const { DADOS_DIR } = require('./pgfn/formato');
const canais = require('./portal/canais');

const VERSAO = '2026-12-15';
const VALOR_FUNCIONARIO = 39;
const arqConfig = () => process.env.ARQ_CONTRATO_CONFIG || path.join(DADOS_DIR, 'contrato-config.json');

const so = (v) => String(v || '').replace(/\D/g, '');
const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\s/g, ' ');
const fmtCpf = (v) => so(v).replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
const fmtCnpj = (v) => so(v).replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
const fmtFone = (v) => so(v).replace(/^55(?=\d{10,11}$)/, '').replace(/^(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3');
const dataHora = (iso) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'medium' });
const competencia = (iso) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', month: '2-digit', year: 'numeric' });
const textoEndereco = (e = {}) => [[e.logradouro, e.numero].filter(Boolean).join(', '), e.complemento, e.bairro, [e.municipio, e.uf].filter(Boolean).join('/'), e.cep && `CEP ${so(e.cep).replace(/^(\d{5})(\d{3})$/, '$1-$2')}`].filter(Boolean).join(', ');

// ---------- dados do escritório que só a equipe pode preencher ----------
const CAMPOS = { crc: '', responsavel: '', crcResponsavel: '', diaVencimento: 10, revisado: false, ativo: false };
function leConfig() {
  try { return { ...CAMPOS, ...JSON.parse(fs.readFileSync(arqConfig(), 'utf8')) }; } catch { return { ...CAMPOS }; }
}
function gravaConfig(b = {}) {
  const t = (v) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 120);
  const c = { crc: t(b.crc), responsavel: t(b.responsavel), crcResponsavel: t(b.crcResponsavel), diaVencimento: Math.min(28, Math.max(1, parseInt(b.diaVencimento, 10) || 10)), revisado: b.revisado === true, ativo: b.ativo === true };
  fs.mkdirSync(path.dirname(arqConfig()), { recursive: true });
  fs.writeFileSync(arqConfig() + '.tmp', JSON.stringify(c, null, 1));
  fs.renameSync(arqConfig() + '.tmp', arqConfig());
  return c;
}
const canaisCodigo = () => [canais.codigoWhatsappAtivo() && 'whatsapp', canais.emailAtivo() && 'email'].filter(Boolean);
// O que falta para a assinatura pelo site funcionar. Enquanto houver pendência, o site segue no fluxo antigo.
function pendencias(c = leConfig()) {
  return [
    !c.crc && 'Número do CRC do escritório',
    !(c.responsavel && c.crcResponsavel) && 'Nome e CRC do responsável técnico',
    !c.revisado && 'Revisão do texto por um advogado',
    !canaisCodigo().length && 'Envio de e-mail ou WhatsApp configurado no servidor, para mandar o código',
  ].filter(Boolean);
}
const ativa = (c = leConfig()) => c.ativo && !pendencias(c).length;

// ---------- texto ----------
const INCLUSOS = {
  mensal_mei: 'Guia DAS todo mês no WhatsApp; declaração anual (DASN-SIMEI); alerta do limite de faturamento; certidões quando precisar',
  mensal_simples: 'Apuração do Simples (PGDAS-D) e guias; pró-labore; DEFIS, DCTFWeb, eSocial e FGTS Digital; balanço e relatórios; atendimento com o contador',
  mensal_presumido: 'Escrituração contábil e fiscal; ECD, ECF, EFD-Contribuições e Reinf; folha de pagamento e obrigações trabalhistas; planejamento tributário anual; reuniões de resultado',
};
const NOMES = { mensal_mei: 'Acompanhamento mensal MEI', mensal_simples: 'Contabilidade mensal Simples Nacional', mensal_presumido: 'Contabilidade mensal Lucro Presumido / Real' };

function condicoes(dia, cidade) {
  return [
    ['Cláusula 1. Objeto', ['1.1. A CONTRATADA presta à CONTRATANTE os serviços do quadro-resumo, que faz parte deste contrato.', '1.2. Serviço fora do quadro-resumo é cobrado à parte, pela tabela publicada no site. Só começa depois que a CONTRATANTE aprovar o valor por escrito, inclusive por WhatsApp ou pelo aplicativo.', '1.3. A regularização de períodos anteriores ao início da responsabilidade não está inclusa.']],
    ['Cláusula 2. Contratação automática e conferência', ['2.1. O contrato é gerado pelo site com os dados informados pela CONTRATANTE e vale a partir do aceite eletrônico.', '2.2. Em até 5 dias úteis depois de receber o cadastro completo, a CONTRATADA confere os dados. Ela pode encerrar o contrato, sem custo para a CONTRATANTE e com devolução do que foi pago, se:', ['os dados ou documentos forem falsos, ou quem aceitou não representar a empresa;', 'a empresa não se enquadrar no plano escolhido;', 'a atividade exigir serviço que a CONTRATADA não presta.'], '2.3. No caso de enquadramento errado, a CONTRATADA pode oferecer o plano correto. A mudança só vale com novo aceite.', '2.4. Os prazos dos serviços começam quando a CONTRATANTE entregar os documentos, a procuração eletrônica e os acessos necessários.']],
    ['Cláusula 3. Empresa em abertura', ['3.1. Se a empresa ainda não tiver CNPJ, o futuro sócio contrata em nome próprio e se compromete a fazer a empresa assumir o contrato.', '3.2. Quando o CNPJ for emitido, a empresa passa a ser a CONTRATANTE, por termo aceito pelo sócio administrador no aplicativo.', '3.3. A aprovação do nome, do endereço e da atividade depende dos órgãos públicos. A CONTRATADA não garante o prazo nem o resultado desses órgãos.']],
    ['Cláusula 4. Obrigações da CONTRATADA', [['Prestar os serviços com zelo, dentro da lei e das normas do Conselho Federal de Contabilidade.', 'Apurar os tributos e enviar as guias antes do vencimento, quando receber as informações no prazo.', 'Entregar as declarações das competências sob sua responsabilidade.', 'Avisar sobre pendências que encontrar nos órgãos consultados.', 'Guardar sigilo sobre os dados da CONTRATANTE.']]],
    ['Cláusula 5. O que a CONTRATANTE executa', [['Emitir nota fiscal de todas as vendas e serviços.', 'Enviar até o dia 5 de cada mês as notas, os extratos e as informações de folha do mês anterior.', 'Avisar antes da admissão de funcionário e, com antecedência, sobre férias, afastamento e demissão.', 'Pagar os tributos e as guias no vencimento.', 'Manter válidos a procuração eletrônica e o certificado digital.', 'Comunicar mudança de endereço, sócios, atividade ou faturamento.', 'Conferir os dados usados na apuração e avisar se faltar alguma receita.']]],
    ['Cláusula 6. Responsabilidade', ['6.1. A CONTRATADA paga a multa e os juros causados por erro ou atraso dela. O valor do tributo é sempre da CONTRATANTE.', '6.2. A CONTRATANTE responde pela veracidade do que informa e pelas multas causadas por informação falsa, incompleta ou enviada fora do prazo.', '6.3. A CONTRATANTE entrega todo ano a Carta de Responsabilidade da Administração, no encerramento do exercício. O modelo é fornecido pela CONTRATADA.']],
    ['Cláusula 7. Preço e pagamento', [`7.1. A mensalidade é a do quadro-resumo e vence todo dia ${dia}, por Pix, boleto ou cartão.`, '7.2. A primeira mensalidade é a do mês em que começa a responsabilidade da CONTRATADA. Na abertura de empresa, é a do mês em que o CNPJ fica pronto.', '7.3. O atraso gera multa de 2%, juros de 1% ao mês e correção pelo IPCA.', '7.4. Com mais de 30 dias de atraso, a CONTRATADA pode suspender os serviços, depois de avisar por escrito com 10 dias de antecedência. O aviso informa as obrigações que vencem no período.', '7.5. A mensalidade é reajustada a cada 12 meses pelo IPCA acumulado.', '7.6. Mudança de regime, de faturamento ou de volume de serviço pode exigir troca de plano, por aditamento aceito pelas duas partes.']],
    ['Cláusula 8. Prazo e encerramento', ['8.1. O prazo é o do quadro-resumo. Qualquer parte pode encerrar com aviso por escrito de 30 dias.', '8.2. Havendo prazo mínimo, a saída antecipada da CONTRATANTE gera só o valor por mês restante indicado no quadro-resumo. Nada é devido se o encerramento partir da CONTRATADA sem culpa da CONTRATANTE, ou ocorrer por descumprimento da CONTRATADA.', '8.3. No encerramento, as partes assinam distrato. Se isso não for possível, a CONTRATADA notifica a CONTRATANTE do fim da relação e das responsabilidades.', '8.4. A CONTRATADA cumpre as obrigações acessórias das competências que ocorreram durante o contrato, mesmo que vençam depois.', '8.5. A CONTRATADA devolve os livros, documentos e arquivos em até 30 dias após o encerramento, inclusive em formato eletrônico. A devolução não depende de quitação de mensalidade.']],
    ['Cláusula 9. Prevenção à lavagem de dinheiro', ['A CONTRATANTE declara conhecer a Lei nº 9.613/1998. Ela sabe que a CONTRATADA deve comunicar operações suspeitas aos órgãos competentes, quando a norma exigir.']],
    ['Cláusula 10. Proteção de dados', ['10.1. A CONTRATADA usa os dados da CONTRATANTE para prestar os serviços e cumprir a lei, conforme a Lei nº 13.709/2018 e a política de privacidade do site.', '10.2. O certificado digital e os acessos são usados apenas para os serviços deste contrato. A CONTRATANTE pode retirá-los a qualquer momento, ciente de que isso pode impedir o serviço.']],
    ['Cláusula 11. Alterações e comunicação', ['11.1. Mudança neste contrato exige aditamento aceito pelas duas partes, inclusive de forma eletrônica.', '11.2. Valem como comunicação escrita o e-mail, o WhatsApp e o aplicativo, nos contatos do quadro-resumo.']],
    ['Cláusula 12. Foro', [`Fica eleito o foro de ${cidade}, respeitado o direito da CONTRATANTE de usar o foro do seu domicílio quando a lei garantir.`]],
  ].map(([titulo, itens]) => ({ titulo, itens }));
}

// p = pedido (plano, situacao, contato, assinante); devolve o contrato pronto para mostrar e assinar
function monta(p, { escritorio, servicos }, config = leConfig(), agora = new Date().toISOString()) {
  const plano = servicos[p.plano] || {};
  const a = p.assinante || {};
  const abre = p.situacao === 'abrir';
  const gratis = abre && !!plano.aberturaGratis;
  const valorAbertura = gratis ? (servicos.abertura_empresa || {}).valor || 0 : 0;
  const meses = gratis ? Number(escritorio.carenciaMeses) || 12 : 0;
  const porMes = meses ? Math.round(valorAbertura / meses * 100) / 100 : 0;
  const folha = p.plano === 'mensal_simples' ? `, mais ${brl(VALOR_FUNCIONARIO)} por funcionário na folha` : '';
  const contatos = `e-mail ${p.contato.email}, WhatsApp ${fmtFone(p.contato.telefone)}`;
  const contratante = abre
    ? `${p.contato.nome}, CPF ${fmtCpf(a.cpf)}, com endereço em ${textoEndereco(a.endereco)}, ${contatos}. Contrata em nome próprio, como futuro sócio da empresa em abertura.`
    : `${a.razaoSocial}, CNPJ ${fmtCnpj(a.cnpj)}${textoEndereco(a.endereco) ? `, com endereço em ${textoEndereco(a.endereco)}` : ''}, representada por ${p.contato.nome}, CPF ${fmtCpf(a.cpf)}, ${contatos}.`;
  const quadro = [
    ['Contratada', `${escritorio.razaoSocial} (${escritorio.nome}), CNPJ ${escritorio.cnpj}, ${escritorio.cidade}, registro no CRC nº ${config.crc}, responsável técnico ${config.responsavel}, CRC ${config.crcResponsavel}, e-mail ${escritorio.email}, WhatsApp ${fmtFone(escritorio.whatsapp)}.`],
    ['Contratante', contratante],
    ['Plano', `${gratis ? 'Abertura da empresa e c' : ''}${gratis ? NOMES[p.plano].slice(1) : NOMES[p.plano]}`],
    ['Mensalidade', `${brl(plano.valor)}${folha}${abre ? ', a partir do mês em que o CNPJ fica pronto' : ''}`],
    ['Serviços inclusos', `${gratis ? 'Abertura da empresa; ' : ''}${gratis ? INCLUSOS[p.plano][0].toLowerCase() + INCLUSOS[p.plano].slice(1) : INCLUSOS[p.plano]}`],
    ...(p.plano === 'mensal_mei' ? [['Não incluso', 'Escrituração contábil; folha de empregado; migração de MEI para ME']] : []),
    ...(abre ? [] : [['Início da responsabilidade', `Competência ${competencia(agora)}${p.situacao === 'trocar' ? '. Os meses anteriores são do contador anterior' : ''}`]]),
    ...(gratis ? [
      ['Abertura', `Grátis. Valor de tabela: ${brl(valorAbertura)}`],
      ['Pago à parte', 'Taxas da Junta Comercial e da prefeitura; certificado digital'],
      ['Prazo mínimo', `${meses} meses, contados da primeira mensalidade. Depois segue mês a mês`],
      [`Saída antes dos ${meses} meses`, `${brl(porMes)} por mês que faltar (${brl(valorAbertura)} ÷ ${meses}). Nenhuma outra multa por cancelamento`],
      [`Cancelamento depois dos ${meses} meses`, 'Aviso de 30 dias, sem multa'],
    ] : [['Prazo', 'Indeterminado, sem fidelidade'], ['Cancelamento', 'Aviso de 30 dias, sem multa']]),
  ];
  const declaracoes = [
    { id: 'leitura', texto: 'Li o contrato e concordo com o quadro-resumo e as condições gerais.' },
    ...(meses ? [{ id: 'fidelidade', texto: `Entendi o prazo mínimo de ${meses} meses e o valor de ${brl(porMes)} por mês que faltar, se eu sair antes.` }] : []),
    { id: 'poderes', texto: abre ? 'Sou futuro sócio da empresa e posso assinar este contrato.' : 'Sou administrador da empresa e posso assinar por ela.' },
    { id: 'eletronico', texto: 'Aceito o meio eletrônico como prova válida de autoria e de integridade deste contrato.' },
    { id: 'privacidade', texto: 'Li a política de privacidade e autorizo o uso dos meus dados para a prestação do serviço.' },
  ];
  const doc = { versao: VERSAO, numero: p.protocolo, geradoEm: agora, titulo: `Contrato de prestação de serviços contábeis nº ${p.protocolo}`, quadro, clausulas: condicoes(config.diaVencimento, escritorio.cidade), declaracoes };
  const resumo = { plano: plano.nome || p.plano, mensalidade: plano.valor || 0, carenciaMeses: meses, aberturaGratis: gratis, valorAbertura };
  return { doc, hash: impressao(doc), resumo };
}
const impressao = (doc) => crypto.createHash('sha256').update(JSON.stringify(doc)).digest('hex');

// ---------- PDF ----------
// A fonte padrão do PDF cobre o alfabeto latino; qualquer outro símbolo vira "?" em vez de lixo
const latino = (s) => String(s).normalize('NFC').replace(/[‘’]/g, "'").replace(/[^ -~ -ÿ–—•“”€]/g, '?');
function pdf(doc, assinatura, { modelo = false } = {}) {
  return new Promise((ok, falha) => {
    const d = new PDFDocument({ size: 'A4', margins: { top: 56, bottom: 64, left: 56, right: 56 }, bufferPages: true, info: { Title: latino(doc.titulo), Author: 'Kontavy' } });
    const partes = []; d.on('data', (b) => partes.push(b)); d.on('end', () => ok(Buffer.concat(partes))); d.on('error', falha);
    const L = d.page.width - 112, base = () => d.page.height - 64;
    const par = (t, { fonte = 'Helvetica', tam = 10, cor = '#17252b', recuo = 0, depois = 5 } = {}) => { d.font(fonte).fontSize(tam).fillColor(cor).text(latino(t), 56 + recuo, d.y, { width: L - recuo, lineGap: 2 }); d.y += depois; };
    const titulo = (t) => { if (d.y > base() - 60) d.addPage(); d.y += 7; par(t, { fonte: 'Helvetica-Bold', tam: 11.5, cor: '#0d3b44' }); };
    const tabela = (linhas) => linhas.forEach(([k, v]) => {
      const c1 = 130, c2 = L - c1 - 8;
      d.font('Helvetica').fontSize(9.5); const h1 = d.heightOfString(latino(k), { width: c1, lineGap: 2 }); const h = Math.max(h1, d.heightOfString(latino(v), { width: c2, lineGap: 2 })) + 10;
      if (d.y + h > base()) d.addPage();
      const y = d.y;
      d.fillColor('#5b6f73').text(latino(k), 56, y + 5, { width: c1, lineGap: 2 });
      d.fillColor('#17252b').text(latino(v), 56 + c1 + 8, y + 5, { width: c2, lineGap: 2 });
      d.moveTo(56, y + h).lineTo(56 + L, y + h).lineWidth(0.6).strokeColor('#dfe8e6').stroke();
      d.y = y + h;
    });
    par('kontavy', { fonte: 'Helvetica-Bold', tam: 17, cor: '#0d3b44', depois: 8 });
    par(doc.titulo, { fonte: 'Helvetica-Bold', tam: 14, depois: 8 });
    if (modelo) par('MODELO PARA CONFERÊNCIA, com dados de exemplo. Não tem valor de contrato.', { fonte: 'Helvetica-Bold', cor: '#c0392b' });
    titulo('Quadro-resumo'); tabela(doc.quadro);
    d.y += 6;
    doc.clausulas.forEach((c) => { titulo(c.titulo); c.itens.forEach((i) => (Array.isArray(i) ? i.forEach((x) => par(`•  ${x}`, { recuo: 12, depois: 3 })) : par(i))); });
    titulo('Declarações da CONTRATANTE'); doc.declaracoes.forEach((x) => par(`${assinatura ? '[x]' : '[  ]'} ${x.texto}`, { depois: 3 }));
    if (assinatura) {
      if (d.y > base() - 250) d.addPage();
      titulo('Registro da assinatura eletrônica');
      tabela([
        ['Assinado por', `${assinatura.nome}, CPF ${fmtCpf(assinatura.cpf)}`],
        ['Data e hora', `${dataHora(assinatura.em)} (horário de Brasília)`],
        ['Confirmação', `Código de uso único enviado por ${assinatura.canal === 'whatsapp' ? 'WhatsApp' : 'e-mail'} para ${assinatura.destino}`],
        ['Endereço IP', assinatura.ip || '-'], ['Aparelho', assinatura.navegador || '-'],
        ['Versão do texto', doc.versao],
        ['Código de integridade', `${assinatura.hash} (SHA-256 do contrato exibido antes da assinatura)`],
      ]);
    }
    const { start, count } = d.bufferedPageRange();
    for (let i = start; i < start + count; i++) {
      d.switchToPage(i); d.page.margins.bottom = 0;
      d.font('Helvetica').fontSize(8).fillColor('#5b6f73').text(latino(`Contrato nº ${doc.numero} · página ${i + 1} de ${count}`), 56, d.page.height - 40, { width: L, align: 'center', lineBreak: false });
    }
    d.end();
  });
}

// Exemplo de cada modelo, para a equipe (e o advogado) ler antes de ligar
const EXEMPLOS = { mei: ['mensal_mei', 'mei'], troca: ['mensal_simples', 'trocar'], abertura: ['mensal_simples', 'abrir'], presumido: ['mensal_presumido', 'trocar'] };
function exemplo(tipo, tabela) {
  if (!Object.hasOwn(EXEMPLOS, tipo)) return null;
  const [plano, situacao] = EXEMPLOS[tipo];
  const c = leConfig();
  const endereco = { cep: '18000000', logradouro: 'Rua de Exemplo', numero: '100', bairro: 'Centro', municipio: 'Sorocaba', uf: 'SP' };
  return monta({ plano, situacao, protocolo: 'MODELO', contato: { nome: 'Cliente de Exemplo', email: 'cliente@exemplo.com.br', telefone: '15900000000' }, assinante: { cpf: '00000000000', cnpj: '00000000000000', razaoSocial: 'Empresa de Exemplo Ltda', endereco } }, tabela,
    { ...c, crc: c.crc || '[a preencher]', responsavel: c.responsavel || '[a preencher]', crcResponsavel: c.crcResponsavel || '[a preencher]' }).doc;
}

module.exports = { VERSAO, monta, impressao, pdf, exemplo, leConfig, gravaConfig, pendencias, ativa, canaisCodigo, fmtCpf, dataHora };
