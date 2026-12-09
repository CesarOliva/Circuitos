# Design: Vercel photo import through Render

## Goal

Make protoboard photo import work on the Vercel-hosted Next.js site by forwarding requests to the existing FastAPI service on Render.

## Current state and approaches

- `src/app/api/protoboard/route.ts` currently runs `protoboard_mapper/analyze.py` with local Python; that environment and model are unavailable in Vercel.
- Calling Render from the browser directly avoids Vercel's upload limit, but requires CORS and makes its endpoint a direct browser API.
- The chosen approach keeps the Vercel API route as a proxy to Render `/api/protoboard`; `DETECTOR_URL` and `DETECTOR_KEY` stay server-side.
- Vercel's default function body limit is 4.5 MB. The 20 MB beta requires 4 GB Performance memory, so this design keeps the free-compatible path and limits each image to 4 MiB, leaving room for multipart overhead.

## Design

- Vercel forwards `multipart/form-data` to `DETECTOR_URL/api/protoboard` with `DETECTOR_KEY` in `x-api-key`.
- Render protects `/api/protoboard` with the same API key it uses when forwarding to Modal.
- The image limit is 4 MiB at the Vercel and Render boundaries; multipart request overhead is capped at an additional 64 KiB.
- Preserve the response format and HTTP error behavior expected by the existing UI.
- Keep the browser request same-origin with Vercel; no CORS configuration is needed.

## Scope

Includes the Vercel and Render protoboard routes and deployment environment variables. It does not change MySQL, the SAM3 `/analyze` and `/jobs` routes, or other photo import paths.

## Acceptance

With `DETECTOR_URL` and `DETECTOR_KEY` configured in Vercel, importing a photo up to 4 MiB from `/simulador` forwards it through Render to Modal and returns the expected result. Files larger than 4 MiB are rejected, and an invalid API key cannot reach the Render endpoint.
