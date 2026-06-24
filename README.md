# AgroData Engine - Cevada ZARC

Projeto de mapa interativo para apoio a consulta de janelas ZARC da cevada cervejeira. A aplicacao combina frontend em HTML/CSS/JavaScript, workflows n8n e scripts ETL em Python para consultar dados carregados em PostgreSQL/PostGIS.

Este repositorio nao inclui credenciais, arquivos `.env`, acesso ao banco, dados brutos pesados ou documentos da pasta `docs`.

## Estrutura

```text
app/                 Frontend WebGIS
assets/images/       Imagens e identidade visual
scripts/             ETLs e importadores Python
workflows/n8n/       Workflows exportados do n8n, sem credenciais
.env.example         Exemplo de variaveis de ambiente
```

## Execucao

1. Configure as variaveis de ambiente:

```powershell
copy .env.example .env
```

2. Preencha o arquivo `.env` com as credenciais do seu banco PostgreSQL/PostGIS.

3. Abra o n8n e importe os workflows da pasta:

```text
workflows/n8n/
```

4. Configure uma credencial PostgreSQL nos nodes de banco do n8n.

5. Abra o mapa principal:

```text
app/mapa.html
```

## Scripts

Execute os scripts Python a partir da raiz do projeto:

```powershell
python scripts\etl_zarc_cevada.py
```

Os scripts carregam variaveis de ambiente de `.env`. Esse arquivo deve existir apenas no ambiente local.

## Workflows principais

- `agrodata_workflow.json`: consulta ZARC pontual por coordenada/cidade.
- `agrodata_janelas_workflow.json`: lista janelas ZARC para uma coordenada.
- `agrodata_municipios_workflow.json`: ranking regional de municipios por estado e combinacao tecnica.

## Aviso de seguranca

Nao suba arquivos `.env`, `credenciais.env`, dumps de banco, exports com senhas, dados privados ou credenciais do n8n. Os workflows deste repositorio devem ser importados e conectados a uma credencial local do usuario.
