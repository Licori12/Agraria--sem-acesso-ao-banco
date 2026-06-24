import os
import requests
import psycopg2
import time
from pathlib import Path
from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[1]
load_dotenv(PROJECT_ROOT / ".env")

DB_HOST = os.environ["DB_HOST"]
DB_NAME = os.environ["DB_NAME"]
DB_USER = os.environ["DB_USER"]
DB_PASS = os.environ["DB_PASSWORD"]
DB_PORT = os.environ.get("DB_PORT", "5432")

MESES = {'JAN': ('jan', 31), 'FEB': ('fev', 28.25), 'MAR': ('mar', 31), 'APR': ('abr', 30), 
         'MAY': ('mai', 31), 'JUN': ('jun', 30), 'JUL': ('jul', 31), 'AUG': ('ago', 31), 
         'SEP': ('set', 30), 'OCT': ('out', 31), 'NOV': ('nov', 30), 'DEC': ('dez', 31)}

def extrair_dados(lat, lon):
    url = f"https://power.larc.nasa.gov/api/temporal/climatology/point?parameters=T2M,PRECTOTCORR&community=AG&longitude={lon}&latitude={lat}&format=JSON"
    req = requests.get(url)
    if req.status_code == 200:
        d = req.json()['properties']['parameter']
        return { 
            **{f"temp_{pt}": round(d['T2M'][en], 2) for en, (pt, _) in MESES.items()},
            **{f"chuva_{pt}": round(d['PRECTOTCORR'][en] * dias, 2) for en, (pt, dias) in MESES.items()}
        }
    return None

def main():
    conn = psycopg2.connect(host=DB_HOST, database=DB_NAME, user=DB_USER, password=DB_PASS, port=DB_PORT)
    cur = conn.cursor()
    cur.execute("SELECT m.codigo_ibge, ST_Y(ST_Centroid(m.geom)), ST_X(ST_Centroid(m.geom)) FROM br_municipios m JOIN br_clima_historico c ON m.codigo_ibge = c.codigo_ibge WHERE c.temp_jan IS NULL")
    
    for ibge, lat, lon in cur.fetchall():
        dados = extrair_dados(lat, lon)
        if dados:
            query = "UPDATE br_clima_historico SET " + ", ".join([f"{k} = %s" for k in dados.keys()]) + " WHERE codigo_ibge = %s"
            cur.execute(query, list(dados.values()) + [ibge])
            conn.commit()
            print(f"Sucesso: IBGE {ibge}")
        time.sleep(1.5) # Proteção de Rate Limit da NASA
        
    cur.close(); conn.close()

if __name__ == "__main__":
    main()
