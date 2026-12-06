# Agente: componentes LED Implementation Plan

> **For agentic workers:** Implement this plan task by task; keep the existing route and validator structure.

**Goal:** Make the circuit agent include a requested push button or potentiometer when connecting an LED.

**Architecture:** Route push-button requests through the chat's circuit-intent classifier, extend the deterministic recipes in `/api/circuits/draft`, and teach the shared LED safety validator about the internal paths of the requested components. Keep the existing LED-only response unchanged.

**Tech Stack:** Next.js 16 Route Handler, TypeScript, existing `CircuitDraft` validator.

**Spec:** `docs/superpowers/specs/2026-12-06-agente-componentes-led-design.md`

## Global Constraints

- Keep the change limited to the two LED combinations in the spec.
- Preserve LED current protection with a fixed 470 Ω resistor.
- Do not alter unrelated working-tree changes.

## Review Focus

- LED-only requests still use the existing recipe.
- "Conecta un LED con un pulsador" is classified as a circuit-authoring request and reaches `/api/circuits/draft`.
- A button request includes a push button, initially released, in series with the LED and resistor.
- A potentiometer request includes the potentiometer in series and the fixed resistor remains in series at the minimum setting.
- Safety validation recognizes the conducting path when the push button is pressed and through potentiometer terminals A–W or W–B.

---

### Task 1: Add safe LED recipes and validate their paths

**Files:**
- Modify: `src/app/api/circuits/draft/route.ts`
- Modify: `src/components/cursos/circuit-draft.ts`
- Modify: `src/components/cursos/mascot.tsx`

**Interfaces:**
- Consumes: existing `CircuitRecipe`, `DraftComponent`, and `validateCircuitDraft` interfaces.
- Produces: validated drafts for LED + push button and LED + potentiometer.

- [ ] Add route recognition for `pulsador`/`botón` and `potenciómetro` in LED requests before the generic LED-only recipe returns.
- [ ] Add `pulsadores?` to `isCircuitAuthoringRequest` so button requests reach the draft endpoint.
- [ ] Build the chain in a fixed order: source, requested controls, 470 Ω resistor, LED. Use `push-button` with its released initial state; use potentiometer terminal A as input and W as output, leaving B unused.
- [ ] Extend `areLedsSafe` graph reachability for a pressed `push-button` and for potentiometer internal paths A–W and W–B. Keep the required resistor directly on the LED anode path.
- [ ] Review the resulting drafts against the four cases in Review Focus and inspect the diff to confirm unrelated working-tree files are untouched.
