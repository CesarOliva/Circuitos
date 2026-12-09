"""Backend de circuit-vision: SAM 3 y DINOv2 (GPU), analizador de protoboard y API (CPU).

Comandos (con el .venv activo, desde la carpeta backend/):
    python -m modal run modal_app.py::main --path RUTA/FOTO.jpg           # prueba de una foto
    python -m modal run modal_app.py::export --fotos RUTA/fotos --out RUTA/recortes   # recortes para el dataset
    python -m modal deploy modal_app.py                                   # publica la API (URL permanente)
"""
import csv
import io
import logging
import tempfile
from pathlib import Path

import modal

APP_NAME = "circuit-vision"
FILES = Path(__file__).parent / "files"
MAPPER_DIR = Path(__file__).resolve().parent.parent / "protoboard_mapper"
MAPPER_CONTAINER_DIR = "/opt/protoboard_mapper"
TORCH_PIN = ("torch==2.10.0", "torchvision")      # lo que indica el README de SAM 3 (CUDA 12.8)
TORCH_INDEX = "https://download.pytorch.org/whl/cu128"
GPU = "L4"

app = modal.App(APP_NAME)

hf_secret = modal.Secret.from_name("huggingface-secret")   # debe traer HF_TOKEN
api_secret = modal.Secret.from_name("circuit-api-key")     # debe traer API_KEY
cache = modal.Volume.from_name("circuit-vision-cache", create_if_missing=True)

# ---------------------------------------------------------------- imágenes
gpu_image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("git", "libgl1", "libglib2.0-0")
    .pip_install(*TORCH_PIN, index_url=TORCH_INDEX)
    .run_commands(
        "git clone --depth 1 https://github.com/facebookresearch/sam3.git /opt/sam3_repo",
        "cd /opt/sam3_repo && pip install -e .",
    )
    # einops y compañía NO los instala el paquete de SAM 3 (están en sus extras de notebooks)
    .pip_install("numpy<2", "opencv-python-headless<4.12", "matplotlib", "pillow",
                 "einops", "transformers", "scikit-learn", "pycocotools", "psutil")
    # comprobación al construir la imagen (sin GPU): si falta una librería, falla aquí y no al arrancar
    .run_commands(
        "python -c \"from sam3.model_builder import build_sam3_image_model; "
        "from sam3.model.sam3_image_processor import Sam3Processor; print('sam3 import OK')\""
    )
    .env({"HF_HOME": "/cache/hf", "TORCH_HOME": "/cache/torch", "MPLBACKEND": "Agg"})
    .add_local_dir(FILES, "/app")
)

web_image = modal.Image.debian_slim(python_version="3.12").pip_install(
    "fastapi[standard]", "pillow"
)

mapper_image = (
    modal.Image.debian_slim(python_version="3.12")
    .pip_install("torch==2.12.1", "torchvision==0.27.1", index_url="https://download.pytorch.org/whl/cpu")
    .pip_install_from_requirements(MAPPER_DIR / "requirements.txt")
    .add_local_file(MAPPER_DIR / "analyze.py", f"{MAPPER_CONTAINER_DIR}/analyze.py", copy=True)
    .env({"PYTHONPATH": MAPPER_CONTAINER_DIR})
    .run_commands('python -c "from analyze import load_detector; load_detector()"')
    .env({"HF_HUB_OFFLINE": "1"})
)

FILES_IN_CONTAINER = Path("/app")


# ---------------------------------------------------------------- utilidades (GPU)
def _mask_polygon(d, eps=2.0):
    import cv2
    import numpy as np

    m = d["mask"].astype(np.uint8)
    cnts, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not cnts:
        return []
    c = max(cnts, key=cv2.contourArea)
    c = cv2.approxPolyDP(c, eps, True).reshape(-1, 2)
    ox, oy = d["origin"]
    return [[int(x + ox), int(y + oy)] for x, y in c]


def _load_namespace(with_classifier):
    """Carga SAM 3 (y opcionalmente el clasificador) y ejecuta mosaic.py, igual que en el notebook."""
    import sys
    import time

    import torch

    t0 = time.time()
    sys.path.insert(0, "/app")
    from sam3.model.sam3_image_processor import Sam3Processor
    from sam3.model_builder import build_sam3_image_model

    processor = Sam3Processor(build_sam3_image_model())
    clf = None
    if with_classifier:
        from dino_classifier import DinoClassifier

        clf = DinoClassifier("/app")
    ns = {"__name__": "__main__", "processor": processor, "clf": clf}
    exec(compile((FILES_IN_CONTAINER / "mosaic.py").read_text(), "mosaic.py", "exec"), ns)
    try:
        cache.commit()    # guarda en el volumen los pesos descargados
    except Exception as e:
        print("aviso: no se pudo confirmar el volumen:", e)
    print(f"[timing] modelos cargados en {time.time() - t0:.0f} s, GPU: {torch.cuda.get_device_name(0)}")
    return ns


def _analyze_bytes(ns, jpeg_bytes):
    with tempfile.NamedTemporaryFile(suffix=".jpg") as f:
        f.write(jpeg_bytes)
        f.flush()
        return ns["analyze"](f.name)


def _crop_items(ns, jpeg_bytes, photo_stem, prepare_crop, include_extra=True):
    """Generador: una detección por elemento, con el recorte ya preparado (PNG).
    Para armar datasets: sin clasificador, sin ocultar cables y con los tipos extra activos
    (SAM solo SUGIERE; el etiquetado real lo haces tú)."""
    ns["clf"] = None
    ns["HIDE_TYPES"] = ()
    ns["WIRE_ABSORB"] = None
    enabled = tuple(ns["ENABLED"])
    if include_extra:
        enabled += tuple(t for t in ns["EXTRA"] if t not in enabled)
    ns["ENABLED"] = enabled
    ns["PROMPTS"] = [p for t in enabled for p in ns["PROMPT_GROUPS"][t]]
    image, dets = _analyze_bytes(ns, jpeg_bytes)
    labels = ns["LABELS"]
    for i, d in enumerate(dets):
        buf = io.BytesIO()
        prepare_crop(image, d).save(buf, format="PNG")
        x1, y1, x2, y2 = d["box"]
        yield {
            "guess": labels[d["prompt"]],
            "name": f"{photo_stem}__{i:03d}__{d['score']:.2f}.png",
            "id": i, "score": round(d["score"], 3),
            "box": [round(x1), round(y1), round(x2), round(y2)],
            "png": buf.getvalue(),
        }


# ---------------------------------------------------------------- GPU: detector (producción)
@app.cls(
    image=gpu_image,
    gpu=GPU,
    cpu=4,
    memory=16384,
    secrets=[hf_secret],
    volumes={"/cache": cache},
    timeout=900,              # máximo por foto
    scaledown_window=300,     # segundos que se mantiene encendido tras la última foto
    max_containers=1,         # tope de gasto: una GPU a la vez
)
class Detector:
    @modal.enter()
    def load(self):
        self.ns = _load_namespace(with_classifier=True)

    @modal.method()
    def analyze(self, jpeg_bytes: bytes) -> dict:
        import time

        t = time.time()
        image, dets = _analyze_bytes(self.ns, jpeg_bytes)
        print(f"[timing] análisis completado en {time.time() - t:.0f} s")
        labels = self.ns["LABELS"]
        comps = []
        for i, d in enumerate(dets):
            x1, y1, x2, y2 = d["box"]
            comps.append({
                "id": i, "type": d.get("type") or labels[d["prompt"]], "value": None,
                "confidence": round(d["score"], 3),
                "sam_type": labels[d["prompt"]], "type_confidence": d.get("type_prob"),
                "bbox": [round(x1), round(y1), round(x2 - x1), round(y2 - y1)],
                "mask_polygon": _mask_polygon(d),
            })
        return {"image": {"width": image.width, "height": image.height}, "components": comps}


# ---------------------------------------------------------------- GPU: recortes para datasets
@app.cls(
    image=gpu_image,
    gpu=GPU,
    cpu=4,
    memory=16384,
    secrets=[hf_secret],
    volumes={"/cache": cache},
    timeout=900,
    scaledown_window=120,
    max_containers=1,
)
class CropExporter:
    @modal.enter()
    def load(self):
        self.ns = _load_namespace(with_classifier=False)

    @modal.method()
    def crops(self, jpeg_bytes: bytes, photo_stem: str, include_extra: bool = True):
        from crops import prepare_crop

        yield from _crop_items(self.ns, jpeg_bytes, photo_stem, prepare_crop, include_extra)


# ---------------------------------------------------------------- CPU: analizador de protoboard
@app.cls(image=mapper_image, cpu=4, memory=4096, timeout=90, scaledown_window=30, max_containers=1)
class ProtoboardMapper:
    @modal.enter()
    def load(self):
        from analyze import load_detector

        self.detector = load_detector()

    @modal.method()
    def analyze(self, raw: bytes) -> dict:
        from analyze import analyze_uploaded_photo

        with tempfile.TemporaryDirectory() as directory:
            photo = Path(directory) / "upload"
            photo.write_bytes(raw)
            return analyze_uploaded_photo(photo, *self.detector, include_sam_input=True)


# ---------------------------------------------------------------- CPU: API web
@app.function(image=web_image, secrets=[api_secret])
@modal.concurrent(max_inputs=20)
@modal.asgi_app()
def api():
    import hmac
    import os

    from fastapi import FastAPI, File, Header, HTTPException, Request, UploadFile
    from fastapi.responses import JSONResponse
    from PIL import Image, ImageOps
    from starlette.datastructures import UploadFile as MultipartUpload
    from starlette.exceptions import HTTPException as MultipartError

    MAX_UPLOAD = 15 * 1024 * 1024
    MAX_BOARD_UPLOAD = 4 * 1024 * 1024
    MAX_SIDE = 2000
    web = FastAPI()

    def check(key):
        expected = os.environ["API_KEY"]
        if not key or not hmac.compare_digest(key, expected):
            raise HTTPException(401, "API key inválida")

    @web.get("/health")
    def health():
        return {"ok": True}

    @web.post("/api/protoboard")
    async def analyze_protoboard(request: Request, x_api_key: str = Header(None)):
        check(x_api_key)
        try:
            async with request.form(max_files=1) as form:
                photo = form.get("photo")
                raw = await photo.read(MAX_BOARD_UPLOAD + 1) if isinstance(photo, MultipartUpload) else b""
        except MultipartError:
            raw = b""
        if not raw:
            return JSONResponse({"error": "Selecciona una foto del protoboard."}, status_code=400)
        if len(raw) > MAX_BOARD_UPLOAD:
            return JSONResponse({"error": "La foto debe pesar 4 MB o menos."}, status_code=413)

        try:
            mapper = modal.Cls.from_name(APP_NAME, "ProtoboardMapper")
            result = await mapper().analyze.remote.aio(raw)
        except Exception:
            logging.getLogger(__name__).exception("Error al ejecutar el analizador de protoboard")
            return JSONResponse({"error": "No se pudo analizar la foto del protoboard."}, status_code=503)
        return JSONResponse(result, status_code=422 if result.get("error") and not result.get("components") else 200)

    @web.post("/analyze")
    async def analyze(file: UploadFile = File(...), x_api_key: str = Header(None)):
        check(x_api_key)
        raw = await file.read()
        if len(raw) > MAX_UPLOAD:
            raise HTTPException(413, "La foto es demasiado grande (máximo 15 MB)")
        try:
            img = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert("RGB")
        except Exception:
            raise HTTPException(400, "No se pudo leer la imagen")
        if max(img.size) > MAX_SIDE:
            img.thumbnail((MAX_SIDE, MAX_SIDE))
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=90)
        detector = modal.Cls.from_name(APP_NAME, "Detector")
        call = await detector().analyze.spawn.aio(buf.getvalue())
        return {"job_id": call.object_id}

    @web.get("/jobs/{job_id}")
    async def job(job_id: str, x_api_key: str = Header(None)):
        check(x_api_key)
        call = modal.FunctionCall.from_id(job_id)
        try:
            result = await call.get.aio(timeout=0)
        except TimeoutError:
            return {"status": "running"}
        except modal.exception.OutputExpiredError:
            raise HTTPException(404, "job no encontrado o expirado")
        except Exception as e:                     # error dentro del detector
            return {"status": "error", "error": f"{type(e).__name__}: {e}"}
        return {"status": "done", "result": result}

    return web


# ---------------------------------------------------------------- local: pruebas y dataset
INDEX_HEADER = ["archivo", "foto", "id", "sugerencia_sam", "score", "x1", "y1", "x2", "y2"]
PHOTO_SUFFIXES = {".jpg", ".jpeg", ".png"}


def _save_crops(photos, out_dir, crops_for):
    """Guarda los recortes en out_dir/por_sugerencia/<tipo>/ y actualiza out_dir/index.csv.
    Mismo formato que crops.export_crops. Reanudable: salta las fotos que ya están en el índice."""
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    index = out / "index.csv"
    done = set()
    if index.exists():
        with open(index, newline="") as f:
            done = {r["foto"] for r in csv.DictReader(f)}
    else:
        with open(index, "w", newline="") as f:
            csv.writer(f).writerow(INDEX_HEADER)
    total = 0
    for n, photo in enumerate(photos, 1):
        photo = Path(photo)
        if photo.name in done:
            print(f"[{n}/{len(photos)}] {photo.name}: ya exportada, se salta")
            continue
        print(f"[{n}/{len(photos)}] {photo.name}", flush=True)
        rows = []
        for item in crops_for(photo):
            folder = out / "por_sugerencia" / item["guess"]
            folder.mkdir(parents=True, exist_ok=True)
            (folder / item["name"]).write_bytes(item["png"])
            x1, y1, x2, y2 = item["box"]
            rows.append([f"por_sugerencia/{item['guess']}/{item['name']}", photo.name, item["id"],
                         item["guess"], item["score"], x1, y1, x2, y2])
        with open(index, "a", newline="") as f:     # se guarda foto por foto
            csv.writer(f).writerows(rows)
        total += len(rows)
        print(f"    {len(rows)} recortes", flush=True)
    print(f"Listo: {total} recortes nuevos en {out}")
    return total


@app.local_entrypoint()
def main(path: str):
    """python -m modal run modal_app.py::main --path foto.jpg"""
    import time

    data = Path(path).read_bytes()
    t = time.time()
    res = Detector().analyze.remote(data)
    counts = {}
    for c in res["components"]:
        counts[c["type"]] = counts.get(c["type"], 0) + 1
    print(f"{len(res['components'])} componentes en {time.time() - t:.0f} s: {counts}")


@app.local_entrypoint()
def export(fotos: str, out: str = "recortes", extras: str = "si"):
    """Genera los recortes de todas las fotos de una carpeta, listos para etiquetar.
    python -m modal run modal_app.py::export --fotos RUTA/fotos --out RUTA/recortes
    (extras=no desactiva los tipos extra: transistor, diodo, etc.)"""
    from PIL import Image, ImageOps

    exporter = CropExporter()

    def crops_for(photo):
        img = ImageOps.exif_transpose(Image.open(photo)).convert("RGB")
        if max(img.size) > 2000:
            img.thumbnail((2000, 2000))
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=90)
        return exporter.crops.remote_gen(buf.getvalue(), photo.stem, extras != "no")

    photos = sorted(p for p in Path(fotos).iterdir() if p.suffix.lower() in PHOTO_SUFFIXES)
    print(f"{len(photos)} fotos en {fotos}")
    _save_crops(photos, out, crops_for)
