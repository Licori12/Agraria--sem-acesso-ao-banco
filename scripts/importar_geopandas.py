import geopandas as gpd
from sqlalchemy import create_engine
from shapely.geometry import MultiPolygon
import os
from pathlib import Path
from geoalchemy2 import Geometry
from dotenv import load_dotenv

# 1. Configurações de Conexão
PROJECT_ROOT = Path(__file__).resolve().parents[1]
load_dotenv(PROJECT_ROOT / ".env")

DB_USER = os.environ["DB_USER"]
DB_PASSWORD = os.environ["DB_PASSWORD"]
DB_HOST = os.environ["DB_HOST"]
DB_PORT = os.environ.get("DB_PORT", "5432")
DB_NAME = os.environ["DB_NAME"]

engine = create_engine(f'postgresql://{DB_USER}:{DB_PASSWORD}@{DB_HOST}:{DB_PORT}/{DB_NAME}')

def importar_brasil_completo():
    shp_path = PROJECT_ROOT / "data" / "raw" / "ibge" / "BR_Municipios_2025.shp"
    
    if not shp_path.exists():
        print(f"❌ Arquivo {shp_path} não encontrado.")
        return

    print("📖 Carregando Shapefile de 313MB...")
    gdf = gpd.read_file(shp_path)

    # 2. Padronização
    mapeamento = {'CD_MUN': 'codigo_ibge', 'NM_MUN': 'nome_municipio', 'SIGLA_UF': 'uf_sigla'}
    gdf = gdf.rename(columns=mapeamento)

    # 3. Tratamento Geográfico Rigoroso
    print("🌍 Formatando geometrias para MultiPolygon...")
    
    # Criamos a nova coluna geom convertendo tudo para MultiPolygon
    gdf['geom'] = [MultiPolygon([feature]) if feature.geom_type == 'Polygon' else feature for feature in gdf['geometry']]
    
    # IMPORTANTE: Removemos a coluna 'geometry' antiga para evitar conflitos
    gdf = gdf.drop(columns=['geometry'])
    
    # Definimos a nova coluna como a geometria ativa e forçamos o SRID 4326
    gdf = gdf.set_geometry('geom')
    gdf.crs = "EPSG:4326" 

    # Filtramos as colunas
    gdf = gdf[['codigo_ibge', 'nome_municipio', 'uf_sigla', 'geom']]

# 4. Envio para o Banco
    print(f"🚀 Enviando {len(gdf)} municípios para o Supabase...")
    try:
        # Usamos 'replace' agora que o banco está limpo de restrições
        gdf.to_postgis(
            'br_municipios', 
            engine, 
            if_exists='replace', 
            index=False, 
            chunksize=100, 
            dtype={'geom': Geometry('MULTIPOLYGON', srid=4326)}
        )
        print("✅ Sucesso Absoluto! O Brasil inteiro agora está no seu banco de dados.")
    except Exception as e:
        print(f"❌ Erro na inserção: {e}")

if __name__ == "__main__":
    importar_brasil_completo()
