# Instruções para o Claude

## Notas fiscais (XML de NF-e / NFC-e)

Sempre que o usuário enviar XMLs de notas fiscais, gere os relatórios automaticamente, sem esperar ele pedir. Os
arquivos costumam chegar em `.zip` ou `.rar` com os XMLs e um `rel_nfce.pdf`.

1. Garanta as dependências (só instale o que faltar):
   `pip install reportlab matplotlib` e `apt-get install -y poppler-utils libarchive-tools`.
2. Rode o gerador, com a saída na pasta de rascunho (scratchpad) da sessão:
   `python3 -I ferramentas/notas_fiscais/gerar_relatorios.py <scratchpad>/relatorios_<período> <arquivos enviados>`
3. Envie os PDFs gerados ao usuário (SendUserFile), que são o `Resumo_DAS_…` e o `Relatorio_Vendas_…`.
4. Responda em português, curto, para quem não é da área fiscal:
   - o total de cada mês e a quantidade de notas;
   - a tabela de preenchimento do PGDAS-D de cada mês. Mostre opção, receita e o que marcar em COFINS / ICMS / PIS,
     e lembre que cada linha "com substituição" é uma linha nova no PGDAS-D (botão "+");
   - o vencimento do DAS;
   - os pontos de atenção que aparecerem no `resumo.json` ou no PDF.
5. Os valores de monofásico e ST são estimativas. Diga uma vez que o contador deve conferir.

Não faça commit dos PDFs nem dos XMLs no repositório. Eles têm dados fiscais do cliente.

Clientes já atendidos:
- RENAN RODRIGUES DE OLIVEIRA NASCIMENTO, CNPJ 66.338.677/0001-42, Mairinque/SP. Mercado/padaria no Simples
  Nacional, só revenda (Anexo I), NFC-e séries 1 e 2. Em out/2026 e nov/2026, só cerca de 7–10% dos pedidos tiveram
  nota.
- ALPHA 3D SOLUTIONS LTDA, CNPJ 66.692.629/0001-58, Barueri/SP. Peças impressas em 3D (produção própria, CFOP
  5101/6107) e revenda de produtos Dell (CFOP 6108), vendas pelo Mercado Livre. Em set/2026 vieram os PDFs das DANFEs,
  não os XMLs. Nesse caso os PDFs são lidos com `pdftotext`.
