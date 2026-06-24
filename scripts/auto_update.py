import os
import subprocess
import time
from pathlib import Path
from sqlalchemy import create_engine, text
from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[1]
load_dotenv(PROJECT_ROOT / ".env")

DB_URL = os.environ["DB_URL"]
WORKER_SCRIPT = Path(__file__).with_name("atualizar_clima_brasil.py")

def contar_faltantes():
    engine = create_engine(DB_URL, pool_pre_ping=True)
    query = "SELECT count(*) FROM br_municipios m LEFT JOIN br_clima_historico c ON m.codigo_ibge = c.codigo_ibge WHERE c.codigo_ibge IS NULL"
    try:
        with engine.connect() as conn:
            return conn.execute(text(query)).scalar()
    except Exception as e:
        print(f"⚠️  Erro de conexão: {e}. Tentando reconectar em 20s...")
        time.sleep(20)
        return -1

print("🚀 INICIANDO COLETA NACIONAL DE BIG DATA (BRASIL)")
print("Podes minimizar esta janela. O progresso é guardado automaticamente.")

while True:
    faltam = contar_faltantes()
    
    if faltam == 0:
        print("🏆 SUCESSO! O Brasil está 100% mapeado no teu banco de dados.")
        break
    
    if faltam == -1:
        continue

    print(f"\n📊 Progresso: Faltam {faltam} cidades. Iniciando novo lote...")
    
    # Chama o script trabalhador e espera ele terminar o lote de 100
    subprocess.run(["python", str(WORKER_SCRIPT)])
    
    print("⏳ Lote concluído. Arrefecendo conexão (15s)...")
    time.sleep(15) 
