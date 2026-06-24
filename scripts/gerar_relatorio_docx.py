import copy
import re
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET


W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
XML = "http://www.w3.org/XML/1998/namespace"

ET.register_namespace("w", W)
ET.register_namespace("r", R)


def qn(ns, tag):
    return f"{{{ns}}}{tag}"


def el(tag, attrs=None, text=None):
    node = ET.Element(qn(W, tag), attrs or {})
    if text is not None:
        node.text = text
    return node


def run(text, bold=False, size=24, font="Times New Roman", italic=False):
    r_el = el("r")
    rpr = el("rPr")
    fonts = el("rFonts", {
        qn(W, "ascii"): font,
        qn(W, "hAnsi"): font,
        qn(W, "cs"): font,
    })
    rpr.append(fonts)
    if bold:
        rpr.append(el("b"))
    if italic:
        rpr.append(el("i"))
    rpr.append(el("sz", {qn(W, "val"): str(size)}))
    rpr.append(el("szCs", {qn(W, "val"): str(size)}))
    r_el.append(rpr)
    t = el("t")
    if text.startswith(" ") or text.endswith(" "):
        t.set(qn(XML, "space"), "preserve")
    t.text = text
    r_el.append(t)
    return r_el


def paragraph(
    text="",
    bold=False,
    italic=False,
    size=24,
    align="both",
    before=0,
    after=160,
    line=360,
    first_line=708,
    keep_next=False,
    page_break_before=False,
):
    p = el("p")
    ppr = el("pPr")
    if page_break_before:
        ppr.append(el("pageBreakBefore"))
    ppr.append(el("jc", {qn(W, "val"): align}))
    ppr.append(el("spacing", {
        qn(W, "before"): str(before),
        qn(W, "after"): str(after),
        qn(W, "line"): str(line),
        qn(W, "lineRule"): "auto",
    }))
    if first_line:
        ppr.append(el("ind", {qn(W, "firstLine"): str(first_line)}))
    if keep_next:
        ppr.append(el("keepNext"))
    p.append(ppr)
    if text:
        p.append(run(text, bold=bold, italic=italic, size=size))
    return p


def heading(text, level=1, page_break_before=False):
    size = 28 if level == 1 else 24
    before = 260 if level == 1 else 180
    return paragraph(
        text,
        bold=True,
        size=size,
        align="left",
        before=before,
        after=120,
        line=300,
        first_line=0,
        keep_next=True,
        page_break_before=page_break_before,
    )


def centered(text="", bold=False, size=24, before=0, after=120, line=300):
    return paragraph(
        text,
        bold=bold,
        size=size,
        align="center",
        before=before,
        after=after,
        line=line,
        first_line=0,
    )


def page_break():
    p = el("p")
    r_el = el("r")
    r_el.append(el("br", {qn(W, "type"): "page"}))
    p.append(r_el)
    return p


def bullet(text):
    return paragraph(f"- {text}", size=24, align="both", before=0, after=80, line=300, first_line=0)


def split_sentences(text):
    text = re.sub(r"\s+", " ", text.strip())
    return text


def add_section(body, title, paragraphs):
    body.append(heading(title))
    for item in paragraphs:
        if isinstance(item, tuple) and item[0] == "h2":
            body.append(heading(item[1], level=2))
        elif isinstance(item, tuple) and item[0] == "bullet":
            body.append(bullet(item[1]))
        else:
            body.append(paragraph(split_sentences(item)))


def main():
    workspace = Path(__file__).resolve().parents[1]
    template = Path(r"C:\Users\guilh\Downloads\Modelo_Relatorio_Final.docx")
    output = workspace / "docs" / "Relatorio_Final_Mapa_Interativo_Cevada.docx"

    with zipfile.ZipFile(template, "r") as zin:
        document_xml = zin.read("word/document.xml")
        root = ET.fromstring(document_xml)
        body = root.find(qn(W, "body"))
        sect_pr = copy.deepcopy(body.find(qn(W, "sectPr")))

    new_body = el("body")

    # Capa baseada no modelo fornecido.
    new_body.append(centered("PROJETO INTEGRADOR DE PROGRAMACAO", bold=True, size=28, before=0, after=260))
    new_body.append(centered("Relatorio de Atividades Desenvolvidas", bold=True, size=26, after=900))
    new_body.append(centered("MAPA INTERATIVO AGRARIA PARA AVALIACAO DA CEVADA", bold=True, size=28, after=900))
    new_body.append(centered("Equipe do Projeto", size=24, after=80))
    new_body.append(centered("Curso de Tecnologia em Big Data no Agronegocio", size=24, after=1500))
    new_body.append(centered("Guarapuava", size=24, after=80))
    new_body.append(centered("2026", size=24, after=0))
    new_body.append(page_break())

    new_body.append(paragraph(
        "Relatorio de Projeto apresentado a Universidade Estadual do Centro-Oeste - Unicentro/Cedeteg, como requisito para conclusao do 1o semestre do Curso de Tecnologia em Big Data no Agronegocio.",
        align="both",
        first_line=0,
        before=2400,
        after=500,
    ))
    new_body.append(paragraph(
        "O trabalho descreve o desenvolvimento de uma solucao web para avaliacao territorial da aptidao da cevada, integrando mapa interativo, banco geoespacial, dados climaticos historicos, automacao com n8n e apoio de inteligencia artificial para geracao de laudos tecnicos.",
        align="both",
        first_line=0,
        after=900,
    ))
    new_body.append(centered("Guarapuava", size=24, after=80))
    new_body.append(centered("2026", size=24, after=0))
    new_body.append(page_break())

    add_section(new_body, "Introducao", [
        "O projeto Mapa Interativo Agraria para Avaliacao da Cevada foi desenvolvido para apoiar a analise territorial de aptidao agricola a partir de dados climaticos historicos e informacoes geograficas dos municipios brasileiros.",
        "A solucao se destina a usuarios que precisam consultar rapidamente o potencial de uma regiao para o cultivo de cevada. O problema central resolvido e a dificuldade de integrar, em uma unica interface, dados de localizacao, altitude, temperatura, chuva mensal e interpretacao tecnica agronomica.",
        "A importancia do projeto esta em transformar dados dispersos em uma experiencia visual e consultiva. O usuario seleciona um ponto no mapa ou busca uma cidade, e o sistema retorna indicadores climaticos, grafico mensal, classe de aptidao e um laudo tecnico resumido.",
    ])

    add_section(new_body, "Objetivos", [
        ("h2", "Objetivo Geral"),
        "Desenvolver uma aplicacao web interativa capaz de consultar dados climaticos e geograficos por municipio e calcular a aptidao mensal para o cultivo da cevada.",
        ("h2", "1.2 Objetivos Especificos"),
        ("bullet", "Integrar mapa interativo com consulta por clique e busca de cidades."),
        ("bullet", "Consultar dados municipais em banco PostgreSQL com extensao PostGIS."),
        ("bullet", "Coletar medias mensais de temperatura e chuva a partir da NASA POWER API."),
        ("bullet", "Calcular score mensal de aptidao considerando temperatura, chuva e altitude."),
        ("bullet", "Automatizar o fluxo de consulta e resposta usando n8n."),
        ("bullet", "Gerar laudo tecnico com apoio de modelo de inteligencia artificial."),
    ])

    add_section(new_body, "Metodologia", [
        "O desenvolvimento foi organizado em camadas. No front-end, foi criado um arquivo HTML com JavaScript puro, Leaflet.js para renderizacao do mapa e Chart.js para graficos mensais de chuva e temperatura.",
        "No backend operacional, foi utilizado o n8n como orquestrador. O mapa envia uma requisicao POST para um Webhook contendo latitude, longitude, mes selecionado e cultura. O n8n consulta o banco, calcula indicadores e devolve um JSON ao front-end.",
        "O banco de dados utilizado foi Supabase com PostgreSQL e PostGIS. A tabela br_municipios armazena as geometrias municipais e a tabela br_clima_historico armazena altitude e medias climaticas historicas.",
        "Os dados climaticos foram obtidos pela NASA POWER API. O parametro T2M representa temperatura media e o parametro PRECTOTCORR representa precipitacao corrigida. O script extrator_nasa.py preenche as colunas mensais de temperatura e chuva para os municipios pendentes.",
    ])

    add_section(new_body, "Desenvolvimento", [
        "A aplicacao foi estruturada para que o usuario interaja diretamente com o mapa. Ao clicar em uma area, o front-end envia as coordenadas ao n8n. A consulta espacial usa ST_Intersects e ST_SetSRID(ST_MakePoint(longitude, latitude), 4326) para identificar o municipio correspondente.",
        "A query retorna nome do municipio, codigo IBGE, altitude e as colunas temp_jan a temp_dez e chuva_jan a chuva_dez. O no Code em JavaScript do n8n identifica o mes selecionado e calcula temperatura mensal, chuva mensal, score mensal, classe mensal, chuva acumulada do ciclo e temperatura media do ciclo.",
        "A avaliacao da cevada considera tres fatores principais: temperatura mensal, chuva mensal e altitude. A faixa termica adotada como ideal e de 10 C a 22 C. A faixa de chuva mensal ideal e de 45 mm a 150 mm. A altitude minima recomendada e de 600 m.",
        "O score mensal e calculado em escala de 0 a 100, com peso de 58% para temperatura e 42% para chuva. As classes exibidas sao Propicia, Favoravel, Moderada e Restrita. O status APTA e atribuido quando o score mensal e maior ou igual a 62; abaixo disso, o status e NAO APTA.",
        "Como referencia complementar, o sistema calcula o ciclo tradicional da cevada entre junho e outubro. Para esse periodo, sao calculadas a chuva acumulada e a temperatura media, usadas no popup e no laudo gerado pela inteligencia artificial.",
        "O front-end foi ajustado para interpretar corretamente dados mensais e para nao converter valores nulos em zero. Esse cuidado evita apresentar 0 C ou 0 mm quando o municipio ainda nao possui dados climaticos preenchidos.",
    ])

    add_section(new_body, "Resultados e discussao", [
        "O sistema passou a realizar consultas espaciais com sucesso e a retornar o municipio correspondente ao ponto selecionado no mapa. Tambem passou a considerar o mes selecionado pelo usuario para avaliar a aptidao da cevada.",
        "A interface apresenta altitude, temperatura mensal, chuva mensal, temperatura media do ciclo, chuva acumulada do ciclo, classe de aptidao, score mensal, grafico climatico e laudo tecnico.",
        "Na verificacao dos dados, a tabela br_clima_historico apresentou 5573 linhas, com 3589 municipios contendo dados mensais preenchidos para temperatura e chuva. Isso indica que aproximadamente 1984 municipios ainda estavam pendentes de preenchimento no momento da analise.",
        "O principal ponto forte da solucao e a integracao entre visualizacao geografica, dados climaticos e interpretacao automatizada. O principal ponto de atencao e a necessidade de concluir o preenchimento dos dados mensais restantes para garantir cobertura completa.",
        "Como melhoria futura, recomenda-se adicionar filtros por cultura, parametrizar os criterios agronomicos em tabela propria, registrar historico de consultas e incluir validacoes de qualidade dos dados climaticos antes da exibicao ao usuario.",
    ])

    add_section(new_body, "Referencias Bibliograficas", [
        "NASA POWER. Prediction Of Worldwide Energy Resources. Dados climaticos de temperatura media e precipitacao corrigida. Disponivel em: https://power.larc.nasa.gov/.",
        "POSTGRESQL GLOBAL DEVELOPMENT GROUP. PostgreSQL Documentation. Disponivel em: https://www.postgresql.org/docs/.",
        "POSTGIS PROJECT. PostGIS Documentation. Disponivel em: https://postgis.net/documentation/.",
        "LEAFLET. Leaflet Documentation. Disponivel em: https://leafletjs.com/.",
        "CHART.JS. Chart.js Documentation. Disponivel em: https://www.chartjs.org/docs/.",
        "N8N. n8n Documentation. Disponivel em: https://docs.n8n.io/.",
        "SUPABASE. Supabase Documentation. Disponivel em: https://supabase.com/docs/.",
    ])

    add_section(new_body, "APENDICES", [
        ("h2", "A.1. Arquivos principais do projeto"),
        ("bullet", "app/mapa.html: interface principal do mapa, popup, graficos e calculo visual de score."),
        ("bullet", "workflows/n8n/agrodata_workflow.json: workflow do n8n responsavel por webhook, consulta SQL, calculo e resposta."),
        ("bullet", "scripts/extrator_nasa.py: script de preenchimento das medias mensais de temperatura e chuva."),
        ("bullet", "scripts/atualizar_clima_brasil.py: script de coleta de dados anuais e altitude."),
        ("h2", "A.2. Situacao dos dados"),
        "No momento da elaboracao do relatorio, parte dos municipios ainda estava com colunas mensais nulas. O script extrator_nasa.py estava em execucao para completar o preenchimento dos dados restantes.",
    ])

    if sect_pr is not None:
        new_body.append(sect_pr)
    root.remove(body)
    root.append(new_body)

    with zipfile.ZipFile(template, "r") as zin, zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            if item.filename == "word/document.xml":
                zout.writestr(item, ET.tostring(root, encoding="utf-8", xml_declaration=True))
            else:
                zout.writestr(item, zin.read(item.filename))

    print(output)


if __name__ == "__main__":
    main()
