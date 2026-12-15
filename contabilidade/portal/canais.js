// Canais de envio do relacionamento com o cliente.
// E-mail: Resend (RESEND_API_KEY e EMAIL_FROM com domínio verificado no Resend).
// WhatsApp: API oficial do WhatsApp Business (Meta Cloud API). Mensagens iniciadas pela empresa
// exigem um modelo aprovado pela Meta: WHATSAPP_TOKEN, WHATSAPP_PHONE_ID, WHATSAPP_TEMPLATE
// (nome do modelo, com 3 variáveis: nome, resumo e link) e WHATSAPP_TEMPLATE_LANG (padrão pt_BR).

const emailAtivo = () => !!process.env.RESEND_API_KEY;
const whatsappAtivo = () => !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID && process.env.WHATSAPP_TEMPLATE);

function textoDeHtml(html) {
  return String(html).replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (m, href, t) => `${t.replace(/<[^>]+>/g, '').trim()}: ${href}`)
    .replace(/<(br|\/p|\/h\d|\/div|\/li|\/tr)[^>]*>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*/g, '\n\n').trim();
}

// para: um endereço ou uma lista; anexos: [{ nome, conteudo (Buffer) }]
async function enviaEmail({ para, assunto, html, responderPara, anexos }) {
  if (!emailAtivo()) return { ok: false, erro: 'e-mail não configurado' };
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM || 'Kontaby Contabilidade <contato@vmcontabil.com.br>', to: Array.isArray(para) ? para : [para], subject: assunto, html, text: textoDeHtml(html), reply_to: responderPara,
      ...(anexos && anexos.length ? { attachments: anexos.map((a) => ({ filename: a.nome, content: Buffer.from(a.conteudo).toString('base64') })) } : {}),
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) return { ok: false, erro: `Resend ${res.status}: ${(await res.text()).slice(0, 200)}` };
  return { ok: true };
}

// Variáveis de modelo do WhatsApp não aceitam quebra de linha, tabulação nem mais de 4 espaços seguidos
const limpaVar = (s) => String(s).replace(/[\n\t]+/g, ' · ').replace(/ {4,}/g, ' ').slice(0, 900);

async function enviaWhatsapp({ numero, variaveis }) {
  if (!whatsappAtivo()) return { ok: false, erro: 'WhatsApp não configurado' };
  const para = String(numero || '').replace(/\D/g, '');
  if (para.length < 10) return { ok: false, erro: 'número de WhatsApp inválido' };
  const res = await fetch(`https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: para.startsWith('55') ? para : `55${para}`,
      type: 'template',
      template: {
        name: process.env.WHATSAPP_TEMPLATE,
        language: { code: process.env.WHATSAPP_TEMPLATE_LANG || 'pt_BR' },
        components: [{ type: 'body', parameters: variaveis.map((v) => ({ type: 'text', text: limpaVar(v) })) }],
      },
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) return { ok: false, erro: `WhatsApp ${res.status}: ${(await res.text()).slice(0, 200)}` };
  return { ok: true };
}

// Envio por modelo aprovado na Meta (WhatsApp Cloud API), com PDF opcional no cabeçalho do modelo.
// Usado nos avisos do escritório: guia do DAS, nota emitida, lembrete de vencimento, parcela.
const whatsappBase = () => !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID);
let transporteWhats = (url, opcoes) => fetch(url, opcoes);
async function enviaModelo({ numero, modelo, variaveis = [], documento }) {
  if (!whatsappBase()) return { ok: false, erro: 'WhatsApp não configurado' };
  if (!modelo) return { ok: false, erro: 'modelo de mensagem não configurado' };
  const para = String(numero || '').replace(/\D/g, '');
  if (para.length < 10) return { ok: false, erro: 'número de WhatsApp inválido' };
  const componentes = [];
  if (documento && documento.link) componentes.push({ type: 'header', parameters: [{ type: 'document', document: { link: documento.link, filename: documento.nome || 'documento.pdf' } }] });
  if (variaveis.length) componentes.push({ type: 'body', parameters: variaveis.map((v) => ({ type: 'text', text: limpaVar(v) })) });
  const res = await transporteWhats(`https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: para.startsWith('55') ? para : `55${para}`, type: 'template', template: { name: modelo, language: { code: process.env.WHATSAPP_TEMPLATE_LANG || 'pt_BR' }, components: componentes } }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) return { ok: false, erro: `WhatsApp ${res.status}: ${(await res.text()).slice(0, 200)}` };
  return { ok: true };
}

// Código de uso único (assinatura do contrato): modelo da categoria "Autenticação" na Meta, com botão de copiar.
const codigoWhatsappAtivo = () => whatsappBase() && !!process.env.WHATSAPP_TPL_CODIGO;
async function enviaCodigoWhatsapp({ numero, codigo }) {
  if (!codigoWhatsappAtivo()) return { ok: false, erro: 'WhatsApp não configurado' };
  const para = String(numero || '').replace(/\D/g, '');
  const param = [{ type: 'text', text: String(codigo) }];
  const res = await transporteWhats(`https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: para.length > 11 ? para : `55${para}`, type: 'template', template: { name: process.env.WHATSAPP_TPL_CODIGO, language: { code: process.env.WHATSAPP_TEMPLATE_LANG || 'pt_BR' }, components: [{ type: 'body', parameters: param }, { type: 'button', sub_type: 'url', index: '0', parameters: param }] } }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) return { ok: false, erro: `WhatsApp ${res.status}: ${(await res.text()).slice(0, 200)}` };
  return { ok: true };
}

module.exports = { codigoWhatsappAtivo, enviaCodigoWhatsapp, emailAtivo, whatsappAtivo, whatsappBase, enviaEmail, enviaWhatsapp, enviaModelo, limpaVar, _setTransporteWhats: (f) => { transporteWhats = f || ((url, o) => fetch(url, o)); } };
