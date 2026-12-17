"""Gera os relatórios mensais a partir dos XMLs de NF-e / NFC-e.

Para cada empresa (CNPJ emitente) encontrada nos arquivos, gera:
  1. Resumo_DAS_<CNPJ>_<período>.pdf      — faturamento do mês e separação da receita para o PGDAS-D
  2. Relatorio_Vendas_<CNPJ>_<período>.pdf — vendas por dia, dia da semana, caixa/cliente e produtos

Uso:
  python3 -I gerar_relatorios.py PASTA_SAIDA ARQUIVO_OU_PASTA [ARQUIVO_OU_PASTA ...]

As entradas podem ser pastas, .zip, .rar ou .xml soltos. Se houver um rel_nfce.pdf (relatório de NFC-e
do sistema) junto dos XMLs, ele é usado para saber o caixa de cada pedido e conferir o total.

Dependências: reportlab, matplotlib, pdftotext (poppler) e bsdtar (libarchive-tools) para .rar.
"""
import sys, os, re, glob, json, shutil, zipfile, subprocess, collections, datetime as dt
import xml.etree.ElementTree as ET

NS = {'n': 'http://www.portalfiscal.inf.br/nfe'}
MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro',
         'Novembro', 'Dezembro']
DSEM = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']

# NCMs com PIS/COFINS monofásico (estimativa): bebidas frias, higiene pessoal e lubrificantes.
# Cigarros (2402) têm PIS/COFINS por substituição tributária (fabricante).
# Medicamentos (3004) ficaram de fora de propósito: no cadastro do mercado há produtos que não são remédio com esse NCM.
MONO = ('2201', '2202', '2203', '3303', '3304', '3305', '3306', '3307', '340111', '340120', '960321',
        '27101932')
CIGARRO = ('2402',)
CFOP_IND = {'101', '103', '105', '107', '109', '111', '116', '118', '122', '124', '125', '401', '201', '410'}
CFOP_ST = {'401', '403', '405', '410', '411'}
CSOSN_ST = {'201', '202', '203', '500'}
CST_ST = {'10', '30', '60', '70'}


def g(e, k):
    if e is None:
        return ''
    return e.findtext('n:' + k, namespaces=NS) or ''


def brl(x):
    return "R$ " + f"{x:,.2f}".replace(',', 'X').replace('.', ',').replace('X', '.')


def num(x, dec=0):
    return f"{x:,.{dec}f}".replace(',', 'X').replace('.', ',').replace('X', '.')


def pct(x, dec=1):
    return num(x * 100, dec) + '%'


def fmt_cnpj(c):
    return f"{c[:2]}.{c[2:5]}.{c[5:8]}/{c[8:12]}-{c[12:]}" if len(c) == 14 else c


def nome_mes(m):
    y, mm = m.split('-')
    return f"{MESES[int(mm) - 1]}/{y}"


# ------------------------------------------------------------------ entrada
def preparar_entradas(entradas, tmp):
    """Extrai .zip/.rar em subpastas de tmp e devolve a lista de pastas/arquivos a ler."""
    pastas = []
    for i, e in enumerate(entradas):
        low = e.lower()
        if os.path.isdir(e):
            pastas.append(e)
        elif low.endswith(('.zip', '.rar', '.7z')):
            dst = os.path.join(tmp, f'entrada_{i}')
            os.makedirs(dst, exist_ok=True)
            if shutil.which('bsdtar'):
                subprocess.run(['bsdtar', '-xf', e, '-C', dst], check=True)
            elif low.endswith('.zip'):
                with zipfile.ZipFile(e) as z:
                    for nome in z.namelist():
                        alvo = os.path.realpath(os.path.join(dst, nome))
                        if alvo.startswith(os.path.realpath(dst) + os.sep):
                            z.extract(nome, dst)
            else:
                sys.exit(f'Para abrir {e} instale o bsdtar (apt-get install -y libarchive-tools).')
            # zips dentro do arquivo
            for inner in glob.glob(dst + '/**/*.zip', recursive=True):
                sub = inner[:-4] + '_zip'
                os.makedirs(sub, exist_ok=True)
                with zipfile.ZipFile(inner) as z:
                    for nome in z.namelist():
                        alvo = os.path.realpath(os.path.join(sub, nome))
                        if alvo.startswith(os.path.realpath(sub) + os.sep):
                            z.extract(nome, sub)
            pastas.append(dst)
        elif low.endswith('.xml'):
            pastas.append(e)
        else:
            print(f'Ignorado (formato não suportado): {e}')
    return pastas


def ler_rel_nfce(pastas):
    """Lê rel_nfce.pdf (relatório de NFC-e do sistema): pedido -> caixa, e totais."""
    caixa, totais = {}, []
    for p in pastas:
        arqs = [p] if p.endswith('.pdf') else glob.glob(os.path.join(p, '**', '*.pdf'), recursive=True)
        for f in arqs:
            if 'rel_nfce' not in os.path.basename(f).lower():
                continue
            txt = subprocess.run(['pdftotext', '-layout', f, '-'], capture_output=True, text=True).stdout
            for ln in txt.splitlines():
                m = re.match(r'^(\d{2}/\d{2}/\d{4})\s+(\d+)\s+(\d+)\s+(.*?)\s+([\d.]+,\d{2})\s*$', ln)
                if m:
                    resto = re.sub(r'^[\d.\-/]{11,18}\s*', '', m.group(4).strip())
                    caixa[m.group(3)] = resto.strip() or '(sem caixa)'
            m = re.search(r'Qtde NFCe\s*:\s*(\d+).*?Total Geral\s*-*>\s*([\d.]+,\d{2})', txt, re.S)
            if m:
                totais.append((int(m.group(1)), float(m.group(2).replace('.', '').replace(',', '.'))))
    return caixa, totais


def ler_xmls(pastas):
    arquivos = []
    for p in pastas:
        arquivos += [p] if p.endswith('.xml') else glob.glob(os.path.join(p, '**', '*.xml'), recursive=True)
    notas, cancel, ignorados = {}, set(), 0
    for f in sorted(set(arquivos)):
        try:
            r = ET.parse(f).getroot()
        except ET.ParseError:
            ignorados += 1
            continue
        # eventos de cancelamento
        for ev in r.iter('{%s}infEvento' % NS['n']):
            if g(ev, 'tpEvento') in ('110111', '110112'):
                ret = r.find('.//n:retEvento/n:infEvento', NS)
                if ret is None or g(ret, 'cStat') in ('135', '136', '155'):
                    cancel.add(g(ev, 'chNFe'))
        inf = r.find('.//n:infNFe', NS)
        if inf is None:
            continue
        chave = inf.get('Id', '')[3:]
        prot = r.find('.//n:protNFe/n:infProt', NS)
        cstat = g(prot, 'cStat')
        ide, emit = inf.find('n:ide', NS), inf.find('n:emit', NS)
        t = inf.find('n:total/n:ICMSTot', NS)
        dest = inf.find('n:dest', NS)
        ped = ''
        for oc in inf.findall('n:infAdic/n:obsCont', NS):
            if oc.get('xCampo', '').lower() == 'pedido':
                ped = g(oc, 'xTexto')
        ender = emit.find('n:enderEmit', NS)
        nota = dict(chave=chave, cstat=cstat, mod=g(ide, 'mod'), serie=g(ide, 'serie'), nNF=int(g(ide, 'nNF')),
                    dia=(g(ide, 'dhEmi') or g(ide, 'dEmi'))[:10], tpNF=g(ide, 'tpNF'), fin=g(ide, 'finNFe'),
                    nat=g(ide, 'natOp'), cnpj=g(emit, 'CNPJ') or g(emit, 'CPF'), emit=g(emit, 'xNome'),
                    mun=g(ender, 'xMun'), uf=g(ender, 'UF'), crt=g(emit, 'CRT'), pedido=ped,
                    dest=g(dest, 'xNome'), dest_doc=g(dest, 'CPF') or g(dest, 'CNPJ'),
                    v=float(g(t, 'vNF') or 0), vdesc=float(g(t, 'vDesc') or 0), itens=[])
        for det in inf.findall('n:det', NS):
            p, im = det.find('n:prod', NS), det.find('n:imposto', NS)
            icms = im.find('n:ICMS', NS)
            icms = icms[0] if icms is not None and len(icms) else None
            pis = im.find('n:PIS', NS)
            pis = pis[0] if pis is not None and len(pis) else None
            nm = lambda k: float(g(p, k) or 0)
            nota['itens'].append(dict(
                x=' '.join(g(p, 'xProd').split()), un='KG' if g(p, 'uCom').upper().strip() == 'KG' else 'UN',
                q=nm('qCom'), cfop=g(p, 'CFOP'), ncm=g(p, 'NCM'), csosn=g(icms, 'CSOSN'), cst=g(icms, 'CST'),
                pis=g(pis, 'CST'),
                v=round(nm('vProd') - nm('vDesc') + nm('vOutro') + nm('vFrete') + nm('vSeg'), 2)))
        notas[chave] = nota
    validas, descartadas = [], collections.Counter()
    for n in notas.values():
        if n['chave'] in cancel:
            descartadas['cancelada'] += 1
        elif n['cstat'] not in ('100', '150'):
            descartadas[f"não autorizada (cStat {n['cstat'] or 'sem protocolo'})"] += 1
        else:
            validas.append(n)
    return validas, descartadas, ignorados


# ------------------------------------------------------------------ classificação fiscal
def classifica_item(it, nota):
    c3 = it['cfop'][1:]
    atividade = 'Industrialização' if c3 in CFOP_IND else 'Revenda'
    st = c3 in CFOP_ST or it['csosn'] in CSOSN_ST or (nota['crt'] == '3' and it['cst'] in CST_ST)
    if it['ncm'].startswith(CIGARRO):
        pc = 'st'
    elif it['pis'] in ('04', '05') or it['ncm'].startswith(MONO):
        pc = 'mono'
    else:
        pc = 'normal'
    return atividade, st, pc


def eh_venda(n):
    return n['tpNF'] == '1' and n['fin'] in ('1', '2', '3')


def eh_devolucao(n):
    return n['fin'] == '4' and n['tpNF'] == '0'


# ------------------------------------------------------------------ prazo do DAS
def pascoa(y):
    a, b, c = y % 19, y // 100, y % 100
    d, e = b // 4, b % 4
    f = (b + 8) // 25
    g_ = (b - f + 1) // 3
    h = (19 * a + b - d - g_ + 15) % 30
    i, k = c // 4, c % 4
    l_ = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l_) // 451
    mes = (h + l_ - 7 * m + 114) // 31
    dia = (h + l_ - 7 * m + 114) % 31 + 1
    return dt.date(y, mes, dia)


def vencimento_das(m):
    y, mm = map(int, m.split('-'))
    y, mm = (y + 1, 1) if mm == 12 else (y, mm + 1)
    d = dt.date(y, mm, 20)
    feriados = {dt.date(y, a, b) for a, b in [(1, 1), (4, 21), (5, 1), (9, 7), (10, 12), (11, 2), (11, 15),
                                              (11, 20), (12, 25)]}
    feriados.add(pascoa(y) - dt.timedelta(days=2))
    while d.weekday() >= 5 or d in feriados:
        d += dt.timedelta(days=1)
    return d


# ------------------------------------------------------------------ PDF helpers
def estilos():
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
    from reportlab.lib import colors
    st = getSampleStyleSheet()
    azul = colors.HexColor('#1f3a5f')
    return dict(
        h1=ParagraphStyle('h1', parent=st['Title'], textColor=azul, fontSize=19, spaceAfter=6),
        h2=ParagraphStyle('h2', parent=st['Heading2'], textColor=azul, spaceBefore=8),
        h3=ParagraphStyle('h3', parent=st['Heading3'], textColor=azul),
        body=ParagraphStyle('b', parent=st['Normal'], fontSize=9.5, leading=13.5),
        nota=ParagraphStyle('n', parent=st['Normal'], fontSize=8, leading=10.5,
                            textColor=colors.HexColor('#555555')),
        cel=ParagraphStyle('c', parent=st['Normal'], fontSize=8.5, leading=10.5))


def tabela(data, widths, left_cols=1, total=False, font=8.5, pad=3):
    from reportlab.platypus import Table, TableStyle
    from reportlab.lib import colors
    t = Table(data, colWidths=widths, hAlign='LEFT', repeatRows=1)
    s = [('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#1f3a5f')), ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
         ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'), ('FONTSIZE', (0, 0), (-1, -1), font),
         ('ALIGN', (left_cols, 0), (-1, -1), 'RIGHT'),
         ('GRID', (0, 0), (-1, -1), 0.4, colors.HexColor('#c8d0da')),
         ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'), ('TOPPADDING', (0, 0), (-1, -1), pad),
         ('BOTTOMPADDING', (0, 0), (-1, -1), pad)]
    for r in range(2, len(data), 2):
        s.append(('BACKGROUND', (0, r), (-1, r), colors.HexColor('#eef2f7')))
    if total:
        s += [('BACKGROUND', (0, -1), (-1, -1), colors.HexColor('#dde4ee')),
              ('FONTNAME', (0, -1), (-1, -1), 'Helvetica-Bold')]
    t.setStyle(TableStyle(s))
    return t


def cards(pares, S, ncol=4):
    from reportlab.platypus import Table, TableStyle, Paragraph
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib import colors
    from reportlab.lib.units import cm
    lab = ParagraphStyle('l', parent=S['body'], fontSize=7.5, textColor=colors.HexColor('#555555'), leading=9)
    val = ParagraphStyle('v', parent=S['body'], fontSize=13.5, fontName='Helvetica-Bold', leading=16)
    cel = [[Paragraph(a.upper(), lab), Paragraph(b, val)] for a, b in pares]
    t = Table([cel], colWidths=[17 * cm / ncol] * ncol)
    t.setStyle(TableStyle([('BOX', (0, 0), (-1, -1), 0.8, colors.HexColor('#1f3a5f')),
                           ('LINEAFTER', (0, 0), (-2, -1), 0.4, colors.HexColor('#c8d0da')),
                           ('BACKGROUND', (0, 0), (-1, -1), colors.HexColor('#eef2f7')),
                           ('VALIGN', (0, 0), (-1, -1), 'TOP'), ('TOPPADDING', (0, 0), (-1, -1), 6),
                           ('BOTTOMPADDING', (0, 0), (-1, -1), 6)]))
    return t


def montar_pdf(saida, story, rodape_txt, titulo):
    from reportlab.platypus import SimpleDocTemplate
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.units import cm
    from reportlab.lib import colors

    def rodape(c, doc):
        c.setFont('Helvetica', 7.5)
        c.setFillColor(colors.grey)
        c.drawString(2 * cm, 1.2 * cm, rodape_txt)
        c.drawRightString(A4[0] - 2 * cm, 1.2 * cm, f"Página {doc.page}")

    doc = SimpleDocTemplate(saida, pagesize=A4, leftMargin=2 * cm, rightMargin=2 * cm, topMargin=1.6 * cm,
                            bottomMargin=2 * cm, title=titulo)
    doc.build(story, onFirstPage=rodape, onLaterPages=rodape)


# ------------------------------------------------------------------ relatório do DAS
def relatorio_das(emp, notas, totais_rel, saida, hoje):
    from reportlab.platypus import Paragraph, Spacer, PageBreak
    from reportlab.lib.units import cm
    S = estilos()
    P = lambda s: Paragraph(s, S['cel'])
    meses = sorted({n['dia'][:7] for n in notas})
    story, resumo = [], {}
    for idx, m in enumerate(meses):
        ns = [n for n in notas if n['dia'].startswith(m)]
        vendas = [n for n in ns if eh_venda(n)]
        devol = [n for n in ns if eh_devolucao(n)]
        outras = [n for n in ns if not eh_venda(n) and not eh_devolucao(n)]
        seg = collections.defaultdict(float)
        por_cfop = collections.defaultdict(float)
        ncm_cfop = collections.defaultdict(lambda: collections.defaultdict(float))
        cig = div = 0.0
        for n, sinal in [(x, 1) for x in vendas] + [(x, -1) for x in devol]:
            for it in n['itens']:
                a, st_, pc = classifica_item(it, n)
                seg[(a, st_, pc)] += sinal * it['v']
                if sinal > 0:
                    por_cfop[it['cfop']] += it['v']
                    ncm_cfop[it['ncm'][:4]][st_] += it['v']
                    cig += it['v'] if it['ncm'].startswith(CIGARRO) else 0
                    div += it['v'] if it['ncm'] in ('00000000', '') else 0
        v_vendas = sum(n['v'] for n in vendas)
        v_dev = sum(n['v'] for n in devol)
        receita = sum(seg.values())
        resumo[m] = dict(receita=receita, seg=dict(seg))
        series = collections.Counter(n['serie'] for n in vendas)
        modelos = {'65': 'NFC-e', '55': 'NF-e'}
        tipos = ' e '.join(sorted({modelos.get(n['mod'], n['mod']) for n in vendas})) or 'notas'
        venc = vencimento_das(m)

        if idx:
            story.append(PageBreak())
        story += [Paragraph(f"Resumo para o DAS — {nome_mes(m)}", S['h1']),
                  Paragraph(f"<b>{emp['emit']}</b> · CNPJ {fmt_cnpj(emp['cnpj'])} · {emp['mun']}/{emp['uf']} · "
                            f"{'Simples Nacional' if emp['crt'] in ('1', '2', '4') else 'Regime normal (CRT ' + emp['crt'] + ')'}",
                            S['body']),
                  Spacer(1, 6),
                  cards([("Receita bruta do mês", brl(receita)), (f"{tipos} de venda", num(len(vendas))),
                         ("Devoluções", brl(v_dev)), ("Vencimento do DAS", f"{venc:%d/%m/%Y}")], S),
                  Spacer(1, 6)]
        txt = (f"{len(vendas)} {tipos} de venda autorizadas, de {min(n['dia'] for n in vendas)[8:]}/{m[5:]} a "
               f"{max(n['dia'] for n in vendas)[8:]}/{m[5:]}, séries {', '.join(sorted(series))}. ") if vendas else ''
        if devol:
            txt += f"{len(devol)} nota(s) de devolução de venda ({brl(v_dev)}) descontadas da receita. "
        if outras:
            txt += f"{len(outras)} nota(s) de outros tipos (entradas, remessas etc.) não entram na receita. "
        tot_rel = [t for t in totais_rel if abs(t[1] - v_vendas) < 0.02]
        if tot_rel:
            txt += "O total confere com o relatório de NFC-e do sistema (rel_nfce.pdf)."
        story.append(Paragraph(txt, S['body']))

        # PGDAS-D
        story += [Paragraph("Como preencher o PGDAS-D", S['h2']),
                  Paragraph(f"<b>Período de apuração:</b> {m[5:]}/{m[:4]} · <b>Receitas no mercado interno:</b> "
                            f"{brl(receita)} · <b>Mercado externo:</b> 0,00", S['body']), Spacer(1, 4)]
        for a in ('Revenda', 'Industrialização'):
            linhas = {k: v for k, v in seg.items() if k[0] == a and abs(v) >= 0.005}
            if not linhas:
                continue
            nome_at = ("Revenda de mercadorias, exceto para o exterior" if a == 'Revenda' else
                       "Venda de mercadorias industrializadas pelo contribuinte, exceto para o exterior")
            story.append(Paragraph(f"<b>Atividade: {nome_at}</b>", S['body']))
            sem = linhas.get((a, False, 'normal'), 0.0)
            com = {k: v for k, v in linhas.items() if k != (a, False, 'normal')}
            rows = [["Opção", "Receita (R$)", "COFINS", "ICMS", "PIS"]]
            if sem:
                rows.append([P("Sem substituição tributária/tributação monofásica…"), brl(sem), "—", "—", "—"])
            rotulo = {'mono': 'Tributação Monofásica', 'st': 'Substituição Tributária', 'normal': '(em branco)'}
            ordem = [(False, 'mono'), (True, 'normal'), (True, 'mono'), (False, 'st'), (True, 'st')]
            for st_, pc in ordem:
                v = com.get((a, st_, pc))
                if v:
                    rows.append([P("Com substituição tributária/tributação monofásica…"), brl(v), P(rotulo[pc]),
                                 P('Substituição Tributária' if st_ else '(em branco)'), P(rotulo[pc])])
            rows.append(["Total da atividade", brl(sum(linhas.values())), "", "", ""])
            story += [tabela(rows, [5.2 * cm, 2.8 * cm, 3 * cm, 3 * cm, 3 * cm], left_cols=1, total=True),
                      Spacer(1, 6)]
        story.append(Paragraph(
            "Marque as duas opções quando houver valor nas duas. Na opção “com substituição”, cada linha da "
            "tabela é uma linha no PGDAS-D (botão “+”); CSLL, INSS/CPP e IRPJ ficam em branco. "
            f"Vencimento: dia 20 do mês seguinte, passado para o próximo dia útil quando cai em fim de semana "
            f"ou feriado nacional ({venc:%d/%m/%Y}). Confira a data impressa no DAS.", S['nota']))

        # por CFOP
        story += [Paragraph("Vendas por CFOP", S['h2'])]
        rows = [["CFOP", "Valor"]] + [[c, brl(v)] for c, v in sorted(por_cfop.items())]
        rows.append(["Total", brl(sum(por_cfop.values()))])
        story.append(tabela(rows, [4 * cm, 4 * cm], total=True))

        # atenção
        story += [Paragraph("Pontos de atenção", S['h2'])]
        obs = []
        mono_v = sum(v for k, v in seg.items() if k[2] in ('mono', 'st'))
        if mono_v:
            obs.append(f"<b>PIS/COFINS monofásico ({brl(mono_v)}):</b> estimado pelo NCM dos produtos (bebidas frias, "
                       "higiene pessoal, lubrificantes etc.)" + (f"; inclui {brl(cig)} de cigarros, com PIS/COFINS "
                       "por substituição tributária" if cig else '') + ". Vale o contador confirmar.")
        dupl = sorted(((k, v) for k, v in ncm_cfop.items() if len(v) == 2), key=lambda kv: -min(kv[1].values()))
        if dupl:
            ex = ', '.join(f"NCM {k}…" for k, _ in dupl[:5])
            obs.append("<b>ICMS-ST inconsistente:</b> produtos do mesmo grupo de NCM saíram às vezes com ST e às vezes "
                       f"sem ({ex}). A separação segue o que foi emitido em cada nota; vale revisar o cadastro.")
        if div:
            obs.append(f"<b>Itens sem NCM:</b> {brl(div)} saíram com NCM 00000000 (ex.: “DIVERSOS”).")
        if devol:
            obs.append("<b>Devoluções:</b> foram descontadas da receita na mesma atividade e tributação da venda "
                       "original (pelo CFOP da devolução).")
        if not obs:
            obs.append("Nada fora do normal encontrado nas notas.")
        for o in obs:
            story += [Paragraph("• " + o, S['body']), Spacer(1, 3)]

    periodo = ' a '.join(sorted({nome_mes(m) for m in meses}, key=lambda s: s[-4:] + str(MESES.index(s[:-5]))))
    montar_pdf(saida, story, f"Resumo para o DAS – {emp['emit'][:40]} · gerado em {hoje:%d/%m/%Y}",
               f"Resumo DAS {periodo}")
    return resumo


# ------------------------------------------------------------------ relatório de vendas
def relatorio_vendas(emp, notas, caixa_ped, saida, gdir, hoje):
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    from reportlab.platypus import Paragraph, Spacer, PageBreak, Image, TableStyle
    from reportlab.lib.units import cm
    S = estilos()
    vendas = [n for n in notas if eh_venda(n)]
    if not vendas:
        return
    meses = sorted({n['dia'][:7] for n in vendas})
    d0 = dt.date.fromisoformat(meses[0] + '-01')
    y, mm = map(int, meses[-1].split('-'))
    d1 = (dt.date(y + (mm == 12), mm % 12 + 1, 1) - dt.timedelta(days=1))
    dias = [(d0 + dt.timedelta(days=i)).isoformat() for i in range((d1 - d0).days + 1)]
    v_dia, n_dia = collections.defaultdict(float), collections.Counter()
    for n in vendas:
        v_dia[n['dia']] += n['v']
        n_dia[n['dia']] += 1
    serie = [v_dia[x] for x in dias]
    mm7 = [None if i < 6 else sum(serie[i - 6:i + 1]) / 7 for i in range(len(dias))]
    mm7_de = dict(zip(dias, mm7))

    prod, p_dia = {}, collections.defaultdict(lambda: collections.defaultdict(float))
    for n in vendas:
        for i in n['itens']:
            k = (i['x'].title(), i['un'])
            p = prod.setdefault(k, dict(q=0.0, v=0.0, vm=collections.defaultdict(float), notas=set(), dias=set()))
            p['q'] += i['q']
            p['v'] += i['v']
            p['vm'][n['dia'][:7]] += i['v']
            p['notas'].add(n['chave'])
            p['dias'].add(n['dia'])
            p_dia[k][n['dia']] += i['v']
    tot_itens = sum(p['v'] for p in prod.values())
    ranking = sorted(prod.items(), key=lambda kv: -kv[1]['v'])

    def mm7_prod(k):
        s = [p_dia[k].get(x, 0.0) for x in dias]
        return [None if i < 6 else sum(s[i - 6:i + 1]) / 7 for i in range(len(dias))]

    # gráficos
    plt.rcParams.update({'font.family': 'DejaVu Sans', 'font.size': 8.5, 'axes.spines.top': False,
                         'axes.spines.right': False, 'axes.edgecolor': '#555555'})
    fmt = matplotlib.ticker.FuncFormatter(lambda x, _: brl(x).replace(',00', ''))
    abrev = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
    xlab = [x[8:10] + (f"\n{abrev[int(x[5:7]) - 1]}" if x[8:10] == '01' else '') for x in dias]
    passo = 1 if len(dias) <= 31 else 2 if len(dias) <= 62 else 7
    viradas = [i - 0.5 for i, x in enumerate(dias) if x[8:10] == '01' and i]

    def eixo(ax):
        for v in viradas:
            ax.axvline(v, color='#999999', lw=0.8, ls='--')
        ax.set_xticks(range(0, len(dias), passo))
        ax.set_xticklabels([xlab[i] for i in range(0, len(dias), passo)], fontsize=7)
        ax.yaxis.set_major_formatter(fmt)
        ax.grid(axis='y', color='#e5e5e5')
        ax.set_axisbelow(True)

    fig, ax = plt.subplots(figsize=(8.2, 3.3), dpi=200)
    ax.bar(range(len(dias)), serie, color='#9fb6d3', width=0.75, label='Vendas com nota no dia')
    ax.plot(range(len(dias)), [m if m is not None else float('nan') for m in mm7], color='#1f3a5f', lw=2,
            label='Média móvel 7 dias')
    eixo(ax)
    ax.legend(frameon=False, loc='upper left')
    fig.tight_layout()
    g1 = os.path.join(gdir, f"g_diario_{emp['cnpj']}.png")
    fig.savefig(g1)
    plt.close(fig)

    min_dias = max(5, round(len(dias) / 4))
    freq = [(k, p) for k, p in ranking if len(p['dias']) >= min_dias]
    g2 = None
    if freq:
        fig, ax = plt.subplots(figsize=(8.2, 3.6), dpi=200)
        pal = ['#1f3a5f', '#e07b2a', '#3a8d5c', '#b03a48', '#7a5aa6', '#2a9bb5', '#9a8a2a', '#808080']
        for (k, p), c in zip(freq[:8], pal):
            ax.plot(range(len(dias)), [m if m is not None else float('nan') for m in mm7_prod(k)], color=c, lw=1.6,
                    label=k[0][:30])
        eixo(ax)
        ax.set_ylabel('R$/dia (média 7 dias)')
        ax.legend(frameon=False, ncol=2, fontsize=7.5, loc='upper left')
        fig.tight_layout()
        g2 = os.path.join(gdir, f"g_produtos_{emp['cnpj']}.png")
        fig.savefig(g2)
        plt.close(fig)

    # números por mês
    M = {}
    for m in meses:
        ns = [n for n in vendas if n['dia'].startswith(m)]
        ds = [x for x in dias if x.startswith(m)]
        v = sum(n['v'] for n in ns)
        peds = sorted(int(n['pedido']) for n in ns if n['pedido'].isdigit())
        M[m] = dict(n=len(ns), v=v, tk=v / len(ns), md=v / len(ds), ds=ds, sem=[x for x in ds if not n_dia[x]],
                    peds=peds)
    titulo_per = nome_mes(meses[0]) if len(meses) == 1 else f"{nome_mes(meses[0])} a {nome_mes(meses[-1])}"
    tipos = ' e '.join(sorted({'NFC-e' if n['mod'] == '65' else 'NF-e' for n in vendas}))

    story = [Paragraph(f"Relatório de Vendas — {titulo_per}", S['h1']),
             Paragraph(f"<b>{emp['emit']}</b> · CNPJ {fmt_cnpj(emp['cnpj'])} · {emp['mun']}/{emp['uf']}", S['body']),
             Paragraph(f"Base: XMLs das {tipos} de venda emitidas ({', '.join(str(M[m]['n']) + ' em ' + nome_mes(m).split('/')[0].lower() for m in meses)})"
                       + (" e relatório de NFC-e do sistema (rel_nfce.pdf)" if caixa_ped else ''), S['body']),
             Spacer(1, 8)]
    for m in meses:
        x = M[m]
        story += [cards([(f"Vendas c/ nota — {nome_mes(m)[:3].lower()}", brl(x['v'])), ("Notas emitidas", num(x['n'])),
                         ("Ticket médio", brl(x['tk'])), ("Média por dia", brl(x['md']))], S), Spacer(1, 5)]

    obs = []
    for m in meses:
        p = M[m]['peds']
        if len(p) > 1:
            faixa = p[-1] - p[0] + 1
            obs.append(f"<b>Pedidos com nota em {nome_mes(m).split('/')[0].lower()}:</b> as notas vão do pedido "
                       f"{num(p[0])} ao {num(p[-1])} ({num(faixa)} números) e só {len(p)} têm nota "
                       f"(≈ {pct(len(p) / faixa)}). Se a numeração do sistema é sequencial, a maior parte das vendas "
                       "saiu sem nota. A receita do PGDAS-D deve incluir todas as vendas.")
    for a, b in zip(meses, meses[1:]):
        var = M[b]['v'] / M[a]['v'] - 1
        obs.append(f"<b>{nome_mes(b).split('/')[0]} × {nome_mes(a).split('/')[0].lower()}:</b> vendas com nota "
                   f"{'subiram' if var > 0 else 'caíram'} {pct(abs(var))} ({brl(M[a]['v'])} → {brl(M[b]['v'])}); "
                   f"notas emitidas: {M[a]['n']} → {M[b]['n']}.")
    sem = [x for m in meses for x in M[m]['sem']]
    if sem:
        obs.append(f"<b>Dias sem nota:</b> {', '.join(dt.date.fromisoformat(x).strftime('%d/%m') for x in sem)}.")
    obs.append("<b>Base dos números:</b> este relatório mostra só as vendas <b>com nota</b>. Com o relatório de "
               "vendas do sistema dá para comparar com o total vendido.")
    story.append(Paragraph("Pontos de atenção", S['h2']))
    for o in obs:
        story += [Paragraph("• " + o, S['body']), Spacer(1, 2)]

    vals = [m for m in mm7 if m is not None]
    melhor = max(dias, key=lambda x: v_dia[x])
    story += [Paragraph("Vendas diárias com nota e média móvel de 7 dias", S['h2']),
              Image(g1, width=17 * cm, height=17 * cm * 3.3 / 8.2),
              Paragraph(f"A média móvel de 7 dias suaviza o efeito dos fins de semana. Melhor dia: "
                        f"{dt.date.fromisoformat(melhor):%d/%m} ({brl(v_dia[melhor])})."
                        + (f" A média ficou entre {brl(min(vals))} e {brl(max(vals))} por dia." if vals else ''),
                        S['nota'])]

    for m in meses:
        x = M[m]
        rows = [["Data", "Dia", "Notas", "Vendas c/ nota", "Média móvel 7d", "Ticket médio"]]
        for dd in x['ds']:
            d_ = dt.date.fromisoformat(dd)
            rows.append([f"{d_:%d/%m}", DSEM[d_.weekday()], n_dia[dd] or '—', brl(v_dia[dd]) if n_dia[dd] else '—',
                         brl(mm7_de[dd]) if mm7_de[dd] is not None else '—',
                         brl(v_dia[dd] / n_dia[dd]) if n_dia[dd] else '—'])
        rows.append(["Total", "", x['n'], brl(x['v']), "", brl(x['tk'])])
        story += [PageBreak(), Paragraph(f"Vendas por dia — {nome_mes(m)}", S['h2']),
                  tabela(rows, [1.8 * cm, 1.4 * cm, 1.8 * cm, 4 * cm, 4 * cm, 4 * cm], left_cols=2, total=True)]

    # dia da semana
    story += [PageBreak(), Paragraph("Vendas por dia da semana", S['h2'])]
    cab = ["Dia", "Ocorr.", "Notas"] + [nome_mes(m).split('/')[0] for m in meses] + ["Média por dia", "Ticket médio"]
    rows = [cab]
    for w in range(7):
        ds = [x for x in dias if dt.date.fromisoformat(x).weekday() == w]
        vm = [sum(v_dia[x] for x in ds if x.startswith(m)) for m in meses]
        nn = sum(n_dia[x] for x in ds)
        rows.append([DSEM[w], len(ds), nn] + [brl(v) for v in vm] +
                    [brl(sum(vm) / len(ds)) if ds else '—', brl(sum(vm) / nn) if nn else '—'])
    larg_mes = min(3.1, 9.3 / len(meses))
    story.append(tabela(rows, [1.6 * cm, 1.5 * cm, 1.6 * cm] + [larg_mes * cm] * len(meses) + [3.1 * cm, 3 * cm],
                        font=8 if len(meses) <= 3 else 7))

    # caixa ou cliente
    tot = sum(M[m]['v'] for m in meses)
    com_doc = [n for n in vendas if n['dest_doc']]
    if caixa_ped or com_doc:
        if len(com_doc) >= len(vendas) / 2:
            titulo, chave_f = "Vendas por cliente", (lambda n: (n['dest'] or 'Consumidor').title())
        elif caixa_ped:
            titulo, chave_f = "Vendas com nota por caixa", (lambda n: caixa_ped.get(n['pedido'], '(não consta)').title())
        else:
            titulo, chave_f = "Vendas por cliente", (lambda n: (n['dest'] or 'Consumidor').title())
        agg = collections.defaultdict(lambda: [0, 0.0])
        for n in vendas:
            a = agg[chave_f(n)]
            a[0] += 1
            a[1] += n['v']
        rows = [["Nome", "Notas", "Valor", "%"]]
        for k, (c, v) in sorted(agg.items(), key=lambda kv: -kv[1][1])[:40]:
            rows.append([k[:45], c, brl(v), pct(v / tot)])
        story += [Paragraph(titulo, S['h2']), tabela(rows, [8 * cm, 2.5 * cm, 4 * cm, 2.5 * cm])]

    # produtos
    top10 = sum(p['v'] for _, p in ranking[:10]) / tot_itens if tot_itens else 0
    story += [PageBreak(), Paragraph("Resumo por produto", S['h2']),
              Paragraph(f"Os valores por produto vêm dos itens das notas ({len(vendas)} notas, {brl(tot_itens)}). "
                        "Mostram o mix e o comportamento dos produtos vendidos com nota.", S['body']), Spacer(1, 6),
              cards([("Produtos diferentes", num(len(prod))), ("Valor nos XMLs", brl(tot_itens)),
                     ("Top 10 = % do valor", pct(top10, 0))], S, ncol=3)]
    if g2:
        marcos = []
        for m in meses:
            ds = M[m]['ds']
            marcos += [x for x in (ds[14] if len(ds) > 14 else None, ds[-1]) if x and mm7_de.get(x) is not None]
        marcos = marcos[-4:]
        story += [Paragraph(f"Média móvel de 7 dias por item (produtos vendidos em {min_dias} dias ou mais)", S['h2']),
                  Image(g2, width=17 * cm, height=17 * cm * 3.6 / 8.2)]
        if marcos:
            rows = [["Produto", "Un", "Dias\nc/ venda", "Qtde\ntotal"] +
                    [f"MM7\n{dt.date.fromisoformat(x):%d/%m}" for x in marcos] + ["Tendên-\ncia"]]
            for k, p in freq[:20]:
                mmp = dict(zip(dias, mm7_prod(k)))
                a, b = mmp[marcos[0]] if len(marcos) > 1 else 0, mmp[marcos[-1]]
                tend = 'Alta' if b > a * 1.15 else 'Queda' if b < a * 0.85 else 'Estável'
                rows.append([k[0][:30], k[1], len(p['dias']), num(p['q'], 3 if k[1] == 'KG' else 0)] +
                            [brl(mmp[x]) for x in marcos] + [tend])
            wm = 7 / len(marcos)
            t = tabela(rows, [4.6 * cm, 0.9 * cm, 1.4 * cm, 1.6 * cm] + [wm * cm] * len(marcos) + [1.5 * cm],
                       left_cols=2, font=8)
            t.setStyle(TableStyle([('ALIGN', (-1, 0), (-1, -1), 'LEFT')]))
            story += [t, Paragraph(f"MM7 = média móvel de 7 dias em R$/dia, considerando zero nos dias sem venda. "
                                   f"Tendência compara {dt.date.fromisoformat(marcos[-1]):%d/%m} com "
                                   f"{dt.date.fromisoformat(marcos[0]):%d/%m} (variação acima de 15% = alta/queda).",
                                   S['nota'])]

    # top 40 e anexo
    col_m = [nome_mes(m).split('/')[0] for m in meses] if len(meses) <= 3 else []
    wm = (6 / len(col_m)) if col_m else 0
    rows = [["#", "Produto", "Un", "Qtde"] + col_m + ["Total", "Preço\nmédio", "%", "Notas"]]
    for i, (k, p) in enumerate(ranking[:40], 1):
        rows.append([i, k[0][:30], k[1], num(p['q'], 3 if k[1] == 'KG' else 0)] + [brl(p['vm'][m]) for m in meses if col_m]
                    + [brl(p['v']), brl(p['v'] / p['q']) if p['q'] else '—', pct(p['v'] / tot_itens), len(p['notas'])])
    t = tabela(rows, [0.8 * cm, 4.3 * cm if col_m else 6.3 * cm, 0.8 * cm, 1.5 * cm] + [wm * cm] * len(col_m) +
               [2 * cm, 1.6 * cm, 1.1 * cm, 1.1 * cm], font=7.8 if len(col_m) <= 2 else 7, pad=2)
    t.setStyle(TableStyle([('ALIGN', (0, 0), (0, -1), 'RIGHT'), ('ALIGN', (1, 0), (2, -1), 'LEFT')]))
    story += [PageBreak(), Paragraph("Top 40 produtos por valor", S['h2']), t]

    rows = [["#", "Produto", "Un", "Qtde"] + col_m + ["Total", "%"]]
    for i, (k, p) in enumerate(ranking, 1):
        rows.append([i, k[0][:40], k[1], num(p['q'], 3 if k[1] == 'KG' else 0)] +
                    [brl(p['vm'][m]) for m in meses if col_m] + [brl(p['v']), pct(p['v'] / tot_itens, 2)])
    rows.append(["", "Total", "", ""] + [brl(sum(p['vm'][m] for p in prod.values())) for m in meses if col_m] +
                [brl(tot_itens), "100%"])
    t = tabela(rows, [1 * cm, 5.6 * cm if col_m else 8.6 * cm, 0.8 * cm, 1.7 * cm] + [(6.3 / max(len(col_m), 1)) * cm] * len(col_m)
               + [2.2 * cm, 1.5 * cm], total=True, font=7.5 if len(col_m) <= 2 else 6.8, pad=2)
    t.setStyle(TableStyle([('ALIGN', (0, 0), (0, -1), 'RIGHT'), ('ALIGN', (1, 0), (2, -1), 'LEFT')]))
    story += [PageBreak(), Paragraph(f"Anexo — lista completa de produtos ({titulo_per})", S['h2']), t]

    montar_pdf(saida, story, f"Relatório de vendas – {titulo_per} · gerado em {hoje:%d/%m/%Y}",
               f"Relatório de Vendas por Produto - {titulo_per}")


# ------------------------------------------------------------------ main
def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    saida, entradas = sys.argv[1], sys.argv[2:]
    os.makedirs(saida, exist_ok=True)
    tmp = os.path.join(saida, '_extraido')
    gdir = os.path.join(saida, '_graficos')
    os.makedirs(tmp, exist_ok=True)
    os.makedirs(gdir, exist_ok=True)
    pastas = preparar_entradas(entradas, tmp)
    caixa_ped, totais_rel = ler_rel_nfce(pastas)
    notas, descartadas, ignorados = ler_xmls(pastas)
    if not notas:
        sys.exit('Nenhuma NF-e/NFC-e autorizada encontrada nos arquivos.')
    hoje = dt.date.today()
    por_emp = collections.defaultdict(list)
    for n in notas:
        por_emp[n['cnpj']].append(n)
    resumo = {}
    for cnpj, ns in por_emp.items():
        emp = dict(cnpj=cnpj, emit=ns[0]['emit'], mun=ns[0]['mun'], uf=ns[0]['uf'], crt=ns[0]['crt'])
        meses = sorted({n['dia'][:7] for n in ns})
        per = meses[0] if len(meses) == 1 else f"{meses[0]}_a_{meses[-1]}"
        f1 = os.path.join(saida, f"Resumo_DAS_{cnpj}_{per}.pdf")
        f2 = os.path.join(saida, f"Relatorio_Vendas_{cnpj}_{per}.pdf")
        r = relatorio_das(emp, ns, totais_rel, f1, hoje)
        relatorio_vendas(emp, ns, caixa_ped, f2, gdir, hoje)
        resumo[cnpj] = dict(empresa=emp['emit'], arquivos=[f1, f2] if os.path.exists(f2) else [f1],
                            meses={m: dict(receita=round(v['receita'], 2),
                                           separacao={f"{k[0]} | ICMS-ST {'sim' if k[1] else 'não'} | PIS/COFINS {k[2]}":
                                                      round(x, 2) for k, x in v['seg'].items() if abs(x) >= 0.005})
                                   for m, v in r.items()})
    resumo['_descartadas'] = dict(descartadas)
    resumo['_xml_ilegiveis'] = ignorados
    resumo['_rel_nfce'] = totais_rel
    json.dump(resumo, open(os.path.join(saida, 'resumo.json'), 'w'), ensure_ascii=False, indent=1)
    shutil.rmtree(tmp, ignore_errors=True)
    print(json.dumps(resumo, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()
