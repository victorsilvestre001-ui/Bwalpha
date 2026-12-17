# Relatórios de notas fiscais

`gerar_relatorios.py` lê os XMLs de NF-e / NFC-e de um ou mais meses e gera, para cada empresa (CNPJ emitente):

1. **Resumo_DAS_…pdf**: receita bruta do mês e como preencher o PGDAS-D. A receita é separada por:
   - atividade (revenda ou industrialização, pelo CFOP);
   - ICMS-ST (pelo CFOP 5405/5403/5401… ou pelo CSOSN 201/202/203/500);
   - PIS/COFINS monofásico (estimado pelo NCM) ou por ST (cigarros).

   O resumo também traz o vencimento do DAS e os pontos de atenção.
2. **Relatorio_Vendas_…pdf**: vendas com nota por dia (com média móvel de 7 dias), por dia da semana e por
   caixa ou cliente. Traz ainda o resumo por produto, o top 40 e a lista completa de produtos.

## Uso

```bash
pip install reportlab matplotlib          # se faltar
apt-get install -y poppler-utils libarchive-tools   # pdftotext e bsdtar (para .rar)
python3 -I ferramentas/notas_fiscais/gerar_relatorios.py PASTA_SAIDA arquivo1.rar arquivo2.zip pasta_xml/ ...
```

As entradas podem ser `.zip`, `.rar`, pastas ou `.xml` soltos. O script:
- desconsidera notas canceladas (evento 110111) e não autorizadas;
- desconta da receita as devoluções de venda (finNFe = 4).

Se houver um `rel_nfce.pdf` (relatório de NFC-e do sistema) junto, ele é usado para saber o caixa de cada pedido e
para conferir o total. Ao final, o script grava `resumo.json` com os valores de cada mês.

## Limitações

- O monofásico de PIS/COFINS é estimado pelo NCM (bebidas frias 2201/2202/2203, higiene pessoal 3303–3307,
  sabonete, escova dental e óleo lubrificante). Se o NCM estiver errado no cadastro, a estimativa erra junto.
- O ICMS-ST segue o que foi emitido em cada nota. Quando o cadastro de ST do produto está errado, a separação também
  fica errada.
- O relatório de vendas mostra só as vendas **com nota**. O total vendido no sistema precisa do relatório de vendas
  do próprio sistema.
