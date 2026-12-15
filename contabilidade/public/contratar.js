// Contratação do plano mensal em duas partes:
// 1) fechar o plano: plano → seus dados → contrato completo, assinado na tela com um código de uso único
//    (se a assinatura estiver desligada no painel do escritório, vale o aceite simples das condições);
// 2) cadastro, só depois de fechado: empresa → sócios → documentos → enviar.
// O progresso fica no localStorage, então o cliente pode fechar agora e completar depois.
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ic = (id) => `<svg class="i"><use href="#i-${id}"/></svg>`;
const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const so = (v) => String(v || '').replace(/\D/g, '');
const tamanho = (b) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const CHAVE = 'kontta-contratar-v2';
const ETAPAS = [['Plano', 'o que você precisa'], ['Contato', 'seus dados'], ['Contrato', 'condições e aceite'], ['Empresa', 'dados e atividade'], ['Sócios', 'quem faz parte'], ['Documentos', 'fotos ou PDF']];
const CADASTRO = 3; // primeira etapa depois do contrato fechado
const PLANOS = [
  { id: 'mensal_mei', titulo: 'MEI', desc: 'Microempreendedor individual' },
  { id: 'mensal_simples', titulo: 'Simples Nacional', desc: 'Micro e pequenas empresas' },
  { id: 'mensal_presumido', titulo: 'Lucro Presumido', desc: 'Empresas que faturam mais' },
];

let config = { escritorio: {}, servicos: {} };
const novoSocio = () => ({ nome: '', cpf: '', email: '', telefone: '', estadoCivil: '', regimeBens: '', profissao: '', participacao: '', administrador: true });
let S = carrega() || {
  etapa: 0, plano: '', situacao: '',
  contato: { nome: '', email: '', telefone: '' },
  empresa: { cnpj: '', razaoSocial: '', nomes: ['', '', ''], fantasia: '', atividade: '', tipoAtividade: '', local: '', endereco: { cep: '', logradouro: '', numero: '', complemento: '', bairro: '', municipio: '', uf: '' }, capital: '', faturamento: '', funcionarios: '', contadorAtual: '', observacoes: '' },
  socios: [novoSocio()], docsDepois: [], pedido: null, aceiteTermos: false, aceitePrivacidade: false, fechado: null, concluido: null,
};
S.assinante = S.assinante || { cpf: '', cnpj: '', endereco: { cep: '', logradouro: '', numero: '', complemento: '', bairro: '', municipio: '', uf: '' } };
let assinatura = { ativa: false, canais: [] }; // ligada no painel do escritório
let doc = null; // contrato gerado pelo servidor: { contrato, hash, canais }
let marcadas = new Set();
let codigo = null; // { canal, destino, reenviaEm }
const planoDaUrl = new URLSearchParams(location.search).get('plano');
const ramoDaUrl = new URLSearchParams(location.search).get('ramo');
if (['transporte', 'comercio', 'servico'].includes(ramoDaUrl) && !S.fechado) S.ramo = ramoDaUrl;
if (planoDaUrl && PLANOS.some((p) => p.id === planoDaUrl) && !S.fechado) { S.plano = planoDaUrl; if (planoDaUrl === 'mensal_mei') S.situacao = 'mei'; }

function carrega() { try { return JSON.parse(localStorage.getItem(CHAVE)); } catch { return null; } }
function salva() { try { localStorage.setItem(CHAVE, JSON.stringify(S)); } catch { /* sem armazenamento */ } }

function aviso(texto, erro) {
  const el = $('#aviso'); el.textContent = texto; el.className = `aviso${erro ? ' erro' : ''}`; el.hidden = false;
  clearTimeout(aviso.t); aviso.t = setTimeout(() => { el.hidden = true; }, 4500);
}

// ---------- máscaras e validações ----------
const fmtCpf = (v) => so(v).slice(0, 11).replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
const fmtCnpj = (v) => so(v).slice(0, 14).replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2');
const fmtFone = (v) => { const d = so(v).slice(0, 11); return d.length > 10 ? d.replace(/(\d{2})(\d{5})(\d{0,4})/, '($1) $2-$3') : d.replace(/(\d{2})(\d{0,4})(\d{0,4})/, (m, a, b, c) => (b ? `(${a}) ${b}${c ? '-' + c : ''}` : a)); };
const fmtCep = (v) => so(v).slice(0, 8).replace(/(\d{5})(\d)/, '$1-$2');
const fmtDinheiro = (v) => { const d = so(v).slice(0, 10); return d ? `R$ ${Number(d).toLocaleString('pt-BR')}` : ''; };
const MASCARA = { cpf: fmtCpf, cnpj: fmtCnpj, fone: fmtFone, cep: fmtCep, dinheiro: fmtDinheiro };
function cpfValido(c) {
  c = so(c); if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  for (const t of [9, 10]) { let s = 0; for (let i = 0; i < t; i++) s += +c[i] * (t + 1 - i); if (((s * 10) % 11) % 10 !== +c[t]) return false; }
  return true;
}
function cnpjValido(c) {
  c = so(c); if (c.length !== 14 || /^(\d)\1+$/.test(c)) return false;
  const calc = (n) => { let s = 0, p = n - 7; for (let i = 0; i < n; i++) { s += +c[i] * p--; if (p < 2) p = 9; } const r = s % 11; return r < 2 ? 0 : 11 - r; };
  return calc(12) === +c[12] && calc(13) === +c[13];
}
const emailValido = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || '').trim());
const valorNum = (v) => Number(so(v)) || 0;

// ---------- leitura/escrita por caminho (data-k="empresa.endereco.cep") ----------
const pega = (k) => k.split('.').reduce((o, p) => (o == null ? o : o[p]), S);
function poe(k, v) { const ps = k.split('.'); const ult = ps.pop(); const o = ps.reduce((a, p) => a[p], S); o[ult] = v; }
const campo = (k, rot, { tipo = 'text', cls = 'c6', ph = '', dica = '', mascara = '', opcional = false, extra = '', modo = '' } = {}) => `
  <label class="campo ${cls}" data-campo="${k}"><span>${rot}${opcional ? ' <em>(opcional)</em>' : ''}</span>
  <input type="${tipo}" data-k="${k}" ${mascara ? `data-m="${mascara}"` : ''} ${modo ? `inputmode="${modo}"` : ''} value="${esc(mascara ? MASCARA[mascara](pega(k)) : pega(k))}" placeholder="${esc(ph)}" ${extra}>
  ${dica ? `<small>${dica}</small>` : ''}</label>`;
const area = (k, rot, { ph = '', dica = '', opcional = false } = {}) => `
  <label class="campo c12" data-campo="${k}"><span>${rot}${opcional ? ' <em>(opcional)</em>' : ''}</span><textarea data-k="${k}" placeholder="${esc(ph)}">${esc(pega(k))}</textarea>${dica ? `<small>${dica}</small>` : ''}</label>`;
const selecao = (k, rot, ops, cls = 'c6') => `
  <label class="campo ${cls}" data-campo="${k}"><span>${rot}</span><select data-k="${k}"><option value="">Selecione…</option>${ops.map((o) => `<option ${pega(k) === o ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`;
const chips = (k, ops) => `<div class="chips" data-campo="${k}">${ops.map(([v, t]) => `<button type="button" class="chip ${pega(k) === v ? 'sel' : ''}" data-chip="${k}" data-v="${v}">${t}</button>`).join('')}</div>`;

// ---------- etapas ----------
const plano = () => config.servicos[S.plano] || {};
const temOferta = () => S.situacao === 'abrir' && !!plano().aberturaGratis;
const meses = () => Number(config.escritorio.carenciaMeses) || 12;
const valorAbertura = () => (config.servicos.abertura_empresa || {}).valor || 0;

function etapaPlano() {
  const sits = S.plano === 'mensal_mei'
    ? [['mei', 'usuario', 'Já sou MEI', 'Quero que vocês cuidem do meu MEI']]
    : [['abrir', 'predio', 'Quero abrir uma empresa', 'Ainda não tenho CNPJ'], ['trocar', 'troca', 'Já tenho empresa', 'Quero trocar de contador']];
  return `<h2>Qual plano você quer?</h2><p class="sub">Você pode mudar de plano depois, se a empresa crescer.</p>
  <div class="opcoes">${PLANOS.map((p) => { const s = config.servicos[p.id] || {}; return `
    <button type="button" class="opcao ${S.plano === p.id ? 'sel' : ''}" data-plano="${p.id}">
      ${s.aberturaGratis ? '<span class="selo">Abertura grátis</span>' : ''}
      <b>${p.titulo}</b><small>${p.desc}</small><span class="preco">${brl(s.valor)}<small>/mês</small></span></button>`; }).join('')}</div>
  ${S.plano ? `<div class="bloco"><h3>Qual é a sua situação?</h3><div class="opcoes">${sits.map(([v, i, t, d]) => `
    <button type="button" class="opcao ${S.situacao === v ? 'sel' : ''}" data-sit="${v}"><span class="ic">${ic(i)}</span><b>${t}</b><small>${d}</small></button>`).join('')}</div>
    ${S.plano === 'mensal_mei' ? '<div class="nota">' + ic('check') + '<span>Ainda não é MEI? A abertura do MEI é gratuita no Portal do Empreendedor, e a gente te ajuda a fazer: chame no WhatsApp.</span></div>' : ''}</div>` : ''}
  ${temOferta() ? `<div class="oferta"><span class="ic">${ic('etiqueta')}</span><span><b>Sua abertura sai de graça.</b> Com o plano ${esc(PLANOS.find((p) => p.id === S.plano).titulo)} e carência de ${meses()} meses, você não paga os ${brl(valorAbertura())} da abertura. Explicamos tudo antes de você fechar.</span></div>` : ''}
  ${navega(false, !!(S.plano && S.situacao))}`;
}

function etapaContato() {
  return `<h2>Seus dados para contato</h2>
  <p class="sub">${assinatura.ativa ? 'Com eles o contrato sai pronto para você ler e assinar aqui mesmo.' : 'É para quem enviamos o contrato e com quem a equipe fala no WhatsApp.'}</p>
  <div class="grade">
    ${campo('contato.nome', 'Seu nome completo', { cls: assinatura.ativa ? 'c8' : 'c12', extra: 'autocomplete="name"' })}
    ${assinatura.ativa ? campo('assinante.cpf', 'CPF', { cls: 'c4', mascara: 'cpf', modo: 'numeric', ph: '000.000.000-00' }) : ''}
    ${campo('contato.telefone', 'WhatsApp', { mascara: 'fone', modo: 'tel', ph: '(15) 99999-9999', extra: 'autocomplete="tel"' })}
    ${campo('contato.email', 'E-mail', { tipo: 'email', extra: 'autocomplete="email"' })}
  </div>
  ${assinatura.ativa ? dadosAssinante() : ''}
  <div class="nota" style="margin-top:18px">${ic('check')}<span>Os dados da empresa, dos sócios e os documentos você envia <b>depois de fechar o plano</b>. Pode ser na hora ou mais tarde.</span></div>
  ${navega(true, true)}`;
}

function dadosAssinante() {
  if (S.situacao !== 'abrir') return `<div class="bloco"><h3>Sua empresa</h3><div class="grade">${campo('assinante.cnpj', 'CNPJ', { mascara: 'cnpj', modo: 'numeric', ph: '00.000.000/0000-00', dica: 'A razão social e o endereço vêm direto da Receita.' })}</div></div>`;
  const e = 'assinante.endereco';
  return `<div class="bloco"><h3>Seu endereço</h3><p class="sub" style="margin-top:-6px">O CNPJ ainda não existe, então o contrato sai no seu nome, como futuro sócio.</p><div class="grade">
    ${campo(`${e}.cep`, 'CEP', { cls: 'c4', mascara: 'cep', modo: 'numeric', ph: '00000-000', dica: '<i id="cepInfo" style="font-style:normal"></i>' })}${campo(`${e}.logradouro`, 'Rua', { cls: 'c8' })}
    ${campo(`${e}.numero`, 'Número', { cls: 'c3' })}${campo(`${e}.complemento`, 'Complemento', { cls: 'c3', opcional: true })}${campo(`${e}.bairro`, 'Bairro', { cls: 'c6' })}
    ${campo(`${e}.municipio`, 'Cidade', { cls: 'c8' })}${campo(`${e}.uf`, 'UF', { cls: 'c4', extra: 'maxlength="2"' })}</div></div>`;
}

function etapaEmpresa() {
  const e = 'empresa';
  const abrir = S.situacao === 'abrir';
  return `${S.fechado ? `<div class="fechado"><span class="ic">${ic('check')}</span><span><b>${S.fechado.pdf ? 'Contrato assinado!' : 'Plano fechado!'} Protocolo ${esc(S.fechado.protocolo)}.</b> Agora complete o cadastro da empresa: são 3 partes rápidas. Se precisar parar, o que você preencher fica salvo neste aparelho.${S.fechado.pdf ? ` <a href="${esc(S.fechado.pdf)}" target="_blank" rel="noopener">Abrir o contrato assinado (PDF)</a>` : ''}</span></div>` : ''}
  <h2>${abrir ? 'Sobre a empresa que você quer abrir' : 'Sobre a sua empresa'}</h2>
  <p class="sub">${abrir ? 'Com isso já conseguimos ver a viabilidade do nome e do endereço na prefeitura.' : 'Digite o CNPJ que a gente puxa os dados da Receita.'}</p>
  <div class="bloco"><h3>Empresa</h3><div class="grade">
    ${abrir ? `
      ${campo(`${e}.nomes.0`, 'Nome da empresa (1ª opção)', { cls: 'c12', ph: 'Ex.: Silva Tecnologia', dica: 'Dê 3 opções: se a primeira já existir na Junta Comercial, usamos a próxima.' })}
      ${campo(`${e}.nomes.1`, '2ª opção', {})}${campo(`${e}.nomes.2`, '3ª opção', {})}
      ${campo(`${e}.fantasia`, 'Nome fantasia', { cls: 'c12', opcional: true, dica: 'O nome que aparece para o cliente, na fachada ou no Instagram.' })}`
    : `
      <label class="campo c6" data-campo="${e}.cnpj"><span>CNPJ</span><span class="com-botao"><input data-k="${e}.cnpj" ${S.fechado && S.fechado.pdf ? 'readonly' : ''} data-m="cnpj" inputmode="numeric" value="${esc(fmtCnpj(S.empresa.cnpj))}" placeholder="00.000.000/0000-00"><button type="button" class="btn azul pequeno" id="buscaCnpj">${ic('busca')}Buscar</button></span></label>
      ${campo(`${e}.razaoSocial`, 'Razão social', {})}
      ${S.situacao === 'trocar' ? campo(`${e}.contadorAtual`, 'Contador atual', { cls: 'c12', opcional: true, dica: 'Nome do escritório e um contato. Nós pedimos os documentos para ele.' }) : ''}`}
  </div></div>
  <div class="bloco"><h3>O que a empresa faz</h3><div class="grade">
    ${area(`${e}.atividade`, 'Descreva a atividade com suas palavras', { ph: 'Ex.: Faço manutenção de ar-condicionado em casas e empresas e vendo peças.', dica: 'A partir disso escolhemos os códigos de atividade (CNAE) que pagam menos imposto.' })}
    <div class="campo c12" data-campo="${e}.tipoAtividade"><span>Tipo de atividade</span>${chips(`${e}.tipoAtividade`, [['servico', 'Presta serviço'], ['comercio', 'Vende produtos'], ['misto', 'Os dois'], ['industria', 'Fabrica produtos']])}</div>
  </div></div>
  <div class="bloco"><h3>Onde ${abrir ? 'vai funcionar' : 'funciona'}</h3><div class="grade">
    ${abrir ? `<div class="campo c12" data-campo="${e}.local">${chips(`${e}.local`, [['residencia', 'Na minha casa'], ['comercial', 'Em ponto comercial'], ['virtual', 'Endereço fiscal / virtual'], ['sem_ponto', 'Atendo só na casa do cliente']])}</div>` : ''}
    <label class="campo c4" data-campo="${e}.endereco.cep"><span>CEP</span><input data-k="${e}.endereco.cep" data-m="cep" inputmode="numeric" value="${esc(fmtCep(S.empresa.endereco.cep))}" placeholder="00000-000"><small id="cepInfo"></small></label>
    ${campo(`${e}.endereco.logradouro`, 'Rua', { cls: 'c8' })}
    ${campo(`${e}.endereco.numero`, 'Número', { cls: 'c3' })}${campo(`${e}.endereco.complemento`, 'Complemento', { cls: 'c3', opcional: true })}
    ${campo(`${e}.endereco.bairro`, 'Bairro', { cls: 'c6' })}
    ${campo(`${e}.endereco.municipio`, 'Cidade', { cls: 'c8' })}${campo(`${e}.endereco.uf`, 'UF', { cls: 'c4', extra: 'maxlength="2"' })}
  </div></div>
  <div class="bloco"><h3>Números da empresa</h3><div class="grade">
    ${abrir ? campo(`${e}.capital`, 'Capital social', { cls: 'c4', modo: 'numeric', mascara: 'dinheiro', ph: 'R$ 10.000', dica: 'Quanto os sócios colocam na empresa.' }) : ''}
    ${campo(`${e}.faturamento`, 'Faturamento por mês', { cls: abrir ? 'c4' : 'c6', modo: 'numeric', mascara: 'dinheiro', ph: 'R$ 0', dica: abrir ? 'Uma estimativa.' : 'Média dos últimos meses.' })}
    ${campo(`${e}.funcionarios`, 'Funcionários', { cls: abrir ? 'c4' : 'c6', modo: 'numeric', ph: '0', dica: S.plano === 'mensal_simples' ? `Folha: ${brl(39)} por funcionário/mês.` : '' })}
    ${area(`${e}.observacoes`, 'Algo mais que devemos saber?', { opcional: true, ph: 'Ex.: tenho débitos em aberto, preciso de alvará da vigilância sanitária…' })}
  </div></div>
  ${navega(false, true)}`;
}

function etapaSocios() {
  const umSo = S.plano === 'mensal_mei';
  const soma = S.socios.reduce((t, s) => t + (Number(s.participacao) || 0), 0);
  return `<h2>${umSo ? 'Titular do MEI' : 'Sócios da empresa'}</h2><p class="sub">${umSo ? 'Os dados de quem é o MEI.' : 'Todos que vão fazer parte do contrato social. Se for só você, preencha um.'}</p>
  ${S.socios.map((s, i) => `<div class="socio"><div class="socio-cab"><h4><span>${i + 1}</span>${esc(s.nome) || (umSo ? 'Titular' : `Sócio ${i + 1}`)}</h4>${S.socios.length > 1 ? `<button type="button" class="remover" data-tira="${i}">${ic('lixo')}Remover</button>` : ''}</div>
    <div class="grade">
      ${campo(`socios.${i}.nome`, 'Nome completo', { cls: 'c8' })}${campo(`socios.${i}.cpf`, 'CPF', { cls: 'c4', mascara: 'cpf', modo: 'numeric', ph: '000.000.000-00' })}
      ${campo(`socios.${i}.email`, 'E-mail', { tipo: 'email' })}${campo(`socios.${i}.telefone`, 'Celular', { mascara: 'fone', modo: 'tel' })}
      ${selecao(`socios.${i}.estadoCivil`, 'Estado civil', ['Solteiro(a)', 'Casado(a)', 'União estável', 'Divorciado(a)', 'Viúvo(a)'], 'c4')}
      ${/Casado|União/.test(s.estadoCivil) ? selecao(`socios.${i}.regimeBens`, 'Regime de bens', ['Comunhão parcial', 'Comunhão universal', 'Separação total', 'Participação final nos aquestos'], 'c4') : ''}
      ${campo(`socios.${i}.profissao`, 'Profissão', { cls: 'c4' })}
      ${umSo ? '' : `${campo(`socios.${i}.participacao`, 'Participação (%)', { cls: 'c4', modo: 'decimal', ph: '50' })}
      <label class="marcar c8" style="align-self:end;padding-bottom:12px"><input type="checkbox" data-k="socios.${i}.administrador" ${s.administrador ? 'checked' : ''}><span>Vai administrar a empresa (assina pela empresa)</span></label>`}
    </div></div>`).join('')}
  ${umSo ? '' : `<button type="button" class="btn leve pequeno" id="maisSocio" style="margin-top:14px">${ic('mais')}Adicionar sócio</button>
  <p class="soma ${S.socios.length > 1 ? (Math.abs(soma - 100) < .01 ? 'boa' : 'ruim') : ''}" id="soma">${S.socios.length > 1 ? `Soma das participações: ${soma.toLocaleString('pt-BR')}%${Math.abs(soma - 100) < .01 ? ' ✓' : ' (precisa dar 100%)'}` : ''}</p>`}
  ${navega(true, true)}`;
}

function listaDocumentos(fim) {
  const docs = (S.pedido && S.pedido.documentos) || [];
  const arqs = (S.pedido && S.pedido.arquivos) || [];
  return `<div class="docs">${docs.map((d) => { const meus = arqs.filter((a) => a.doc === d.id); const depois = S.docsDepois.includes(d.id); const ok = meus.length || (depois && !fim); return `
    <div class="doc ${ok ? 'ok' : ''}" data-doc="${d.id}">
      <span class="ic">${ic(meus.length ? 'check' : 'doc')}</span>
      <h4>${esc(d.nome)}<span class="tag ${d.obrigatorio ? '' : 'opc'}">${d.obrigatorio ? 'obrigatório' : 'opcional'}</span></h4>
      <div class="acoes"><label class="btn ${meus.length ? 'leve' : 'azul'} pequeno">${ic('envio')}${meus.length ? 'Mais um' : 'Enviar'}<input type="file" accept="application/pdf,image/*" multiple hidden data-envia="${d.id}"></label></div>
      <div>${meus.length ? `<div class="arquivos">${meus.map((a) => `<span class="arq">${esc(a.nome)} · ${tamanho(a.tamanho)}${fim ? '' : `<button type="button" title="Remover" data-apaga="${a.id}">${ic('lixo')}</button>`}</span>`).join('')}</div>`
        : fim ? `<span class="depois">${d.obrigatorio ? 'Ainda falta este.' : 'Se tiver, pode mandar.'}</span>` : d.obrigatorio ? `<label class="depois"><input type="checkbox" data-depois="${d.id}" ${depois ? 'checked' : ''}> Envio depois, por aqui ou pelo WhatsApp</label>` : '<span class="depois">Se tiver, ajuda a gente a começar mais rápido.</span>'}
        <div class="barra" hidden><i style="width:0"></i></div></div>
    </div>`; }).join('')}</div>`;
}

function etapaDocumentos() {
  return `<h2>Envie os documentos</h2><p class="sub">Pode ser foto do celular ou PDF. Se não tiver algum agora, marque "envio depois".</p>
  <div class="nota" style="margin-bottom:16px">${ic('check')}<span>Dicas: foto de frente, com boa luz, sem cortar as bordas. RG precisa da frente e do verso (pode mandar 2 fotos). Comprovante de residência dos últimos 3 meses.</span></div>
  ${listaDocumentos(false)}
  <p class="sub" style="margin-top:16px">Ao enviar, a equipe confere tudo em até 1 dia útil${S.fechado && S.fechado.pdf ? ' e te chama no WhatsApp' : ' e te manda o contrato para assinar pelo celular'}.</p>
  <div class="navega"><button type="button" class="btn leve" data-volta>${ic('volta')}Voltar</button><button type="button" class="btn" id="enviar">${ic('check')}Enviar cadastro</button></div>`;
}

function linhas(pares) { return `<dl>${pares.filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`; }
function etapaAssinatura() {
  if (!doc) return '<p class="sub"><span class="carregando"></span> Preparando o seu contrato…</p>';
  const c = doc.contrato;
  const item = (i) => (Array.isArray(i) ? `<ul>${i.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p>${esc(i)}</p>`);
  const troca = { whatsapp: 'WhatsApp', email: 'e-mail' };
  const outro = codigo && doc.canais.find((x) => x !== codigo.canal);
  return `<h2>Seu contrato</h2><p class="sub">Está pronto, com os seus dados. Leia tudo, confirme e assine com um código.</p>
  <div class="papel" tabindex="0" role="document" aria-label="Contrato completo">
    <h3>${esc(c.titulo)}</h3>
    <dl>${c.quadro.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    ${c.clausulas.map((x) => `<h4>${esc(x.titulo)}</h4>${x.itens.map(item).join('')}`).join('')}
  </div>
  <p class="rolar">Role para ler o contrato inteiro. Algum dado errado? <button type="button" data-ir="1">Corrigir meus dados</button></p>
  <div class="aceites">${c.declaracoes.map((d) => `<label class="marcar ${d.id === 'fidelidade' ? 'destaque' : ''}"><input type="checkbox" data-decl="${d.id}" ${marcadas.has(d.id) ? 'checked' : ''}><span>${esc(d.texto)}${d.id === 'privacidade' ? ' <a href="/privacidade" target="_blank" rel="noopener">Abrir a política</a>' : ''}</span></label>`).join('')}</div>
  ${codigo ? `<div class="codigo"><h3>Digite o código</h3><p>Enviamos 6 números por ${troca[codigo.canal]} para <b>${esc(codigo.destino)}</b>. Vale por 10 minutos.</p>
    <input id="codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="6" aria-label="Código de 6 números" placeholder="000000">
    <p class="reenviar"><button type="button" data-codigo="${codigo.canal}">Enviar outro código</button>${outro ? ` · <button type="button" data-codigo="${outro}">Receber por ${troca[outro]}</button>` : ''}</p></div>` : ''}
  <div class="navega"><button type="button" class="btn leve" data-volta>${ic('volta')}Voltar</button>${codigo ? `<button type="button" class="btn" id="assinar">${ic('check')}Assinar contrato</button>` : `<button type="button" class="btn" data-codigo="${doc.canais[0]}">${ic('cadeado')}Receber código por ${troca[doc.canais[0]]}</button>`}</div>`;
}

function etapaContrato() {
  if (assinatura.ativa) return etapaAssinatura();
  const p = PLANOS.find((x) => x.id === S.plano);
  const parcela = Math.round(valorAbertura() / meses() * 100) / 100;
  return `<h2>Fechar o plano</h2><p class="sub">Confira as condições. Depois de fechar, você completa o cadastro da empresa.</p>
  <div class="revisao"><div class="rev"><div class="rev-cab"><h4>Seu plano</h4><button type="button" data-ir="0">${ic('lapis')}Trocar</button></div>
    ${linhas([['Plano', `${p.titulo} · ${brl(plano().valor)}/mês`], ['Situação', { abrir: 'Abrir empresa nova', trocar: 'Trocar de contador', mei: 'Já é MEI' }[S.situacao]], ['Contato', `${S.contato.nome} · ${fmtFone(S.contato.telefone)} · ${S.contato.email}`]])}</div></div>
  <div class="contrato"><h3>Condições do contrato</h3><ul>
    <li>Mensalidade de <b>${brl(plano().valor)}</b>${S.plano === 'mensal_simples' ? `, com pró-labore incluso e folha de pagamento a ${brl(39)} por funcionário` : ''}.</li>
    ${temOferta() ? `
    <li><b>Abertura grátis</b>: você não paga os ${brl(valorAbertura())} da abertura da empresa.</li>
    <li><b>Carência de ${meses()} meses</b>: é o tempo mínimo de contrato. A mensalidade começa no mês em que o CNPJ fica pronto.</li>
    <li>Se cancelar antes de completar ${meses()} meses, você paga só <b>${brl(parcela)} por mês que faltar</b> (a parte da abertura ainda não coberta). Nenhuma outra multa.</li>
    <li>Depois da carência, o contrato segue mês a mês e você cancela quando quiser.</li>
    <li>Taxas dos órgãos públicos (Junta Comercial, prefeitura) e o certificado digital são pagos à parte.</li>`
    : '<li>Sem fidelidade: você pode cancelar quando quiser, avisando com 30 dias de antecedência.</li>'}
  </ul></div>
  <div class="aceites">
    <label class="marcar"><input type="checkbox" data-k="aceiteTermos" ${S.aceiteTermos ? 'checked' : ''}><span>Li e concordo com as condições acima. Sei que o contrato completo chega para eu assinar antes de qualquer cobrança.</span></label>
    <label class="marcar"><input type="checkbox" data-k="aceitePrivacidade" ${S.aceitePrivacidade ? 'checked' : ''}><span>Autorizo a Kontaby a usar meus dados e documentos para prestar o serviço, conforme a <a href="/privacidade" target="_blank" rel="noopener">política de privacidade</a>.</span></label>
  </div>
  <div class="navega"><button type="button" class="btn leve" data-volta>${ic('volta')}Voltar</button><button type="button" class="btn" id="fechar">${ic('check')}Fechar o plano</button></div>`;
}

function etapaFim() {
  const c = S.concluido;
  const zap = `https://wa.me/${config.escritorio.whatsapp || ''}?text=${encodeURIComponent(`Olá! Fechei o plano e enviei o cadastro (protocolo ${c.protocolo}).`)}`;
  return `<div class="fim"><div class="selo-ok">${ic('check')}</div><h2>Cadastro enviado!</h2><p class="sub" style="margin:8px 0 0">Obrigado, ${esc((S.contato.nome || '').split(' ')[0])}. Guarde o seu protocolo:</p>
  <span class="protocolo">${esc(c.protocolo)}</span>
  <ol><li><span><b>Conferimos seus dados e documentos</b> em até 1 dia útil.</span></li>${S.fechado && S.fechado.pdf ? '<li><span><b>Pedimos os acessos</b> que faltarem, como a procuração eletrônica.</span></li>' : '<li><span><b>Enviamos o contrato</b> para você assinar pelo celular.</span></li>'}<li><span><b>Começamos o trabalho</b>${S.situacao === 'abrir' ? ' com a abertura da sua empresa' : ''} e te avisamos de cada passo no WhatsApp.</span></li></ol>
  ${S.fechado && S.fechado.pdf ? `<p><a href="${esc(S.fechado.pdf)}" target="_blank" rel="noopener">Abrir o contrato assinado (PDF)</a></p>` : ''}
  <a class="btn azul" href="${zap}" target="_blank" rel="noopener">${ic('zap')}Falar com a gente no WhatsApp</a>
  <p style="margin-top:18px"><a href="/">Voltar ao site</a> · <a href="#" id="novoPedido">Fazer outro pedido</a></p></div>
  ${S.pedido && S.pedido.token ? `<div class="bloco"><h3>Seus documentos</h3><p class="sub">Faltou algum? Envie por aqui quando quiser, neste mesmo aparelho. Pode ser foto ou PDF.</p>${listaDocumentos(true)}</div>` : ''}`;
}

const navega = (volta, pode) => `<div class="navega">${volta ? `<button type="button" class="btn leve" data-volta>${ic('volta')}Voltar</button>` : ''}<button type="button" class="btn azul" data-avanca ${pode ? '' : 'disabled'}>Continuar${ic('seta')}</button></div>`;

// ---------- validação por etapa ----------
function erros() {
  const er = {};
  const exige = (k, cond, msg) => { if (!cond) er[k] = msg; };
  if (S.etapa === 1) {
    exige('contato.nome', S.contato.nome.trim().split(/\s+/).length >= 2, 'Informe nome e sobrenome.');
    exige('contato.telefone', so(S.contato.telefone).length >= 10, 'WhatsApp com DDD.');
    exige('contato.email', emailValido(S.contato.email), 'E-mail inválido.');
    if (assinatura.ativa) {
      exige('assinante.cpf', cpfValido(S.assinante.cpf), 'CPF inválido.');
      if (S.situacao !== 'abrir') exige('assinante.cnpj', cnpjValido(S.assinante.cnpj), 'CNPJ inválido.');
      else {
        const e = S.assinante.endereco;
        exige('assinante.endereco.cep', so(e.cep).length === 8, 'CEP com 8 números.');
        exige('assinante.endereco.logradouro', e.logradouro.trim(), 'Informe a rua.');
        exige('assinante.endereco.numero', e.numero.trim(), 'Informe o número.');
        exige('assinante.endereco.municipio', e.municipio.trim(), 'Informe a cidade.');
        exige('assinante.endereco.uf', /^[a-z]{2}$/i.test(e.uf.trim()), 'UF.');
      }
    }
  }
  if (S.etapa === 3) {
    if (S.situacao === 'abrir') exige('empresa.nomes.0', S.empresa.nomes[0].trim().length >= 3, 'Informe ao menos uma opção de nome.');
    else { exige('empresa.cnpj', cnpjValido(S.empresa.cnpj), 'CNPJ inválido.'); exige('empresa.razaoSocial', S.empresa.razaoSocial.trim(), 'Informe a razão social.'); }
    exige('empresa.atividade', S.empresa.atividade.trim().length >= 10, 'Conte um pouco mais sobre o que a empresa faz.');
    exige('empresa.tipoAtividade', S.empresa.tipoAtividade, 'Escolha uma opção.');
    if (S.situacao === 'abrir') exige('empresa.local', S.empresa.local, 'Escolha onde vai funcionar.');
    exige('empresa.endereco.cep', so(S.empresa.endereco.cep).length === 8, 'CEP com 8 números.');
    exige('empresa.endereco.numero', S.empresa.endereco.numero.trim(), 'Informe o número.');
    exige('empresa.endereco.municipio', S.empresa.endereco.municipio.trim(), 'Informe a cidade.');
  }
  if (S.etapa === 4) {
    S.socios.forEach((s, i) => {
      exige(`socios.${i}.nome`, s.nome.trim().split(/\s+/).length >= 2, 'Nome completo.');
      exige(`socios.${i}.cpf`, cpfValido(s.cpf), 'CPF inválido.');
      if (s.email) exige(`socios.${i}.email`, emailValido(s.email), 'E-mail inválido.');
      exige(`socios.${i}.estadoCivil`, s.estadoCivil, 'Selecione.');
      if (S.socios.length > 1) exige(`socios.${i}.participacao`, Number(s.participacao) > 0, 'Informe a %.');
    });
    const cpfs = S.socios.map((s) => so(s.cpf));
    cpfs.forEach((c, i) => { if (c && cpfs.indexOf(c) !== i) er[`socios.${i}.cpf`] = 'CPF repetido.'; });
    if (S.socios.length > 1 && Math.abs(S.socios.reduce((t, s) => t + (Number(s.participacao) || 0), 0) - 100) > .01) er._soma = 'A soma das participações precisa dar 100%.';
  }
  if (S.etapa === 5) {
    const arqs = S.pedido.arquivos;
    S.pedido.documentos.filter((d) => d.obrigatorio).forEach((d) => { if (!arqs.some((a) => a.doc === d.id) && !S.docsDepois.includes(d.id)) er[`doc:${d.id}`] = 'Envie ou marque "envio depois".'; });
  }
  return er;
}
function mostraErros(er) {
  $$('.campo .msg-erro').forEach((m) => m.remove()); $$('.campo.erro').forEach((c) => c.classList.remove('erro'));
  Object.entries(er).forEach(([k, msg]) => {
    if (k.startsWith('doc:')) { const d = $(`[data-doc="${k.slice(4)}"]`); if (d) d.style.borderColor = 'var(--erro)'; return; }
    const c = $(`[data-campo="${k}"]`); if (!c) return;
    c.classList.add('erro'); c.insertAdjacentHTML('beforeend', `<span class="msg-erro">${msg}</span>`);
  });
  const primeiro = $('.campo.erro, .doc[style*="erro"]');
  if (primeiro) primeiro.scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (er._soma) aviso(er._soma, true);
}

// ---------- servidor ----------
async function chama(caminho, { method = 'GET', body, token } = {}) {
  const r = await fetch('/api/contratacao' + caminho, { method, headers: { 'Content-Type': 'application/json', ...(token ? { 'x-token': token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || 'Não foi possível agora. Tente de novo.');
  return j;
}
const dadosEnvio = () => ({ plano: S.plano, situacao: S.situacao, ramo: S.ramo || '', contato: S.contato, assinante: S.assinante, empresa: { ...S.empresa, capital: valorNum(S.empresa.capital), faturamento: valorNum(S.empresa.faturamento) }, socios: S.socios, docsDepois: S.docsDepois });
async function sincroniza() {
  if (S.pedido && S.pedido.token) {
    try { const r = await chama(`/${S.pedido.id}`, { method: 'PUT', body: dadosEnvio(), token: S.pedido.token }); S.pedido = { ...S.pedido, ...r }; return; } catch (err) { if (S.fechado || !/não encontrado/i.test(err.message)) throw err; }
  }
  const r = await chama('', { method: 'POST', body: dadosEnvio() });
  S.pedido = r;
}

function envia(docId, arquivos) {
  const card = $(`[data-doc="${docId}"]`);
  const barra = card && $('.barra', card), fill = barra && $('i', barra);
  const lista = [...arquivos];
  const proximo = () => {
    const f = lista.shift();
    if (!f) { salva(); desenha(); return; }
    if (f.size > 10 * 1024 * 1024) { aviso(`${f.name} passa de 10 MB. Tire uma foto menor ou envie em PDF.`, true); return proximo(); }
    const tipo = f.type || (/\.pdf$/i.test(f.name) ? 'application/pdf' : /\.heic$/i.test(f.name) ? 'image/heic' : '');
    const x = new XMLHttpRequest();
    x.open('POST', `/api/contratacao/${S.pedido.id}/arquivos?doc=${encodeURIComponent(docId)}&nome=${encodeURIComponent(f.name)}`);
    x.setRequestHeader('Content-Type', tipo || 'application/octet-stream');
    x.setRequestHeader('x-token', S.pedido.token);
    if (barra) barra.hidden = false;
    x.upload.onprogress = (ev) => { if (fill && ev.lengthComputable) fill.style.width = `${(ev.loaded / ev.total) * 100}%`; };
    x.onload = () => {
      let j = {}; try { j = JSON.parse(x.responseText); } catch { /* */ }
      if (x.status >= 200 && x.status < 300) { S.pedido = { ...S.pedido, ...j }; S.docsDepois = S.docsDepois.filter((d) => d !== docId); aviso('Documento recebido.'); }
      else aviso(j.erro || 'Não foi possível enviar o arquivo.', true);
      proximo();
    };
    x.onerror = () => { aviso('Sem conexão. Tente de novo.', true); desenha(); };
    x.send(f);
  };
  proximo();
}

// ---------- desenho ----------
function desenha() {
  $('#passos').innerHTML = ETAPAS.map(([t, d], i) => `<li class="${S.concluido || i < S.etapa ? 'feito' : i === S.etapa ? 'atual' : ''} ${i === CADASTRO ? 'parte2' : ''}">${t}<span>${d}</span></li>`).join('');
  const parte = S.etapa < CADASTRO ? `<b>Parte 1 de 2:</b> fechar o plano` : `<b>Parte 2 de 2:</b> cadastro da empresa`;
  $('#parte').innerHTML = S.concluido ? '' : `${parte} · ${ETAPAS[S.etapa][0]}`;
  const el = $('#etapa');
  el.innerHTML = S.concluido ? etapaFim() : [etapaPlano, etapaContato, etapaContrato, etapaEmpresa, etapaSocios, etapaDocumentos][S.etapa]();
  const chave = S.concluido ? 'fim' : S.etapa;
  if (desenha.ultima !== chave) { el.style.animation = 'none'; void el.offsetWidth; el.style.animation = ''; desenha.ultima = chave; }
  else el.style.animation = 'none';
  liga();
}
async function vai(n) {
  if (S.fechado && n < CADASTRO) return; // contrato fechado: plano e contato não mudam mais
  if (!S.fechado && n > 2) return;
  if (n > S.etapa) {
    const er = erros(); if (Object.keys(er).length) return mostraErros(er);
    if (!S.fechado && n === 2 && assinatura.ativa) {
      const btn = $('[data-avanca]'); if (btn) { btn.disabled = true; btn.innerHTML = '<span class="carregando"></span> Gerando o contrato…'; }
      try { await geraContrato(); } catch (err) { aviso(err.message, true); desenha(); return; }
    }
    if (S.fechado) {
      const btn = $('[data-avanca]'); if (btn) { btn.disabled = true; btn.innerHTML = '<span class="carregando"></span> Salvando…'; }
      try { await sincroniza(); } catch (err) { aviso(err.message, true); desenha(); return; }
    }
  }
  S.etapa = n; salva(); desenha();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function liga() {
  $$('[data-plano]').forEach((b) => b.addEventListener('click', () => { S.plano = b.dataset.plano; S.situacao = S.plano === 'mensal_mei' ? 'mei' : (S.situacao === 'mei' ? '' : S.situacao); if (S.plano === 'mensal_mei') S.socios = S.socios.slice(0, 1); salva(); desenha(); }));
  $$('[data-sit]').forEach((b) => b.addEventListener('click', () => { S.situacao = b.dataset.sit; salva(); desenha(); }));
  $$('[data-chip]').forEach((b) => b.addEventListener('click', () => { poe(b.dataset.chip, b.dataset.v); salva(); $$(`[data-chip="${b.dataset.chip}"]`).forEach((x) => x.classList.toggle('sel', x === b)); }));
  $$('[data-k]').forEach((inp) => {
    const ev = inp.type === 'checkbox' || inp.tagName === 'SELECT' ? 'change' : 'input';
    inp.addEventListener(ev, () => {
      let v = inp.type === 'checkbox' ? inp.checked : inp.value;
      if (inp.dataset.m) { const f = MASCARA[inp.dataset.m](v); if (f !== inp.value) inp.value = f; v = so(v); }
      poe(inp.dataset.k, v); salva();
      const c = inp.closest('.campo.erro'); if (c) { c.classList.remove('erro'); const m = $('.msg-erro', c); if (m) m.remove(); }
      if (/estadoCivil$/.test(inp.dataset.k)) desenha();
      if (/participacao$/.test(inp.dataset.k)) atualizaSoma();
      if (/\.endereco\.cep$/.test(inp.dataset.k) && so(v).length === 8) buscaCep(so(v), inp.dataset.k.replace(/\.cep$/, ''));
    });
  });
  $$('[data-avanca]').forEach((b) => b.addEventListener('click', () => vai(S.etapa + 1)));
  $$('[data-volta]').forEach((b) => b.addEventListener('click', () => vai(S.etapa - 1)));
  $$('[data-ir]').forEach((b) => b.addEventListener('click', () => vai(+b.dataset.ir)));
  const mais = $('#maisSocio'); if (mais) mais.addEventListener('click', () => { S.socios.push(novoSocio()); salva(); desenha(); });
  $$('[data-tira]').forEach((b) => b.addEventListener('click', () => { S.socios.splice(+b.dataset.tira, 1); salva(); desenha(); }));
  const bc = $('#buscaCnpj'); if (bc) bc.addEventListener('click', buscaCnpj);
  $$('[data-envia]').forEach((inp) => inp.addEventListener('change', () => { if (inp.files.length) envia(inp.dataset.envia, inp.files); }));
  $$('[data-doc]').forEach((card) => {
    card.addEventListener('dragover', (ev) => { ev.preventDefault(); card.classList.add('arrastando'); });
    card.addEventListener('dragleave', () => card.classList.remove('arrastando'));
    card.addEventListener('drop', (ev) => { ev.preventDefault(); card.classList.remove('arrastando'); if (ev.dataTransfer.files.length) envia(card.dataset.doc, ev.dataTransfer.files); });
  });
  $$('[data-depois]').forEach((cb) => cb.addEventListener('change', () => { const id = cb.dataset.depois; S.docsDepois = cb.checked ? [...new Set([...S.docsDepois, id])] : S.docsDepois.filter((d) => d !== id); salva(); desenha(); }));
  $$('[data-apaga]').forEach((b) => b.addEventListener('click', async () => {
    try { const r = await chama(`/${S.pedido.id}/arquivos/${b.dataset.apaga}`, { method: 'DELETE', token: S.pedido.token }); S.pedido = { ...S.pedido, ...r }; salva(); desenha(); } catch (err) { aviso(err.message, true); }
  }));
  const env = $('#enviar'); if (env) env.addEventListener('click', enviaCadastro);
  $$('[data-decl]').forEach((cb) => cb.addEventListener('change', () => { if (cb.checked) marcadas.add(cb.dataset.decl); else marcadas.delete(cb.dataset.decl); }));
  $$('[data-codigo]').forEach((b) => b.addEventListener('click', () => pedeCodigo(b)));
  const ass = $('#assinar'); if (ass) ass.addEventListener('click', assina);
  const cod = $('#codigo'); if (cod) { cod.addEventListener('input', () => { cod.value = so(cod.value).slice(0, 6); }); cod.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') assina(); }); }
  const fe = $('#fechar'); if (fe) fe.addEventListener('click', fechaPlano);
  const novo = $('#novoPedido'); if (novo) novo.addEventListener('click', (ev) => { ev.preventDefault(); localStorage.removeItem(CHAVE); location.href = '/contratar'; });
}
function atualizaSoma() {
  const el = $('#soma'); if (!el) return;
  const soma = S.socios.reduce((t, s) => t + (Number(s.participacao) || 0), 0); const ok = Math.abs(soma - 100) < .01;
  el.className = `soma ${ok ? 'boa' : 'ruim'}`; el.textContent = `Soma das participações: ${soma.toLocaleString('pt-BR')}%${ok ? ' ✓' : ' (precisa dar 100%)'}`;
}

async function buscaCep(cep, base) {
  const info = $('#cepInfo'); if (info) info.textContent = 'Buscando endereço…';
  try {
    const r = await chama(`/cep/${cep}`);
    const end = pega(base);
    Object.assign(end, { logradouro: r.logradouro || end.logradouro, bairro: r.bairro || end.bairro, municipio: r.municipio || end.municipio, uf: r.uf || end.uf, numero: end.numero || r.numero || '' });
    salva();
    ['logradouro', 'bairro', 'municipio', 'uf', 'numero'].forEach((k) => { const i = $(`[data-k="${base}.${k}"]`); if (i) i.value = end[k]; });
    if (info) info.textContent = '';
    const n = $(`[data-k="${base}.numero"]`); if (n && !n.value) n.focus();
  } catch { if (info) info.textContent = 'CEP não encontrado. Preencha o endereço abaixo.'; }
}
async function buscaCnpj() {
  if (!cnpjValido(S.empresa.cnpj)) return mostraErros({ 'empresa.cnpj': 'CNPJ inválido.' });
  const b = $('#buscaCnpj'); b.disabled = true; b.innerHTML = '<span class="carregando"></span>';
  try {
    const r = await fetch(`/api/empresa/${so(S.empresa.cnpj)}`).then((x) => x.json());
    if (r.erro) throw new Error(r.erro);
    const em = r.empresa || {};
    S.empresa.razaoSocial = em.razaoSocial || S.empresa.razaoSocial;
    S.empresa.fantasia = em.nomeFantasia || S.empresa.fantasia;
    if (!S.empresa.atividade && em.atividade) S.empresa.atividade = em.atividade;
    if (em.cep) Object.assign(S.empresa.endereco, { cep: so(em.cep), logradouro: em.logradouro || '', numero: em.numero || '', complemento: em.complemento || '', bairro: em.bairro || '', municipio: em.municipio || '', uf: em.uf || '' });
    else Object.assign(S.empresa.endereco, { municipio: em.municipio || S.empresa.endereco.municipio, uf: em.uf || S.empresa.endereco.uf });
    if (Array.isArray(em.socios) && em.socios.length && !S.socios.some((s) => s.nome)) S.socios = em.socios.slice(0, 10).map((s) => ({ ...novoSocio(), nome: s.nome || '' }));
    salva(); desenha(); aviso('Dados da Receita preenchidos. Confira.');
  } catch (err) { aviso(err.message || 'Não achamos este CNPJ.', true); b.disabled = false; b.innerHTML = `${ic('busca')}Buscar`; }
}

async function geraContrato() {
  await sincroniza();
  doc = await chama(`/${S.pedido.id}/contrato`, { method: 'POST', token: S.pedido.token });
  marcadas = new Set(); codigo = null;
}
async function pedeCodigo(b) {
  if (doc.contrato.declaracoes.some((d) => !marcadas.has(d.id))) return aviso('Marque todas as declarações para assinar.', true);
  const antes = b.innerHTML; b.disabled = true; b.innerHTML = '<span class="carregando"></span> Enviando…';
  try {
    codigo = await chama(`/${S.pedido.id}/codigo`, { method: 'POST', token: S.pedido.token, body: { canal: b.dataset.codigo, hash: doc.hash, declaracoes: [...marcadas] } });
    guardaTexto(); $('#codigo').focus();
  } catch (err) { aviso(err.message, true); b.disabled = false; b.innerHTML = antes; }
}
// Redesenha sem perder o ponto da leitura do contrato
function guardaTexto() { const y = $('.papel') ? $('.papel').scrollTop : 0; desenha(); if ($('.papel')) $('.papel').scrollTop = y; }
async function assina() {
  const b = $('#assinar'), v = so($('#codigo').value);
  if (v.length !== 6) return aviso('Digite os 6 números do código.', true);
  if (b.disabled) return;
  b.disabled = true; b.innerHTML = '<span class="carregando"></span> Assinando…';
  try {
    const r = await chama(`/${S.pedido.id}/assinar`, { method: 'POST', token: S.pedido.token, body: { codigo: v, hash: doc.hash } });
    S.pedido = { ...S.pedido, ...r };
    S.fechado = { protocolo: r.protocolo, em: r.assinado.em, pdf: r.assinado.pdf };
    // O que já foi informado para assinar não é pedido de novo no cadastro
    if (S.situacao !== 'abrir') S.empresa.cnpj = S.assinante.cnpj;
    if (!S.socios[0].nome && !S.socios[0].cpf) Object.assign(S.socios[0], { nome: S.contato.nome, cpf: S.assinante.cpf, email: S.contato.email, telefone: S.contato.telefone });
    S.etapa = CADASTRO; codigo = null; $('#aviso').hidden = true;
    salva(); desenha(); window.scrollTo({ top: 0, behavior: 'smooth' });
    if (S.situacao !== 'abrir') buscaCnpj();
  } catch (err) { aviso(err.message, true); b.disabled = false; b.innerHTML = `${ic('check')}Assinar contrato`; }
}

async function fechaPlano() {
  if (!S.aceiteTermos || !S.aceitePrivacidade) return aviso('Marque as duas confirmações para fechar o plano.', true);
  const b = $('#fechar'); b.disabled = true; b.innerHTML = '<span class="carregando"></span> Fechando…';
  try {
    await sincroniza();
    const r = await chama(`/${S.pedido.id}/concluir`, { method: 'POST', token: S.pedido.token, body: { ...dadosEnvio(), aceiteTermos: true, aceitePrivacidade: true } });
    S.pedido = { ...S.pedido, ...r };
    S.fechado = { protocolo: r.protocolo, em: new Date().toISOString() };
    S.etapa = CADASTRO;
    salva(); desenha(); window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (err) { aviso(err.message, true); b.disabled = false; b.innerHTML = `${ic('check')}Fechar o plano`; }
}

async function enviaCadastro() {
  const faltando = S.pedido.documentos.filter((d) => d.obrigatorio && !S.pedido.arquivos.some((a) => a.doc === d.id) && !S.docsDepois.includes(d.id));
  if (faltando.length) return mostraErros(erros());
  const b = $('#enviar'); b.disabled = true; b.innerHTML = '<span class="carregando"></span> Enviando…';
  try {
    await sincroniza();
    const r = await chama(`/${S.pedido.id}/cadastro`, { method: 'POST', token: S.pedido.token, body: dadosEnvio() });
    S.concluido = { protocolo: r.protocolo, em: new Date().toISOString() };
    S.pedido = { ...S.pedido, ...r }; // a chave fica neste aparelho para mandar documentos depois
    salva(); desenha(); window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (err) { aviso(err.message, true); b.disabled = false; b.innerHTML = `${ic('check')}Enviar cadastro`; }
}

Promise.all([fetch('/api/config').then((r) => r.json()), chama('/assinatura').catch(() => assinatura)]).then(async ([c, a]) => {
  config = c; assinatura = a;
  if (a.ativa) { ETAPAS[1][0] = 'Seus dados'; ETAPAS[1][1] = 'de quem assina'; ETAPAS[2][1] = 'leitura e assinatura'; }
  desenha();
  // Reabriu a página na hora de assinar: gera o contrato de novo com os dados salvos
  if (a.ativa && !S.fechado && S.etapa === 2) {
    try { await geraContrato(); } catch (err) { S.etapa = 1; salva(); aviso(err.message, true); }
    desenha();
  }
}).catch(() => desenha());
