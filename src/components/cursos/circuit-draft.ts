import { COMPONENT_SPECS, type ComponentKind } from "@/data/componentSpecs";

export type DraftKind = Exclude<ComponentKind, "breadboard">;
export type DraftComponent = {
  id: string;
  kind: DraftKind;
  value?: number;
  on?: boolean;
  position?: number;
  polarity?: "NPN" | "PNP";
};
export type DraftTerminalRef = { componentId: string; terminalId: string };
export type DraftConnection = { from: DraftTerminalRef; to: DraftTerminalRef };
export type CircuitDraft = { components: DraftComponent[]; connections: DraftConnection[] };
export type DraftValidation = { ok: true; draft: CircuitDraft } | { ok: false; error: string };

const kinds = Object.keys(COMPONENT_SPECS).filter((kind): kind is DraftKind => kind !== "breadboard");

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isRef(value: unknown): value is DraftTerminalRef {
  return isRecord(value) && typeof value.componentId === "string" && value.componentId.trim().length > 0
    && typeof value.terminalId === "string" && value.terminalId.trim().length > 0;
}

function isConnection(value: unknown): value is DraftConnection {
  return isRecord(value) && isRef(value.from) && isRef(value.to);
}

function areLedsSafe(draft: CircuitDraft): boolean {
  const leds = draft.components.filter(component => component.kind === "led");
  if (!leds.length) return true;
  // Follow external wires from the positive source pin. The resistor may be in either
  // orientation, but the path must reach the LED anode before its cathode returns to −.
  const adjacency = new Map<string, string[]>();
  const key = (ref: DraftTerminalRef) => `${ref.componentId}:${ref.terminalId}`;
  for (const { from, to } of draft.connections) {
    adjacency.set(key(from), [...(adjacency.get(key(from)) ?? []), key(to)]);
    adjacency.set(key(to), [...(adjacency.get(key(to)) ?? []), key(from)]);
  }
  for (const component of draft.components) {
    // Check the button's possible pressed path even though new drafts start released.
    if ((component.kind === "switch" && component.on) || component.kind === "push-button") {
      const from = key({ componentId: component.id, terminalId: "1" });
      const to = key({ componentId: component.id, terminalId: "2" });
      adjacency.set(from, [...(adjacency.get(from) ?? []), to]);
      adjacency.set(to, [...(adjacency.get(to) ?? []), from]);
    }
    if (component.kind === "potentiometer") {
      for (const [fromTerminal, toTerminal] of [["A", "W"], ["W", "B"]]) {
        const from = key({ componentId: component.id, terminalId: fromTerminal });
        const to = key({ componentId: component.id, terminalId: toTerminal });
        adjacency.set(from, [...(adjacency.get(from) ?? []), to]);
        adjacency.set(to, [...(adjacency.get(to) ?? []), from]);
      }
    }
  }
  const reaches = (from: DraftTerminalRef, to: DraftTerminalRef) => {
    const seen = new Set([key(from)]);
    const queue = [key(from)];
    while (queue.length) {
      const current = queue.shift()!;
      if (current === key(to)) return true;
      for (const next of adjacency.get(current) ?? []) if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
    return false;
  };
  const usedResistors = new Set<string>();
  return leds.every(led => {
    for (const resistor of draft.components.filter(component => component.kind === "resistor" && !usedResistors.has(component.id))) {
      const resistorPinAtAnode = draft.connections.flatMap(({ from, to }) => {
        if (from.componentId === resistor.id && to.componentId === led.id && to.terminalId === "A") return [from.terminalId];
        if (to.componentId === resistor.id && from.componentId === led.id && from.terminalId === "A") return [to.terminalId];
        return [];
      })[0];
      if (!resistorPinAtAnode) continue;
      const otherResistorPin = resistorPinAtAnode === "1" ? "2" : "1";
      const positiveSource = draft.components.filter(component => component.kind === "battery").some(battery =>
        reaches({ componentId: battery.id, terminalId: "+" }, { componentId: resistor.id, terminalId: otherResistorPin })
        && reaches({ componentId: led.id, terminalId: "K" }, { componentId: battery.id, terminalId: "-" }));
      if (positiveSource) {
        usedResistors.add(resistor.id);
        return true;
      }
    }
    return false;
  });
}

export function validateCircuitDraft(value: unknown): DraftValidation {
  if (!isRecord(value) || !Array.isArray(value.components) || !Array.isArray(value.connections)) {
    return { ok: false, error: "El borrador debe incluir componentes y conexiones." };
  }
  if (value.components.length < 1 || value.components.length > 12 || value.connections.length > 24) {
    return { ok: false, error: "El circuito debe tener de 1 a 12 componentes y no más de 24 conexiones." };
  }
  const components: DraftComponent[] = [];
  const ids = new Set<string>();
  for (const item of value.components) {
    if (!isRecord(item) || typeof item.id !== "string" || !item.id.trim() || ids.has(item.id)
      || typeof item.kind !== "string" || !kinds.includes(item.kind as DraftKind)) {
      return { ok: false, error: "Hay un componente con ID o tipo no válido." };
    }
    const kind = item.kind as DraftKind;
    const spec = COMPONENT_SPECS[kind];
    if (item.value !== undefined && (typeof item.value !== "number" || !Number.isFinite(item.value)
      || !spec.valor || item.value < spec.valor.permitido.min || item.value > spec.valor.permitido.max)) {
      return { ok: false, error: `El valor de ${spec.nombre} está fuera del rango permitido.` };
    }
    if (spec.valor && item.value === undefined) {
      return { ok: false, error: `${spec.nombre} necesita un valor.` };
    }
    if (item.on !== undefined && typeof item.on !== "boolean") return { ok: false, error: `El estado de ${spec.nombre} no es válido.` };
    if (item.position !== undefined && (typeof item.position !== "number" || !Number.isFinite(item.position) || item.position < 0 || item.position > 1)) {
      return { ok: false, error: `La posición de ${spec.nombre} debe estar entre 0 y 1.` };
    }
    if (item.polarity !== undefined && item.polarity !== "NPN" && item.polarity !== "PNP") {
      return { ok: false, error: "La polaridad del transistor debe ser NPN o PNP." };
    }
    if (kind === "transistor" && item.polarity === undefined) return { ok: false, error: "El transistor necesita una polaridad NPN o PNP." };
    ids.add(item.id);
    components.push({
      id: item.id, kind,
      ...(typeof item.value === "number" ? { value: item.value } : {}),
      ...(typeof item.on === "boolean" ? { on: item.on } : {}),
      ...(typeof item.position === "number" ? { position: item.position } : {}),
      ...(item.polarity === "NPN" || item.polarity === "PNP" ? { polarity: item.polarity } : {}),
    });
  }
  const connections: DraftConnection[] = [];
  const signatures = new Set<string>();
  for (const item of value.connections) {
    if (!isConnection(item) || item.from.componentId === item.to.componentId) {
      return { ok: false, error: "Hay una conexión no válida o un terminal conectado a sí mismo." };
    }
    for (const ref of [item.from, item.to]) {
      const component = components.find(candidate => candidate.id === ref.componentId);
      if (!component || !COMPONENT_SPECS[component.kind].terminales.includes(ref.terminalId)) {
        return { ok: false, error: `El terminal ${ref.terminalId} no existe en el componente ${ref.componentId}.` };
      }
    }
    const signature = [JSON.stringify(item.from), JSON.stringify(item.to)].sort().join("/");
    if (signatures.has(signature)) return { ok: false, error: "El borrador repite una conexión." };
    signatures.add(signature);
    connections.push({ from: item.from, to: item.to });
  }
  const draft = { components, connections };
  if (components.some(component => component.kind === "led") && !areLedsSafe(draft)) {
    return { ok: false, error: "Conecta el LED con el ánodo hacia la fuente positiva y una resistencia en serie." };
  }
  return { ok: true, draft };
}
