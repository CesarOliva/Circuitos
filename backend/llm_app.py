"""Chip (Llama 3.2 1B con Ollama) en Modal. Expone la misma ruta que Ollama (/api/generate) protegida con clave,
así las rutas de Next.js solo cambian la URL.

Comandos (con el .venv activo, desde la carpeta backend/):
    python -m modal deploy llm_app.py                      # publica (imprime la URL permanente)
    MIN_CONTAINERS=1 python -m modal deploy llm_app.py     # GPU siempre encendida (demos; cobra mientras esté activa)
"""
import os
import subprocess
import time

import modal

APP_NAME = "circuit-llm"
MODEL = "llama3.2:1b"
BASE = "http://127.0.0.1:11434"
GPU = ["L4", "A10G"]                                   # si no hay L4 libre, prueba con A10G
MIN_CONTAINERS = int(os.environ.get("MIN_CONTAINERS", "0"))

app = modal.App(APP_NAME)

api_secret = modal.Secret.from_name("circuit-api-key")  # el mismo secreto (API_KEY) que usa el detector
cache = modal.Volume.from_name("circuit-llm-cache", create_if_missing=True)   # aquí se guardan los pesos del modelo

image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("curl", "zstd", "ca-certificates")
    .run_commands("curl -fsSL https://ollama.com/install.sh | sh")
    .pip_install("fastapi[standard]", "httpx")
    .env({
        "OLLAMA_MODELS": "/cache/ollama",
        "OLLAMA_HOST": "127.0.0.1:11434",
        "OLLAMA_KEEP_ALIVE": "30m",                     # mantiene el modelo cargado en la GPU
    })
)


@app.cls(
    image=image,
    gpu=GPU,
    secrets=[api_secret],
    volumes={"/cache": cache},
    timeout=900,
    scaledown_window=600,       # segundos encendido tras la última petición
    max_containers=1,           # tope de gasto: una GPU a la vez
    min_containers=MIN_CONTAINERS,
)
@modal.concurrent(max_inputs=8)
class Chip:
    @modal.enter()
    def start(self):
        import httpx

        self.server = subprocess.Popen(["ollama", "serve"])
        for _ in range(90):
            try:
                if httpx.get(f"{BASE}/api/tags", timeout=2).status_code == 200:
                    break
            except Exception:
                pass
            time.sleep(1)
        else:
            raise RuntimeError("Ollama no arrancó")

        installed = [m["name"] for m in httpx.get(f"{BASE}/api/tags").json().get("models", [])]
        if MODEL not in installed:                      # solo la primera vez: descarga al volumen
            subprocess.run(["ollama", "pull", MODEL], check=True)
            cache.commit()
        # carga el modelo en la GPU para que la primera pregunta no espere
        httpx.post(f"{BASE}/api/generate", timeout=300,
                   json={"model": MODEL, "prompt": "hola", "stream": False, "options": {"num_predict": 1}})
        print(f"[timing] {MODEL} listo")

    @modal.exit()
    def stop(self):
        self.server.terminate()

    @modal.asgi_app()
    def web(self):
        import hmac

        import httpx
        from fastapi import FastAPI, Header, HTTPException, Request
        from fastapi.responses import JSONResponse

        api = FastAPI()

        def check(key):
            if not key or not hmac.compare_digest(key, os.environ["API_KEY"]):
                raise HTTPException(401, "API key inválida")

        @api.get("/health")
        def health():            # llamarla enciende el contenedor: sirve para calentar antes de usar el chat
            return {"ok": True, "model": MODEL}

        @api.post("/api/generate")
        async def generate(request: Request, x_api_key: str = Header(None)):
            check(x_api_key)
            payload = await request.json()
            payload["model"] = MODEL        # solo este modelo
            payload["stream"] = False
            async with httpx.AsyncClient(timeout=180) as client:
                r = await client.post(f"{BASE}/api/generate", json=payload)
            return JSONResponse(r.json(), status_code=r.status_code)

        return api