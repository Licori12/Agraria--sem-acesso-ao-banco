import os
import re
import io
import unicodedata
from pathlib import Path
from datetime import datetime

import requests
import pandas as pd
import psycopg2
from psycopg2.extras import execute_values
from dotenv import load_dotenv


# ============================================================
# CARREGAMENTO DO .ENV
# ============================================================

BASE_DIR = Path(__file__).resolve().parent
ENV_PATH = BASE_DIR / ".env"

load_dotenv(dotenv_path=ENV_PATH)

print(f"[INFO] Procurando .env em: {ENV_PATH}")


# ============================================================
# CONFIGURAÇÕES DO ETL
# ============================================================

SAFRA_INI = 2025
SAFRA_FIN = 2026
SAFRA_LABEL = f"{SAFRA_INI}/{SAFRA_FIN}"

CULTURA_ALVO = "cevada"

# None = importa todos os estados disponíveis no CSV oficial.
# Exemplo para filtrar: {"PR", "SC", "RS"}
UFS_ALVO = None

# 1 = Sequeiro
# 2 = Irrigado
# 3 = Irrigado com controle de geada
#
# Recomendação para agora:
# mantenha 1 para não misturar sistemas.
#
# Se quiser importar todos os manejos no futuro:
# COD_MANEJO_ALVO = None
COD_MANEJO_ALVO = 1

CKAN_PACKAGE_ID = "tabua-de-risco-zoneamento-agricola-de-risco-climatico"

FALLBACK_CSV_2025_2026 = (
    "https://dados.agricultura.gov.br/dataset/"
    "6d3d141c-885e-41a4-ab7f-dc8ff323b96f/resource/"
    "f9d597f9-0fee-47eb-9344-8642274ca9da/download/"
    "dados-abertos-tabua-de-risco-safra-2025-2026.csv"
)


# ============================================================
# FUNÇÕES AUXILIARES
# ============================================================

def normalizar_texto(valor: str) -> str:
    if valor is None:
        return ""

    valor = str(valor).strip().lower()
    valor = unicodedata.normalize("NFKD", valor)
    valor = "".join(c for c in valor if not unicodedata.combining(c))
    return valor


def required_env(name: str) -> str:
    value = os.getenv(name)

    if not value:
        raise RuntimeError(
            f"Variável de ambiente ausente: {name}. "
            f"Verifique o arquivo .env em {ENV_PATH}"
        )

    return value


def conectar_postgres():
    conn = psycopg2.connect(
        host=required_env("DB_HOST"),
        port=os.getenv("DB_PORT", "5432"),
        dbname=os.getenv("DB_NAME", "postgres"),
        user=required_env("DB_USER"),
        password=required_env("DB_PASSWORD"),
        sslmode=os.getenv("DB_SSLMODE", "require"),
    )

    conn.autocommit = False
    return conn


def descobrir_url_csv_zarc(safra_ini: int, safra_fin: int) -> str:
    api_url = (
        "https://dados.agricultura.gov.br/api/3/action/package_show"
        f"?id={CKAN_PACKAGE_ID}"
    )

    try:
        print("[INFO] Tentando descobrir CSV via API CKAN...")

        response = requests.get(api_url, timeout=60)
        response.raise_for_status()

        data = response.json()

        if not data.get("success"):
            raise RuntimeError("API CKAN retornou success=false.")

        resources = data["result"]["resources"]

        for resource in resources:
            name = normalizar_texto(resource.get("name", ""))
            fmt = normalizar_texto(resource.get("format", ""))
            url = resource.get("url", "")

            tem_safra = str(safra_ini) in name and str(safra_fin) in name
            parece_csv = "csv" in fmt or url.lower().endswith(".csv")
            parece_tabua = "tabua" in name and "risco" in name

            if tem_safra and parece_csv and parece_tabua:
                print(f"[OK] CSV encontrado via CKAN: {resource.get('name')}")
                return url

        raise RuntimeError("Recurso CSV da safra não encontrado via CKAN.")

    except Exception as e:
        print(f"[WARN] Falha ao usar API CKAN: {e}")

        if safra_ini == 2025 and safra_fin == 2026:
            print("[INFO] Usando fallback direto da Safra 2025/2026.")
            return FALLBACK_CSV_2025_2026

        raise RuntimeError(
            "Não foi possível descobrir o CSV automaticamente. "
            "Informe manualmente a URL do CSV oficial."
        )


def baixar_csv(url: str) -> bytes:
    print("[INFO] Baixando CSV oficial do ZARC...")
    print(f"[INFO] URL: {url}")

    headers = {
        "User-Agent": "AgroDataEngine-ZARC-ETL/2.0"
    }

    response = requests.get(url, headers=headers, timeout=240)
    response.raise_for_status()

    tamanho_mb = len(response.content) / 1024 / 1024
    print(f"[OK] Download concluído: {tamanho_mb:.2f} MB")

    return response.content


def ler_csv_robusto(csv_bytes: bytes) -> pd.DataFrame:
    tentativas = [
        {"sep": ";", "encoding": "utf-8-sig"},
        {"sep": ",", "encoding": "utf-8-sig"},
        {"sep": ";", "encoding": "latin1"},
        {"sep": ",", "encoding": "latin1"},
    ]

    ultimo_erro = None

    for cfg in tentativas:
        try:
            df = pd.read_csv(
                io.BytesIO(csv_bytes),
                sep=cfg["sep"],
                encoding=cfg["encoding"],
                dtype=str,
                low_memory=False
            )

            if len(df.columns) <= 1:
                continue

            df.columns = [
                str(col).strip().replace("\ufeff", "")
                for col in df.columns
            ]

            print(
                f"[OK] CSV lido com sep='{cfg['sep']}' "
                f"encoding='{cfg['encoding']}'. Linhas: {len(df)}"
            )

            return df

        except Exception as e:
            ultimo_erro = e

    raise RuntimeError(f"Não foi possível ler o CSV. Último erro: {ultimo_erro}")


def encontrar_colunas_decendio(df: pd.DataFrame) -> list[str]:
    dec_cols = []

    for col in df.columns:
        col_norm = str(col).strip().lower().replace(" ", "").replace("_", "")

        if re.fullmatch(r"dec\d{1,2}", col_norm):
            dec_cols.append(col)

    dec_cols = sorted(
        dec_cols,
        key=lambda col: int(re.search(r"\d+", str(col)).group())
    )

    return dec_cols


def validar_colunas(df: pd.DataFrame) -> None:
    obrigatorias = [
        "Nome_cultura",
        "SafraIni",
        "SafraFin",
        "Cod_Ciclo",
        "Cod_Solo",
        "geocodigo",
        "UF",
        "municipio",
        "Cod_Outros_Manejos"
    ]

    faltantes = [col for col in obrigatorias if col not in df.columns]

    if faltantes:
        print("[DEBUG] Colunas disponíveis no CSV:")
        for col in df.columns:
            print(f" - {col}")

        raise RuntimeError(f"Colunas obrigatórias ausentes no CSV: {faltantes}")

    dec_cols = encontrar_colunas_decendio(df)

    if not dec_cols:
        raise RuntimeError("Nenhuma coluna dec1...dec36 foi encontrada.")

    print(f"[OK] Colunas decendiais encontradas: {len(dec_cols)}")


def mapa_grupo_cultivar(cod_ciclo) -> str | None:
    mapa = {
        "20": "I",
        "21": "II",
        "22": "III",
        "24": "IV",
        "25": "V",
        "26": "VI",
    }

    cod = str(cod_ciclo).strip()
    return mapa.get(cod)


def mapa_solo(cod_solo) -> str | None:
    mapa = {
        "1": "ARE",
        "2": "MED",
        "3": "ARG",
        "11": "AD1",
        "12": "AD2",
        "13": "AD3",
        "14": "AD4",
        "15": "AD5",
        "16": "AD6",
    }

    cod = str(cod_solo).strip()
    return mapa.get(cod)


def preparar_zarc_cevada(df: pd.DataFrame, fonte_url: str) -> pd.DataFrame:
    print("[INFO] Preparando dados ZARC para cevada...")

    df = df.copy()

    df["__cultura_norm"] = df["Nome_cultura"].apply(normalizar_texto)
    df["__uf"] = df["UF"].astype(str).str.upper().str.strip()
    df["__manejo"] = df["Cod_Outros_Manejos"].astype(str).str.strip()
    df["__safra_ini"] = pd.to_numeric(df["SafraIni"], errors="coerce").astype("Int64")
    df["__safra_fin"] = pd.to_numeric(df["SafraFin"], errors="coerce").astype("Int64")

    filtro = (
        df["__cultura_norm"].str.contains(CULTURA_ALVO, na=False)
        & (df["__safra_ini"] == SAFRA_INI)
        & (df["__safra_fin"] == SAFRA_FIN)
    )

    df = df[filtro]

    if UFS_ALVO is not None:
        df = df[df["__uf"].isin(UFS_ALVO)]

    if COD_MANEJO_ALVO is not None:
        df = df[df["__manejo"] == str(COD_MANEJO_ALVO)]

    print(f"[OK] Linhas após filtro de cultura/safra/UF/manejo: {len(df)}")

    if df.empty:
        raise RuntimeError(
            "Nenhuma linha encontrada para cevada com os filtros atuais. "
            "Verifique cultura, safra, UFs e manejo."
        )

    dec_cols = encontrar_colunas_decendio(df)
    id_cols = [col for col in df.columns if col not in dec_cols]

    print("[INFO] Normalizando dec1...dec36 para linhas...")

    df_long = df.melt(
        id_vars=id_cols,
        value_vars=dec_cols,
        var_name="dec_col",
        value_name="risco"
    )

    df_long["decendio"] = (
        df_long["dec_col"]
        .astype(str)
        .str.extract(r"(\d+)")
        .astype(int)
    )

    df_long["risco"] = (
        df_long["risco"]
        .astype(str)
        .str.extract(r"(\d+)")
    )

    df_long = df_long[df_long["risco"].notna()]
    df_long["risco"] = df_long["risco"].astype(int)

    df_long = df_long[df_long["risco"].isin([20, 30, 40])]

    df_long["codigo_ibge"] = pd.to_numeric(
        df_long["geocodigo"],
        errors="coerce"
    ).astype("Int64")

    df_long["safra"] = SAFRA_LABEL
    df_long["grupo_cultivar"] = df_long["Cod_Ciclo"].apply(mapa_grupo_cultivar)
    df_long["solo_ad"] = df_long["Cod_Solo"].apply(mapa_solo)

    if "Nome_Outros_Manejos" not in df_long.columns:
        df_long["Nome_Outros_Manejos"] = None

    if "Portaria" not in df_long.columns:
        df_long["Portaria"] = None

    final = df_long[
        [
            "codigo_ibge",
            "safra",
            "grupo_cultivar",
            "solo_ad",
            "decendio",
            "risco",
            "__uf",
            "Cod_Outros_Manejos",
            "Nome_Outros_Manejos",
            "Portaria",
        ]
    ].copy()

    final = final.rename(columns={
        "__uf": "uf",
        "Cod_Outros_Manejos": "cod_manejo",
        "Nome_Outros_Manejos": "nome_manejo",
        "Portaria": "portaria",
    })

    final["fonte_url"] = fonte_url

    final = final.dropna(subset=[
        "codigo_ibge",
        "safra",
        "grupo_cultivar",
        "solo_ad",
        "decendio",
        "risco",
        "uf",
        "cod_manejo",
    ])

    final["codigo_ibge"] = final["codigo_ibge"].astype(int)
    final["decendio"] = final["decendio"].astype(int)
    final["risco"] = final["risco"].astype(int)
    final["cod_manejo"] = pd.to_numeric(
        final["cod_manejo"],
        errors="coerce"
    ).astype(int)

    final["uf"] = final["uf"].astype(str).str.upper().str.strip()
    final["grupo_cultivar"] = final["grupo_cultivar"].astype(str).str.strip()
    final["solo_ad"] = final["solo_ad"].astype(str).str.strip()
    final["nome_manejo"] = final["nome_manejo"].fillna("").astype(str).str.strip()
    final["portaria"] = final["portaria"].fillna("").astype(str).str.strip()

    final = final.drop_duplicates(
        subset=[
            "codigo_ibge",
            "safra",
            "grupo_cultivar",
            "solo_ad",
            "decendio",
            "cod_manejo",
        ],
        keep="first"
    )

    print(f"[OK] Registros finais normalizados: {len(final)}")

    print("[INFO] Estados encontrados:")
    print(
        final.groupby("uf")
        .size()
        .reset_index(name="total")
        .sort_values("uf")
        .to_string(index=False)
    )

    print("[INFO] Manejos encontrados:")
    print(
        final.groupby(["cod_manejo", "nome_manejo"])
        .size()
        .reset_index(name="total")
        .sort_values("cod_manejo")
        .to_string(index=False)
    )

    print("[INFO] Amostra final:")
    print(final.head(10).to_string(index=False))

    return final


def garantir_estrutura_banco(conn):
    print("[INFO] Garantindo estrutura da tabela br_zarc_cevada...")

    with conn.cursor() as cur:
        cur.execute("""
            ALTER TABLE br_zarc_cevada
            ALTER COLUMN solo_ad TYPE VARCHAR(10);
        """)

        cur.execute("""
            ALTER TABLE br_zarc_cevada
            ADD COLUMN IF NOT EXISTS uf CHAR(2),
            ADD COLUMN IF NOT EXISTS cod_manejo INTEGER,
            ADD COLUMN IF NOT EXISTS nome_manejo TEXT,
            ADD COLUMN IF NOT EXISTS portaria TEXT,
            ADD COLUMN IF NOT EXISTS fonte_url TEXT,
            ADD COLUMN IF NOT EXISTS importado_em TIMESTAMP DEFAULT now();
        """)

        cur.execute("""
            CREATE INDEX IF NOT EXISTS idx_br_zarc_cevada_codigo
            ON br_zarc_cevada (codigo_ibge);
        """)

        cur.execute("""
            CREATE INDEX IF NOT EXISTS idx_br_zarc_cevada_lookup
            ON br_zarc_cevada (
                codigo_ibge,
                safra,
                grupo_cultivar,
                solo_ad,
                decendio,
                cod_manejo
            );
        """)

    print("[OK] Estrutura verificada.")


def carregar_no_supabase(df_final: pd.DataFrame):
    if df_final.empty:
        raise RuntimeError("DataFrame final vazio. Nada para inserir.")

    registros = list(
        df_final[
            [
                "codigo_ibge",
                "safra",
                "grupo_cultivar",
                "solo_ad",
                "decendio",
                "risco",
                "uf",
                "cod_manejo",
                "nome_manejo",
                "portaria",
                "fonte_url",
            ]
        ].itertuples(index=False, name=None)
    )

    conn = conectar_postgres()

    try:
        garantir_estrutura_banco(conn)

        with conn.cursor() as cur:
            print("[INFO] Criando tabela temporária...")

            cur.execute("""
                CREATE TEMP TABLE tmp_zarc_cevada (
                    codigo_ibge INTEGER,
                    safra VARCHAR(9),
                    grupo_cultivar VARCHAR(5),
                    solo_ad VARCHAR(10),
                    decendio INTEGER,
                    risco INTEGER,
                    uf CHAR(2),
                    cod_manejo INTEGER,
                    nome_manejo TEXT,
                    portaria TEXT,
                    fonte_url TEXT
                ) ON COMMIT DROP;
            """)

            print("[INFO] Inserindo dados na tabela temporária...")

            execute_values(
                cur,
                """
                INSERT INTO tmp_zarc_cevada
                (
                    codigo_ibge,
                    safra,
                    grupo_cultivar,
                    solo_ad,
                    decendio,
                    risco,
                    uf,
                    cod_manejo,
                    nome_manejo,
                    portaria,
                    fonte_url
                )
                VALUES %s
                """,
                registros,
                page_size=5000
            )

            print("[INFO] Verificando municípios ausentes em br_municipios...")

            cur.execute("""
                SELECT COUNT(*)
                FROM (
                    SELECT DISTINCT t.codigo_ibge
                    FROM tmp_zarc_cevada t
                    LEFT JOIN br_municipios m
                        ON m.codigo_ibge = t.codigo_ibge
                    WHERE m.codigo_ibge IS NULL
                ) x;
            """)

            ausentes = cur.fetchone()[0]

            if ausentes > 0:
                print(
                    f"[WARN] Existem {ausentes} códigos IBGE no ZARC "
                    "que não estão em br_municipios. Eles serão ignorados."
                )

                cur.execute("""
                    SELECT DISTINCT t.codigo_ibge, t.uf
                    FROM tmp_zarc_cevada t
                    LEFT JOIN br_municipios m
                        ON m.codigo_ibge = t.codigo_ibge
                    WHERE m.codigo_ibge IS NULL
                    ORDER BY t.uf, t.codigo_ibge
                    LIMIT 30;
                """)

                print("[WARN] Exemplos de códigos ausentes:")
                for row in cur.fetchall():
                    print(f"  - codigo_ibge={row[0]}, uf={row[1]}")

            print(f"[INFO] Removendo dados antigos da safra {SAFRA_LABEL}...")

            cur.execute("""
                DELETE FROM br_zarc_cevada
                WHERE safra = %s;
            """, (SAFRA_LABEL,))

            print("[INFO] Inserindo dados normalizados em br_zarc_cevada...")

            cur.execute("""
                INSERT INTO br_zarc_cevada
                (
                    codigo_ibge,
                    safra,
                    grupo_cultivar,
                    solo_ad,
                    decendio,
                    risco,
                    uf,
                    cod_manejo,
                    nome_manejo,
                    portaria,
                    fonte_url,
                    importado_em
                )
                SELECT DISTINCT
                    t.codigo_ibge,
                    t.safra,
                    t.grupo_cultivar,
                    t.solo_ad,
                    t.decendio,
                    t.risco,
                    t.uf,
                    t.cod_manejo,
                    t.nome_manejo,
                    t.portaria,
                    t.fonte_url,
                    now()
                FROM tmp_zarc_cevada t
                INNER JOIN br_municipios m
                    ON m.codigo_ibge = t.codigo_ibge
                ON CONFLICT (
                    codigo_ibge,
                    safra,
                    grupo_cultivar,
                    solo_ad,
                    decendio,
                    cod_manejo
                )
                DO UPDATE SET
                    risco = EXCLUDED.risco,
                    uf = EXCLUDED.uf,
                    nome_manejo = EXCLUDED.nome_manejo,
                    portaria = EXCLUDED.portaria,
                    fonte_url = EXCLUDED.fonte_url,
                    importado_em = now();
            """)

            inseridos_ou_atualizados = cur.rowcount

            conn.commit()

            print(
                "[OK] Carga concluída. "
                f"Registros inseridos/atualizados: {inseridos_ou_atualizados}"
            )

    except Exception:
        conn.rollback()
        raise

    finally:
        conn.close()


def main():
    print("====================================================")
    print("ETL ZARC CEVADA BRASIL - AgroData Engine")
    print("====================================================")
    print(f"[INFO] Safra: {SAFRA_LABEL}")
    print(f"[INFO] Cultura alvo: {CULTURA_ALVO}")
    print(f"[INFO] UFs alvo: {'TODAS' if UFS_ALVO is None else sorted(UFS_ALVO)}")
    print(
        "[INFO] Manejo alvo: "
        + ("TODOS" if COD_MANEJO_ALVO is None else str(COD_MANEJO_ALVO))
    )

    url = descobrir_url_csv_zarc(SAFRA_INI, SAFRA_FIN)
    csv_bytes = baixar_csv(url)
    df_raw = ler_csv_robusto(csv_bytes)

    validar_colunas(df_raw)

    df_final = preparar_zarc_cevada(df_raw, fonte_url=url)

    carregar_no_supabase(df_final)

    print("====================================================")
    print("[OK] ETL finalizado com sucesso.")
    print("====================================================")


if __name__ == "__main__":
    main()