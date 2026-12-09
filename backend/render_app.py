"""FastAPI entry point for Render. The vision worker runs on Modal."""

import hmac
import os
from contextlib import asynccontextmanager
from typing import Annotated

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Path, Request, Response
from fastapi.responses import JSONResponse

MAX_REQUEST_BYTES = 16 * 1024 * 1024  # 15 MiB image plus multipart overhead
MAX_BOARD_REQUEST_BYTES = 4 * 1024 * 1024 + 65536


@asynccontextmanager
async def lifespan(app: FastAPI):
    modal_url = httpx.URL(os.environ["MODAL_API_URL"].strip())
    if modal_url.scheme != "https" or not modal_url.host:
        raise RuntimeError("MODAL_API_URL debe ser la URL HTTPS de la API en Modal.")

    api_key = os.environ["API_KEY"]
    if not api_key.strip():
        raise RuntimeError("API_KEY debe contener la clave configurada en Modal.")

    async with httpx.AsyncClient(
        base_url=modal_url,
        headers={"x-api-key": api_key},
        timeout=httpx.Timeout(90.0, connect=10.0),
    ) as client:
        app.state.modal_client = client
        yield


app = FastAPI(lifespan=lifespan)


def require_api_key(request: Request, x_api_key: Annotated[str | None, Header()] = None):
    expected = request.app.state.modal_client.headers["x-api-key"]
    if x_api_key is None or not hmac.compare_digest(x_api_key.encode(), expected.encode()):
        raise HTTPException(401, "API key inválida")


async def forward(client: httpx.AsyncClient, method: str, path: str, **kwargs) -> Response:
    try:
        upstream = await client.request(method, path, **kwargs)
    except httpx.TimeoutException as error:
        raise HTTPException(504, "El detector de Modal tardó demasiado en responder.") from error
    except httpx.RequestError as error:
        raise HTTPException(502, "No se pudo contactar al detector de Modal.") from error

    return Response(
        content=upstream.content,
        status_code=upstream.status_code,
        media_type=upstream.headers.get("content-type", "application/json"),
    )


@app.get("/health")
def health():
    return {"ok": True}


async def forward_photo(request: Request, path: str, max_bytes: int) -> Response:
    content_type = request.headers.get("content-type", "")
    if content_type.split(";", 1)[0].strip().lower() != "multipart/form-data":
        raise HTTPException(415, "Envía la foto como multipart/form-data.")

    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > max_bytes:
            raise HTTPException(413, "La solicitud de análisis es demasiado grande.")
        body.extend(chunk)

    return await forward(
        request.app.state.modal_client,
        "POST",
        path,
        content=bytes(body),
        headers={"content-type": content_type},
    )


@app.post("/analyze", dependencies=[Depends(require_api_key)])
async def analyze(request: Request):
    return await forward_photo(request, "/analyze", MAX_REQUEST_BYTES)


@app.post("/api/protoboard", dependencies=[Depends(require_api_key)])
async def analyze_protoboard(request: Request):
    try:
        return await forward_photo(request, "/api/protoboard", MAX_BOARD_REQUEST_BYTES)
    except HTTPException as error:
        if error.status_code == 415:
            return JSONResponse({"error": "Selecciona una foto del protoboard."}, status_code=400)
        if error.status_code == 413:
            return JSONResponse({"error": "La foto debe pesar 4 MB o menos."}, status_code=413)
        return JSONResponse({"error": error.detail}, status_code=error.status_code)


@app.get("/jobs/{job_id}", dependencies=[Depends(require_api_key)])
async def job(request: Request, job_id: Annotated[str, Path(pattern=r"^[A-Za-z0-9_-]+$")]):
    return await forward(request.app.state.modal_client, "GET", f"/jobs/{job_id}")
