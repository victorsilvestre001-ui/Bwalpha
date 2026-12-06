#!/usr/bin/env python3
"""Relatório mensal da carteira de aportes (pedido do dono em 12/2026).

Baixa os preços do Yahoo Finance e mostra, para cada ativo do plano:
preço, distância da média de 10 meses, zona (comprar mais / normal / pular / vender parte)
e quanto comprar no mês com R$ 1.500 em ações brasileiras e R$ 1.500 em IVVB11.
Uso: python3 carteira/relatorio_mensal.py
"""
import json, ssl, urllib.request, datetime as dt, os

PLANO_BR = [  # (ticker, empresa, setor, valor base por mês em R$)
    ('TAEE11', 'Taesa', 'Energia', 300), ('CMIG4', 'Cemig', 'Energia', 225), ('ISAE4', 'ISA Energia', 'Energia', 150),
    ('BBSE3', 'BB Seguridade', 'Seguros', 150), ('PSSA3', 'Porto Seguro', 'Seguros', 150), ('CXSE3', 'Caixa Seguridade', 'Seguros', 150),
    ('ITSA4', 'Itaúsa', 'Banco', 225), ('VIVT3', 'Vivo', 'Telecom', 150),
]
PLANO_EUA = [('IVVB11', 'S&P 500 (ETF)', 'EUA', 1500)]
OBSERVAR = [('EMBJ3', 'Embraer'), ('EGIE3', 'Engie'), ('ABEV3', 'Ambev')]

def baixa(t, intervalo, faixa):
    url = f'https://query1.finance.yahoo.com/v8/finance/chart/{t}.SA?interval={intervalo}&range={faixa}&events=div'
    ctx = ssl.create_default_context(cafile=os.environ.get('SSL_CERT_FILE') or os.environ.get('REQUESTS_CA_BUNDLE'))
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
    with urllib.request.urlopen(req, timeout=30, context=ctx) as r:
        return json.load(r)['chart']['result'][0]

def dados(t):
    m = baixa(t, '1mo', '2y'); d = baixa(t, '1d', '1y')
    fech = [x for x in m['indicators']['quote'][0]['close'] if x]
    preco = d['meta'].get('regularMarketPrice') or [x for x in d['indicators']['quote'][0]['close'] if x][-1]
    media = sum(fech[-10:]) / len(fech[-10:])
    divs = sum(e['amount'] for e in ((d.get('events') or {}).get('dividends') or {}).values())
    quando = dt.datetime.utcfromtimestamp(d['meta'].get('regularMarketTime', 0) - 10800).strftime('%d/%m/%Y')
    return dict(preco=preco, dist=100 * (preco / media - 1), dy=100 * divs / preco, data=quando)

def brl(v, casas=2):
    return f'{v:,.{casas}f}'.replace(',', 'X').replace('.', ',').replace('X', '.')

def zona(dist):
    if dist < 0: return 'COMPRAR MAIS'
    if dist < 15: return 'normal'
    if dist < 20: return 'PULAR este mês'
    return 'VENDER UMA PARTE'

def plano(lista, total):
    info = {t: dados(t) for t, *_ in lista}
    # quem está 15%+ acima da média não recebe; o dinheiro vai para quem está abaixo da média (ou para os demais)
    ativos = [(t, base) for t, _, _, base in lista if info[t]['dist'] < 15]
    sobra = sum(base for t, _, _, base in lista if info[t]['dist'] >= 15)
    baratos = [t for t, _ in ativos if info[t]['dist'] < 0] or [t for t, _ in ativos]
    peso_b = sum(b for t, b in ativos if t in baratos) or 1
    valor = {t: 0.0 for t, *_ in lista}
    for t, b in ativos:
        mult = 1.3 if info[t]['dist'] < 0 else 1.0  # abaixo da média: 30% a mais
        valor[t] = b * mult + (sobra * b / peso_b if t in baratos else 0)
    if not ativos: valor = {t: base for t, _, _, base in lista}  # tudo caro: mantém o plano base
    escala = total / sum(valor.values())
    return info, {t: v * escala for t, v in valor.items()}

def tabela(titulo, lista, total):
    info, valor = plano(lista, total)
    print(f'\n### {titulo} (R$ {brl(total, 0)}/mês)\n')
    print('| Ativo | Empresa | Preço | vs média 10m | Dividendo 12m | Zona | Comprar no mês | Quantidade |')
    print('|---|---|---|---|---|---|---|---|')
    for t, nome, _, _ in lista:
        i = info[t]; v = valor[t]; q = int(v // i['preco'])
        print(f"| {t} | {nome} | R$ {brl(i['preco'])} | {brl(i['dist'], 1) if i['dist'] < 0 else '+' + brl(i['dist'], 1)}% | {brl(i['dy'], 1)}% | {zona(i['dist'])} | R$ {brl(v, 0)} | {q} |")
    return info

if __name__ == '__main__':
    print(f'## Carteira do mês — {dt.date.today().strftime("%m/%Y")}')
    info = tabela('Ações brasileiras', PLANO_BR, 1500)
    tabela('Ações americanas', PLANO_EUA, 1500)
    print('\n### Em observação (entram quando ficarem abaixo da média)\n')
    for t, nome in OBSERVAR:
        try:
            i = dados(t); z = 'pode entrar (abaixo da média)' if i['dist'] < 0 else 'esperar' if i['dist'] < 15 else 'cara, esperar'
            print(f"- {t} ({nome}): R$ {brl(i['preco'])}, {brl(i['dist'], 1)}% vs média de 10 meses — {z}")
        except Exception as e:
            print(f'- {t} ({nome}): sem dados ({e})')
    data = next(iter(info.values()))['data']
    print(f'\nPreços de fechamento de {data} (Yahoo Finance). Compre no fracionário (ticker + F). '
          'Zonas: abaixo da média = comprar mais; 0–15% = normal; 15–20% = pular; acima de 20% = vender uma parte. '
          'Estudo, não recomendação de investimento.')
