import { validateCircuitDraft, type CircuitDraft, type DraftComponent } from "@/components/cursos/circuit-draft";

export const runtime = "nodejs";

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isLedRequest(text: string) {
  return /\bled\b/i.test(text) && /prend|enciend|ilumin|alumbr|luz/i.test(text);
}

function ledRecipe(): { draft: CircuitDraft; explanation: string } {
  return {
    draft: {
      components: [
        { id: "source", kind: "battery", value: 9 },
        { id: "limit", kind: "resistor", value: 470 },
        { id: "light", kind: "led", value: 2.1 },
      ],
      connections: [
        { from: { componentId: "source", terminalId: "+" }, to: { componentId: "limit", terminalId: "1" } },
        { from: { componentId: "limit", terminalId: "2" }, to: { componentId: "light", terminalId: "A" } },
        { from: { componentId: "light", terminalId: "K" }, to: { componentId: "source", terminalId: "-" } },
      ],
    },
    explanation: "Agregué una batería de 9 V, una resistencia de 470 Ω para limitar la corriente y un LED rojo de 2.1 V. El ánodo va hacia el positivo y el cátodo vuelve al negativo.",
  };
}

function ledWithSwitchRecipe(): { draft: CircuitDraft; explanation: string } {
  const result: { draft: CircuitDraft; explanation: string } = {
    draft: {
      components: [
        { id: "source", kind: "battery", value: 9 },
        { id: "switch", kind: "switch", on: true },
        { id: "limit", kind: "resistor", value: 470 },
        { id: "light", kind: "led", value: 2.1 },
      ],
      connections: [
        { from: { componentId: "source", terminalId: "+" }, to: { componentId: "switch", terminalId: "1" } },
        { from: { componentId: "switch", terminalId: "2" }, to: { componentId: "limit", terminalId: "1" } },
        { from: { componentId: "limit", terminalId: "2" }, to: { componentId: "light", terminalId: "A" } },
        { from: { componentId: "light", terminalId: "K" }, to: { componentId: "source", terminalId: "-" } },
      ],
    },
    explanation: "Agregu\u00e9 una bater\u00eda de 9 V, un switch cerrado, una resistencia de 470 \u03a9 y un LED rojo. El switch permite encenderlo y la resistencia limita la corriente.",
  };
  return result;
}

function resistorSeriesRecipe(): { draft: CircuitDraft; explanation: string } {
  return {
    draft: {
      components: [
        { id: "source", kind: "battery", value: 9 },
        { id: "first", kind: "resistor", value: 470 },
        { id: "second", kind: "resistor", value: 470 },
      ],
      connections: [
        { from: { componentId: "source", terminalId: "+" }, to: { componentId: "first", terminalId: "1" } },
        { from: { componentId: "first", terminalId: "2" }, to: { componentId: "second", terminalId: "1" } },
        { from: { componentId: "second", terminalId: "2" }, to: { componentId: "source", terminalId: "-" } },
      ],
    },
    explanation: "Agregu\u00e9 dos resistencias de 470 \u03a9 en serie con una fuente de 9 V. La resistencia equivalente es 940 \u03a9.",
  };
}

function capacitorPotentiometerRecipe(): { draft: CircuitDraft; explanation: string } {
  return {
    draft: {
      components: [
        { id: "source", kind: "battery", value: 9 },
        { id: "pot", kind: "potentiometer", value: 10, position: 0.5 },
        { id: "capacitor", kind: "capacitor", value: 100 },
      ],
      connections: [
        { from: { componentId: "source", terminalId: "+" }, to: { componentId: "pot", terminalId: "A" } },
        { from: { componentId: "pot", terminalId: "B" }, to: { componentId: "source", terminalId: "-" } },
        { from: { componentId: "pot", terminalId: "W" }, to: { componentId: "capacitor", terminalId: "1" } },
        { from: { componentId: "capacitor", terminalId: "2" }, to: { componentId: "source", terminalId: "-" } },
      ],
    },
    explanation: "Conecté el potenciómetro de 10 kΩ como divisor entre +9 V y negativo. El cursor W va a un capacitor de 100 µF, cuyo otro terminal también va al negativo. En DC estable el capacitor se comporta como circuito abierto.",
  };
}

function simpleSeriesRecipe(text: string): { draft: CircuitDraft; explanation: string } | null {
  if (/paralel/i.test(text)) return null;
  const led = /\bleds?\b/i.test(text);
  const switchPart = /\b(?:switch|interruptor)\b/i.test(text);
  const buzzer = /\bbuzzer(?:s)?\b/i.test(text);
  const motor = /\bmotores?\b/i.test(text);
  const button = /\b(?:pulsadores?|botones?)\b/i.test(text);
  const diode = /\bdiodos?\b/i.test(text);
  const resistorMentioned = /\b(?:resistencias?|resistor(?:es)?|resistors?)\b/i.test(text);
  if (!led && !switchPart && !button && !buzzer && !motor && !diode && !resistorMentioned) return null;

  const quantity = text.match(/\b(?:dos|2|tres|3|cuatro|4)\s+(?:resistencias?|resistor(?:es)?|resistors?)\b/i)?.[0];
  const resistorCount = quantity ? (/(?:dos|2)/i.test(quantity) ? 2 : /(?:tres|3)/i.test(quantity) ? 3 : 4) : resistorMentioned || led || diode ? 1 : 0;
  const sourceValue = buzzer ? 5 : motor ? 6 : 9;
  const components: DraftComponent[] = [{ id: "source", kind: "battery", value: sourceValue }];
  const chain: DraftComponent[] = [];
  if (switchPart) chain.push({ id: "switch", kind: "switch", on: true });
  if (button) chain.push({ id: "button", kind: "push-button", on: true });
  for (let index = 0; index < Math.max(resistorCount, led ? 1 : 0); index++) {
    chain.push({ id: `resistor-${index + 1}`, kind: "resistor", value: 470 });
  }
  if (led) chain.push({ id: "led", kind: "led", value: 2.1 });
  if (diode) chain.push({ id: "diode", kind: "diode", value: 0.7 });
  if (buzzer) chain.push({ id: "buzzer", kind: "active-buzzer", value: 5 });
  if (motor) chain.push({ id: "motor", kind: "dc-motor", value: 6 });
  if (!chain.length) return null;
  components.push(...chain);

  const pair = (component: DraftComponent): [string, string] => {
    if (component.kind === "led" || component.kind === "diode") return ["A", "K"];
    if (component.kind === "active-buzzer" || component.kind === "dc-motor") return ["+", "-"];
    return ["1", "2"];
  };
  const connections: CircuitDraft["connections"] = [];
  let previous = { componentId: "source", terminalId: "+" };
  for (const component of chain) {
    const [input, output] = pair(component);
    connections.push({ from: previous, to: { componentId: component.id, terminalId: input } });
    previous = { componentId: component.id, terminalId: output };
  }
  connections.push({ from: previous, to: { componentId: "source", terminalId: "-" } });
  const description = chain.map(component => component.kind === "switch" ? "switch cerrado"
    : component.kind === "push-button" ? "pulsador presionado"
    : component.kind === "resistor" ? "resistencia de 470 Ω"
      : component.kind === "led" ? "LED rojo"
      : component.kind === "diode" ? "diodo"
        : component.kind === "active-buzzer" ? "buzzer de 5 V" : "motor DC de 6 V").join(", ");
  return {
    draft: { components, connections },
    explanation: `Armé un circuito en serie con una fuente de ${sourceValue} V y ${description}.`,
  };
}

export async function POST(request: Request) {
  const bodyText = await request.text();
  if (new TextEncoder().encode(bodyText).byteLength > 16 * 1024) {
    return Response.json({ error: "La solicitud es demasiado grande para crear un circuito." }, { status: 413 });
  }

  let body: unknown;
  try {
    body = JSON.parse(bodyText);
  } catch {
    return Response.json({ error: "La solicitud debe ser JSON válido." }, { status: 400 });
  }
  if (!isRecord(body) || typeof body.request !== "string" || !body.request.trim()) {
    return Response.json({ error: "Escribe qué circuito quieres armar." }, { status: 400 });
  }
  const userRequest = body.request.trim().slice(0, 2000);
  const namesPart = /\b(?:bater[ií]as?|pilas?|fuentes?|leds?|resistencias?|resistores?|resistor|switch(?:es)?|interruptores?|pulsadores?|botones?|diodos?|capacitor(?:es)?|inductores?|potenci[oó]metros?|fotorresistencias?|sensores?|motores?|buzzers?|transistores?|microchips?|arduino|esp32)\b/i.test(userRequest);
  if (/\b(?:circuitos?|componentes?|partes)\b/i.test(userRequest) && !namesPart) {
    return Response.json({ error: "Dime qué componentes quieres conectar o qué debe hacer el circuito; si lo sabes, indica si van en serie o en paralelo." }, { status: 422 });
  }
  if (isLedRequest(userRequest)) {
    const result = /\b(?:switch|interruptor)\b/i.test(userRequest) ? ledWithSwitchRecipe() : ledRecipe();
    const checked = validateCircuitDraft(result.draft);
    return checked.ok ? Response.json({ ...result, draft: checked.draft }) : Response.json({ error: checked.error }, { status: 422 });
  }
  if (/\b(?:dos|2)\s+(?:resistencias?|resistores?)\b/i.test(userRequest) && /\bserie\b/i.test(userRequest)) {
    const result = resistorSeriesRecipe();
    const checked = validateCircuitDraft(result.draft);
    return checked.ok ? Response.json({ ...result, draft: checked.draft }) : Response.json({ error: checked.error }, { status: 422 });
  }
  if (/\bcapacitor(?:es)?\b/i.test(userRequest) && /\bpotenci[oó]metros?\b/i.test(userRequest)) {
    const result = capacitorPotentiometerRecipe();
    const checked = validateCircuitDraft(result.draft);
    return checked.ok ? Response.json({ ...result, draft: checked.draft }) : Response.json({ error: checked.error }, { status: 422 });
  }
  const simpleRecipe = simpleSeriesRecipe(userRequest);
  if (simpleRecipe) {
    const checked = validateCircuitDraft(simpleRecipe.draft);
    return checked.ok ? Response.json({ ...simpleRecipe, draft: checked.draft }) : Response.json({ error: checked.error }, { status: 422 });
  }

  return Response.json({ error: "Por ahora puedo armar circuitos sencillos en serie. Indica los componentes que quieres usar; para otras topologías, dime exactamente cómo conectarlas." }, { status: 422 });

}
