import os
import pandas as pd
import requests
import time
from pathlib import Path
from sqlalchemy import create_engine, text
from dotenv import load_dotenv

# Configurações de Conexão - Supabase
PROJECT_ROOT = Path(__file__).resolve().parents[1]
load_dotenv(PROJECT_ROOT / ".env")

DB_URL = os.environ["DB_URL"]
engine = create_engine(DB_URL)

def obter_dados_nasa(lat, lon):
    """Consulta a climatologia da NASA e extrai Temp, Chuva e Altitude"""
    url = f"https://power.larc.nasa.gov/api/temporal/climatology/point?parameters=T2M,PRECTOTCORR&community=AG&longitude={lon}&latitude={lat}&format=JSON"
    
    try:
        response = requests.get(url, timeout=20)
        if response.status_code == 200:
            data = response.json()
            # Médias anuais
            temp = data['properties']['parameter']['T2M']['ANN']
            # Chuva: média diária * 365 dias
            chuva = data['properties']['parameter']['PRECTOTCORR']['ANN'] * 365
            # Altitude: Terceiro elemento das coordenadas [lon, lat, elev]
            altitude = data['geometry']['coordinates'][2]
            
            return round(temp, 2), round(chuva, 2), round(altitude, 2)
    except Exception as e:
        print(f"Erro na API NASA: {e}")
    return None, None, None

def executar_atualizacao():
    print("🛰️  Puxando lote de 100 municípios sem dados...")
    
    query = """
    SELECT m.codigo_ibge, m.nome_municipio, 
           ST_Y(ST_Centroid(m.geom)) as lat, 
           ST_X(ST_Centroid(m.geom)) as lon
    FROM br_municipios m
    LEFT JOIN br_clima_historico c ON m.codigo_ibge = c.codigo_ibge
    WHERE c.codigo_ibge IS NULL
    LIMIT 100;
    """
    
    try:
        df_muni = pd.read_sql(query, engine)
    except Exception as e:
        print(f"Erro ao ler banco: {e}")
        return

    if df_muni.empty:
        print("✅ Todas as cidades deste lote já estão processadas.")
        return

    for _, row in df_muni.iterrows():
        print(f"Processando: {row['nome_municipio']}...", end=" ", flush=True)
        temp, chuva, alt = obter_dados_nasa(row['lat'], row['lon'])
        
        if temp is not None:
            with engine.connect() as conn:
                sql = text("""
                    INSERT INTO br_clima_historico (codigo_ibge, temp_media_anual, chuva_acumulada_anual, altitude)
                    VALUES (:id, :t, :c, :a)
                    ON CONFLICT (codigo_ibge) DO UPDATE SET
                    temp_media_anual = EXCLUDED.temp_media_anual,
                    chuva_acumulada_anual = EXCLUDED.chuva_acumulada_anual,
                    altitude = EXCLUDED.altitude,
                    ultima_atualizacao = now();
                """)
                conn.execute(sql, {"id": row['codigo_ibge'], "t": temp, "c": chuva, "a": alt})
                conn.commit()
            print(f"OK! ({temp}°C | {chuva}mm | {alt}m)")
        else:
            print("FALHOU (NASA Offline ou Erro de Rede)")
        
        time.sleep(0.6) # Delay de segurança

if __name__ == "__main__":
    executar_atualizacao()
