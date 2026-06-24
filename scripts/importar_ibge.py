import geopandas as gpd
from sqlalchemy import create_engine
import requests
import io
import pandas as pd
import time
import os
from pathlib import Path
from shapely.geometry import MultiPolygon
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

def buscar_clima_nasa(lat, lon):
    """Consulta temperatura e chuva dos últimos 12 meses na NASA POWER"""
    try:
        # Definindo período (Ex: último ano)
        url = (f"https://power.larc.nasa.gov/api/temporal/daily/point?"
               f"parameters=T2M,PRECTOTCORR&community=AG&longitude={lon}&latitude={lat}&"
               f"start=20250501&end=20260501&format=JSON")
        
        response = requests.get(url, timeout=15)
        data = response.json()
        
        # Extraindo parâmetros
        temp_dict = data['properties']['parameter']['T2M']
        chuva_dict = data['properties']['parameter']['PRECTOTCORR']
        
        # Calculando médias e acumulados (Big Data Basics)
        df_temp = pd.Series(temp_dict)
        df_chuva = pd.Series(chuva_dict)
        
        return {
            'temp_media': round(df_temp.mean(), 2),
            'chuva_acumulada': round(df_chuva.sum(), 2)
        }
    except Exception as e:
        print(f"⚠️ Falha ao obter dados NASA para {lat}, {lon}: {e}")
        return {'temp_media': None, 'chuva_acumulada': None}

def importar_dados_completos_pr():
    headers = {'User-Agent': 'Mozilla/5.0'}
    
    # --- PASSO 1: Geometrias ---
    print("🛰️ Baixando malha municipal...")
    url_malha = "https://servicodados.ibge.gov.br/api/v3/malhas/estados/41?formato=application/vnd.geo+json&qualidade=minima&intrarregiao=municipio"
    gdf = gpd.read_file(io.BytesIO(requests.get(url_malha, headers=headers).content))
    
    # --- PASSO 2: Nomes e Cruzamento ---
    url_nomes = "https://servicodados.ibge.gov.br/api/v1/localidades/estados/41/municipios"
    nomes_json = requests.get(url_nomes, headers=headers).json()
    dicionario_nomes = {str(m['id']): m['nome'] for m in nomes_json}
    
    gdf['codigo_ibge'] = gdf['codarea'].astype(int)
    gdf['nome_municipio'] = gdf['codarea'].astype(str).map(dicionario_nomes)
    gdf['estado_sigla'] = 'PR'
    gdf = gdf.rename_geometry('geom')
    gdf['geom'] = [MultiPolygon([feature]) if feature.geom_type == 'Polygon' else feature for feature in gdf['geom']]

    # --- PASSO 3: Big Data - Integração com NASA ---
    # Para o teste, vamos pegar apenas os 5 primeiros ou os que você desejar
    # Rodar para os 399 municípios do PR de uma vez pode demorar e travar na API
    print("🌡️ Coletando dados climáticos (Amostra)...")
    
    temp_medias = []
    chuvas_totais = []
    
    for index, row in gdf.iterrows():
        # Pegamos o centroide do polígono para a coordenada da NASA
        centroid = row['geom'].centroid
        clima = buscar_clima_nasa(centroid.y, centroid.x)
        
        temp_medias.append(clima['temp_media'])
        chuvas_totais.append(clima['chuva_acumulada'])
        
        # Log de progresso para você acompanhar no console
        print(f"✅ {row['nome_municipio']}: {clima['temp_media']}°C | {clima['chuva_acumulada']}mm")
        time.sleep(0.5) # Pausa técnica para evitar block da API
        
        if index >= 10: break # REMOVA ESTA LINHA para importar o estado todo

    gdf_final = gdf.iloc[0:len(temp_medias)].copy()
    gdf_final['temp_media_anual'] = temp_medias
    gdf_final['chuva_acumulada_anual'] = chuvas_totais

    # --- PASSO 4: Banco de Dados ---
    print("💾 Gravando no PostGIS...")
    # Selecionando colunas finais
    cols = ['codigo_ibge', 'nome_municipio', 'estado_sigla', 'temp_media_anual', 'chuva_acumulada_anual', 'geom']
    gdf_final[cols].to_postgis('municipios_produtivos', engine, if_exists='replace', index=False)
    
    print("🚀 Processo concluído com sucesso!")

if __name__ == "__main__":
    importar_dados_completos_pr()
