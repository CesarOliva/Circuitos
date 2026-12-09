# Vercel to Render Protoboard Proxy Plan

> For agentic workers: implement task by task and keep the checkboxes current.

**Goal:** Make protoboard photo import on Vercel use the existing Render and Modal services.

**Architecture:** The browser posts multipart data to the same-origin Next.js route. Next validates a 4 MiB image and forwards it to Render with the private `DETECTOR_KEY`. Render validates the key and forwards to Modal. Vercel body overhead stays below its default 4.5 MB request cap.

**Tech Stack:** Next.js 16.4.6, Vercel Node.js functions, FastAPI, Render, Modal.

**Spec:** `docs/superpowers/specs/2026-12-09-protoboard-render-integration-design.md`

## Global Constraints

- Keep the browser request same-origin with Vercel.
- Keep `DETECTOR_KEY` server-side; require it on the Render `/api/protoboard` endpoint.
- Cap the image at 4 MiB and allow at most 64 KiB multipart overhead.
- Preserve the JSON response contract used by the simulator.
- Do not change Railway MySQL or SAM3 `/analyze` and `/jobs` endpoints.

## Review Focus

- Missing `DETECTOR_URL` or `DETECTOR_KEY`: return a clear 503 without exposing secrets.
- Invalid or absent API key: Render rejects before forwarding to Modal.
- Multipart requests over 4 MiB plus 64 KiB: reject before forwarding.
- Invalid/missing photo: retain the existing 400 response.
- Render/Modal timeout or 5xx: pass a bounded, safe error response to the caller.

---

### Task 1: Proxy Vercel photo imports through Render

**Files:**
- Modify: `src/app/api/protoboard/route.ts`
- Modify: `src/components/playground.tsx`
- Modify: `backend/render_app.py`
- Modify: `backend/modal_app.py`
- Modify: `README.md`

**Interfaces:**
- Browser continues to post `photo` to `/api/protoboard`.
- Vercel forwards the multipart request to `DETECTOR_URL/api/protoboard` with `x-api-key: DETECTOR_KEY`.
- Render checks the key with the existing `require_api_key` dependency before forwarding to Modal.
- Modal keeps its existing JSON response shape.

- [ ] Replace local Python execution in the Next.js route with a server-side multipart proxy; retain size and file validation and map missing env to 503.
- [ ] Set the UI and all service-side photo limits to 4 MiB; enforce a 4 MiB + 64 KiB request cap at proxy boundaries.
- [ ] Protect Render `/api/protoboard` with `require_api_key`.
- [ ] Document Render/Vercel variable wiring and the 4 MiB limit.
- [ ] Run TypeScript and Python syntax checks; provide the post-deploy smoke-check URLs and photo-import flow.

## Execution Notes

- The Vercel 20 MiB beta is excluded because it requires 4 GB Performance memory; this plan preserves the standard low-cost path.
- Do not add automated tests unless the user requests them. Type and syntax checks plus a deployment smoke check are sufficient here.
