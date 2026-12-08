# Lançamento do app Kontaby nas lojas

O app é a própria **Área do Cliente** do site, empacotada como aplicativo. No Android ela abre
em tela cheia, sem barra de endereço (Trusted Web Activity). Toda melhoria publicada no site
aparece no app na hora, sem mandar atualização para a loja.

## O que já está pronto no site

| Item | Onde |
|---|---|
| Manifesto do app (nome, ícones, cores, atalhos, capturas) | `public/area.webmanifest` |
| Ícones 192/512, ícone adaptável (maskable) e ícone do iPhone | `public/img/` |
| Funciona como app instalado e mostra aviso quando está sem internet | `public/sw.js` |
| Política de privacidade (obrigatória nas lojas) | `/privacidade` |
| Exclusão de conta dentro do app (obrigatória na Play Store) | Área do Cliente › Minha conta |
| Link de exclusão para a ficha da loja | `/privacidade#excluir-conta` |
| Ligação site ↔ app Android (tira a barra de endereço) | `/.well-known/assetlinks.json` (variáveis `ANDROID_PACKAGE` e `ANDROID_SHA256`) |
| Configuração do projeto Android | `app-loja/android/twa-manifest.json` |
| Banner, ícone e capturas para a ficha da loja | `app-loja/imagens/` |

## Antes de lançar (decisões)

1. **Domínio próprio.** O app fica preso ao endereço do site. Registre `kontaby.com.br` (cerca de R$ 40/ano no registro.br),
   aponte para o Railway e troque `host` no `twa-manifest.json` **antes** de gerar o app. Trocar depois exige publicar o app de novo.
2. **Marca.** Pesquise "Kontaby" no INPI (classes 35 e 42) antes de divulgar.
3. **Revisão jurídica.** A política de privacidade é um bom ponto de partida, mas vale um advogado conferir.

## Android – Google Play

**Custo:** US$ 25, uma vez só (conta de desenvolvedor). Abra como **organização**, no CNPJ da V&J. Conta pessoal nova
exige um teste fechado com 12 pessoas por 14 dias antes de publicar; conta de organização não.

### Gerar o app (o jeito mais simples, sem instalar nada)
1. Abra **https://www.pwabuilder.com**, cole o endereço da Área do Cliente (`https://SEU-DOMINIO/area`) e clique em *Start*.
2. *Package for stores* › **Android** › *Generate package*. Use os dados do `android/twa-manifest.json`
   (Package ID `br.com.kontaby.app`, nome, cores, URL inicial `/area?app=1`).
3. Baixe o ZIP. Dentro vêm o arquivo **`.aab`** (vai para a loja), a **chave de assinatura** e as senhas dela.
   **Guarde a chave e as senhas em lugar seguro.** Sem elas não dá para atualizar o app.
4. No mesmo ZIP vem um `assetlinks.json`. Copie a impressão digital SHA-256 que está nele.

### Ligar o app ao site
1. No Railway, adicione as variáveis `ANDROID_PACKAGE=br.com.kontaby.app` e `ANDROID_SHA256=<impressão digital>`.
2. Depois de enviar o app à Play Console, vá em *Integridade do app › Assinatura do app* e copie também a SHA-256
   da **chave de assinatura do Google**. Coloque as duas em `ANDROID_SHA256`, separadas por vírgula.
3. Confira em `https://SEU-DOMINIO/.well-known/assetlinks.json`.

### Ficha da loja (Play Console)
- **Nome:** Kontaby: Contabilidade digital
- **Descrição curta (80):** Notas, cupom fiscal, orçamentos e impostos da sua empresa com o seu contador.
- **Descrição completa:**

  > Com o Kontaby a sua empresa fica em dia sem dor de cabeça. Tudo o que você precisa da contabilidade, no celular:
  >
  > • Nota fiscal em segundos: diga para quem, quanto e o quê. O resto o app preenche.
  > • Cupom fiscal no balcão, com o produto e o valor.
  > • Orçamentos profissionais com os dados do cliente puxados pelo CNPJ e link para enviar.
  > • Situação da empresa na Receita, dívidas e pendências, com alertas quando algo muda.
  > • Guias de impostos e lembretes de vencimento por WhatsApp ou e-mail.
  > • Simulador de impostos e análise de impostos pagos a mais.
  >
  > O Kontaby é o aplicativo da V&J Assessoria Contábil, de Sorocaba/SP. Para usar, crie a sua conta com o CNPJ da empresa.

- **Categoria:** Negócios · **E-mail de contato:** o do escritório · **Política de privacidade:** `https://SEU-DOMINIO/privacidade`
- **Imagens:** ícone `imagens/icone-play-512.png`, recurso gráfico `imagens/banner-play-1024x500.png`,
  capturas de celular `imagens/02…07-*.png` (mínimo 2).
- **Exclusão de dados:** URL `https://SEU-DOMINIO/privacidade#excluir-conta`.
- **Segurança dos dados (formulário):** coleta nome, e-mail, telefone, dados financeiros (notas e valores) e
  identificadores da empresa. Os dados são criptografados em trânsito, o usuário pode pedir exclusão, não há
  compartilhamento para publicidade.
- **Acesso para a revisão do Google:** crie uma conta de teste com plano ativo e informe e-mail e senha em
  *Acesso ao app*. Sem isso o Google reprova, porque o app pede login.
- **Classificação de conteúdo:** questionário › Utilitário/Negócios → Livre.

## iPhone – App Store

**Custo:** US$ 99 por ano (Apple Developer, como organização, exige número D-U-N-S grátis da empresa) e um **Mac** com Xcode.
A Apple recusa apps que são "só um site dentro de uma moldura" (regra 4.2). Para passar, a versão iPhone precisa de
algo nativo: notificações de vencimento, leitura de código de barras do produto no cupom, foto de documento.
**Sugestão:** lançar primeiro no Android e, enquanto isso, os clientes de iPhone instalam pelo Safari
(*Compartilhar › Adicionar à Tela de Início*), que já funciona hoje. A versão iOS fica para uma segunda etapa.

## Resumo de custos
| Item | Valor |
|---|---|
| Google Play | US$ 25 (uma vez) |
| Domínio kontaby.com.br | ~R$ 40/ano |
| App Store (depois) | US$ 99/ano + Mac |
