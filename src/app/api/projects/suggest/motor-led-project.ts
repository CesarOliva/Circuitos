import type { DraftConnection, DraftTerminalRef } from "@/components/cursos/circuit-draft";

const terminalPairs: Record<string, readonly [string, string]> = {
  battery: ["+", "-"],
  "dc-motor": ["+", "-"],
  led: ["A", "K"],
  diode: ["A", "K"],
  resistor: ["1", "2"],
  switch: ["1", "2"],
  "push-button": ["1", "2"],
};

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" ? value as Record<string, unknown> : undefined;
}

function terminalKey({ componentId, terminalId }: DraftTerminalRef) {
  return JSON.stringify([componentId, terminalId]);
}

function componentKind(part: Record<string, unknown>) {
  if (typeof part.kind === "string") return part.kind;
  if (typeof part.name !== "string") return "";
  const name = part.name.trim();
  if (/^motor dc$/i.test(name)) return "dc-motor";
  if (/^led(?:\s|$)/i.test(name)) return "led";
  if (/^(?:bater[ií]a(?: dc)?|fuente dc)$/i.test(name)) return "battery";
  if (/^resistencia$/i.test(name)) return "resistor";
  return "";
}

export function describeMotorLedProject(
  components: unknown[],
  connections: DraftConnection[],
  simulation: unknown,
  approximateImport: boolean,
) {
  const parts = components.flatMap((component) => {
    const part = asRecord(component);
    if (!part || typeof part.id !== "string") return [];
    const { id, on } = part;
    const kind = componentKind(part);
    const pair = terminalPairs[kind];
    return Array.isArray(pair)
      ? [{ id, kind, pins: pair.map(terminalId => terminalKey({ componentId: id, terminalId })), on }]
      : [];
  });
  const leds = parts.filter(part => part.kind === "led");
  const motors = parts.filter(part => part.kind === "dc-motor");
  if (!leds.length || !motors.length) return null;

  const sources = parts.filter(part => part.kind === "battery");
  const wires = new Map<string, string[]>();
  for (const { from, to } of connections) {
    const a = terminalKey(from);
    const b = terminalKey(to);
    wires.set(a, [...(wires.get(a) ?? []), b]);
    wires.set(b, [...(wires.get(b) ?? []), a]);
  }

  // Treat all terminals joined by wires as one electrical node.
  const nodes = new Map<string, string>();
  for (const start of wires.keys()) {
    if (nodes.has(start)) continue;
    const queue = [start];
    nodes.set(start, start);
    for (const pin of queue) {
      for (const neighbor of wires.get(pin) ?? []) {
        if (nodes.has(neighbor)) continue;
        nodes.set(neighbor, start);
        queue.push(neighbor);
      }
    }
  }
  const node = (pin: string) => nodes.get(pin) ?? pin;

  function reversedByWiring(partId: string, positive: string, negative: string) {
    if (sources.length !== 1) return false;
    const [high, low] = sources[0].pins.map(node);
    if (high === low) return false;

    // Trace the wiring through simple loads without assuming that a diode conducts.
    function reachesOnly(start: string, target: string) {
      const queue = [node(start)];
      const seen = new Set(queue);
      for (const current of queue) {
        if (current === high || current === low) continue;
        for (const part of parts) {
          if (part.id === partId || part.kind === "battery") continue;
          if ((part.kind === "switch" || part.kind === "push-button") && part.on !== true) continue;
          const [a, b] = part.pins.map(node);
          const next = current === a ? b : current === b ? a : undefined;
          if (next === undefined || seen.has(next)) continue;
          seen.add(next);
          queue.push(next);
        }
      }
      return seen.has(target) && !(target === high ? seen.has(low) : seen.has(high));
    }
    return reachesOnly(positive, low) && reachesOnly(negative, high);
  }

  const measured = asRecord(simulation);
  const reversedReadings = new Set(
    measured?.success === true && Array.isArray(measured.readings)
      ? measured.readings.flatMap(value => {
        const reading = asRecord(value);
        return reading && typeof reading.voltage === "number" && reading.voltage < -0.001 ? [reading.componentId] : [];
      })
      : [],
  );
  const failures: string[] = [];
  for (const { id, pins: [anode, cathode] } of leds) {
    if (reversedReadings.has(id) || reversedByWiring(id, anode, cathode)) {
      failures.push(`El LED ${id} está polarizado en inversa. Lleva el ánodo (A) hacia el positivo de la fuente a través de una resistencia y el cátodo (K) hacia el negativo.`);
    }
  }
  for (const { id, pins: [positive, negative] } of motors) {
    if (reversedReadings.has(id) || reversedByWiring(id, positive, negative)) {
      failures.push(`El motor ${id} tiene los terminales invertidos respecto a la fuente. Eso invierte su sentido de giro si circula corriente.`);
    }
  }
  if (sources.length === 0 && parts.length === components.length) {
    failures.push("No hay una fuente DC en el montaje. Añade una fuente y un camino de retorno a su terminal negativo.");
  }
  if (!failures.length && parts.length !== components.length) return null;
  if (measured?.success === false) {
    const observation = Array.isArray(measured.observations)
      ? measured.observations.find((value): value is string => typeof value === "string" && value.trim().length > 0)
      : undefined;
    if (observation) failures.push(`La simulación reportó: ${observation}`);
  }
  if (!failures.length) {
    failures.push("Comprueba que haya un camino de ida y retorno a la fuente y una resistencia en serie con el LED.");
  }

  const reason = [
    `El montaje incluye un motor DC (${motors.map(({ id }) => id).join(", ")}) y un LED (${leds.map(({ id }) => id).join(", ")}).`,
    approximateImport ? "El cableado importado es aproximado. Confirma los pines en el simulador." : "",
    measured?.success === false ? "La simulación no se completó correctamente." : "",
    ...failures.slice(0, 2),
  ].filter(Boolean).join(" ");
  return { name: "Montaje con motor DC y LED", reason, likely_failures: failures.slice(0, 4) };
}
