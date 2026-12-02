# Chip Circuit Authoring Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Let users describe a circuit in Chip and have the playground add a validated, editable, undoable circuit draft.

**Architecture:** A dedicated API route asks local Ollama for a constrained circuit draft in terms of catalog kinds, component values, and terminal connections. The client validates the draft against the playground catalog and component rules, then converts it into local parts and wires in one editor-history operation. Chip explains the generated assumptions and reports API or validation failures without changing the circuit.

**Tech Stack:** Next.js App Router, React 19, TypeScript, local Ollama, existing playground catalog and DC solver.

**Spec:** `docs/superpowers/specs/2026-12-01-chip-armar-circuitos-design.md`

## Global Constraints

- Keep Ollama local and use the existing `OLLAMA_MODEL` configuration; do not add dependencies.
- Use only catalog component kinds, real terminal IDs, and values allowed by the existing specs.
- Never replace an existing circuit unless the user explicitly requests it.
- Apply the complete generated layout as one undoable editor action; clear stale simulation results.
- Keep current Chip project-identification and probable-error actions working.

## Review Focus

- “Prendamos un LED” yields a closed battery → resistor → LED → battery loop with the LED forward biased and a series resistor; pin this in API/validator tests.
- Unknown kinds, unknown terminals, duplicate IDs, malformed links, and out-of-range values are rejected without changing editor state; pin these in schema and layout tests.
- Ollama timeout, unavailable service, invalid JSON, and oversized requests return understandable errors; pin these in route tests.
- An existing circuit remains intact when adding a generated circuit; pin this in editor integration tests.
- One Undo removes every part and wire from one generated draft; pin this in editor history tests.

---

### Task 1: Define and validate circuit draft contracts

**Files:**
- Create: `src/components/cursos/circuit-draft.ts`
- Test: `src/components/cursos/circuit-draft.test.ts` (use the repo's available TypeScript test setup; if none exists, cover through the API and editor checks in later tasks without adding a test framework)
- Modify: `src/data/componentSpecs.ts` only if a reusable exported value-range helper is needed; prefer consuming existing `COMPONENT_SPECS`.

**Interfaces:**
- Produces `CircuitDraft`, `DraftComponent`, `DraftConnection`, `DraftTerminalRef`, and `validateCircuitDraft(value, catalog): ValidationResult`.
- Draft component IDs are local references unique within the draft; `kind` must be a playground `Kind`; each endpoint must reference an existing draft ID and one of that kind's terminal IDs.
- Validation checks supported count limits (maximum 12 components and 24 connections), finite values, component limits, duplicate IDs, self-links, and required LED series resistance.

- [ ] **Step 1: Add failing contract tests** for a valid LED loop, missing endpoint, unknown pin, duplicate ID, unsupported kind, excessive component count, and unsafe LED draft.
- [ ] **Step 2: Run the focused contract tests** and confirm the new cases fail.
- [ ] **Step 3: Implement the draft types and pure validator** in `src/components/cursos/circuit-draft.ts`, reusing catalog/spec data rather than duplicating terminal or value rules.
- [ ] **Step 4: Run focused contract tests** and confirm valid drafts pass and invalid drafts return field-specific errors.

### Task 2: Add the Ollama circuit-draft API

**Files:**
- Create: `src/app/api/circuits/draft/route.ts`
- Test: `src/app/api/circuits/draft/route.test.ts` (use existing test setup if available)
- Reference: `src/app/api/projects/suggest/route.ts`

**Interfaces:**
- `POST /api/circuits/draft` accepts `{ request: string, existingCircuit?: ProjectCircuit }` and returns `{ draft: CircuitDraft, explanation: string }`.
- Return 400 for malformed or empty requests, 413 for oversized bodies, 422 for model output that fails draft validation, 502 for Ollama failures, and 504 for timeout.
- The prompt requires a series resistor for LEDs, a source and closed return path for “turn on” requests, safe catalog defaults, and no fabricated kind or terminal.

- [ ] **Step 1: Add failing route tests** for the canonical LED request, malformed request, invalid model output, missing Ollama, and timeout.
- [ ] **Step 2: Run focused route tests** and confirm they fail.
- [ ] **Step 3: Implement route parsing, prompt, constrained JSON response validation, timeout, and status mapping** using the same local Ollama configuration as the project-suggest route.
- [ ] **Step 4: Run focused route tests** and confirm the canonical output maps to battery 9 V, resistor 470 Ω, LED red, and the required terminal links.

### Task 3: Convert validated drafts into playground edits

**Files:**
- Modify: `src/components/playground.tsx`
- Test: `src/components/playground.test.tsx` (use existing test setup if available)
- Reference: `recordEdit`, `makePart`, `clampTo`, `nextWireId`, and `setResult` in `src/components/playground.tsx`.

**Interfaces:**
- Pass `onApplyCircuitDraft(draft: CircuitDraft): ApplyDraftResult` from `Playground` to `Mascot`.
- Resolve draft-local IDs to unique playground IDs; place a protoboard only if needed by the current layout policy, then arrange generated components in a compact area without moving existing parts.
- Convert connections to `Wire[]`, preserve the current canvas width, record one `recordEdit` call, select the generated components, and clear the simulation result.

- [ ] **Step 1: Add failing editor tests** proving the LED draft creates three correctly valued parts and its connected terminal pairs, preserves pre-existing parts, and creates one undo history entry.
- [ ] **Step 2: Run focused editor tests** and confirm they fail.
- [ ] **Step 3: Implement an atomic draft-application function** that revalidates input before assigning IDs, layout positions, and wire IDs.
- [ ] **Step 4: Run focused editor tests** and confirm invalid drafts leave state unchanged and Undo removes the whole generated circuit.

### Task 4: Connect Chip intent, response, and application flow

**Files:**
- Modify: `src/components/cursos/mascot.tsx`
- Modify: `src/components/playground.tsx`
- Modify: `src/components/playground.css`
- Test: `src/components/cursos/mascot.test.tsx` (use existing test setup if available)

**Interfaces:**
- `Mascot` receives an optional `onApplyCircuitDraft` callback and retains all existing props/actions.
- Circuit-authoring requests call `/api/circuits/draft`; ordinary questions still go through `replyTo`.
- On success, show the explanation and concrete parts/values that were applied; on clarification/error, show the response and do not invoke the callback.

- [ ] **Step 1: Add failing Chip-flow tests** for authoring intent detection, successful application, regular-question fallback, and API failure without state mutation.
- [ ] **Step 2: Run focused Chip-flow tests** and confirm they fail.
- [ ] **Step 3: Implement the authoring branch and concise loading/error states** while preserving the current action buttons and accessibility labels.
- [ ] **Step 4: Run focused Chip-flow tests** and confirm success calls the playground callback exactly once.

### Task 5: Verify integrated behavior and document the MVP boundary

**Files:**
- Modify: `README.md` (briefly document Chip's circuit-authoring prompt and local Ollama prerequisite)
- Verify: `src/app/api/circuits/draft/route.ts`, `src/components/cursos/mascot.tsx`, `src/components/playground.tsx`

- [ ] **Step 1: Exercise the acceptance flow** with “Prendamos un LED”: confirm a 9 V source, 470 Ω resistor, red LED, closed polarity-correct loop, and explanatory Chip response.
- [ ] **Step 2: Confirm Undo and manual editing**: one Undo removes the generated parts and wires; manual edits and the existing identify/error actions still work.
- [ ] **Step 3: Run `npm run lint -- src/app/api/circuits/draft/route.ts src/components/cursos/circuit-draft.ts src/components/cursos/mascot.tsx src/components/playground.tsx`** and resolve any lint errors in changed files.
- [ ] **Step 4: Run `npx tsc --noEmit`** and resolve type errors in changed files.

## Deferred scope

- Modifying a circuit already on the canvas, beyond additive requests that preserve it.
- Asking multi-turn clarifying questions for arbitrary requirements.
- Arduino or ESP32 firmware generation and execution.
- More advanced circuit families beyond parts already represented by the playground catalog.
