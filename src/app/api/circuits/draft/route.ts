import { validateCircuitDraft, type CircuitDraft, type DraftComponent } from "@/components/cursos/circuit-draft";

export const runtime = "nodejs";

type CircuitRecipe = { draft: CircuitDraft; explanation: string };

const motorMention = /\bmotor(?:es)?\b/i;
const transistorMention = /\b(?:transistor(?:es)?|npn|pnp|mosfet)\b/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isLedRequest(text: string) {
  return /\bled\b/i.test(text) && /prend|enciend|ilumin|alumbr|luz/i.test(text);
}

function draftResponse(recipe: CircuitRecipe) {
  const checked = validateCircuitDraft(recipe.draft);
  return checked.ok
    ? Response.json({ ...recipe, draft: checked.draft })
    : Response.json({ error: checked.error }, { status: 422 });
}

function addResistor(text: string): Response | null {
  const command = text.normalize("NFKC").match(/^\s*(?:agreg\w*|añad\w*|pon\w*)\s+(?:(?:un|una)\s+)?(?:resistencia|resistor)\b\s*(.*?)[.!]?$/i);
  if (!command) return null;

  const detail = command[1].trim()
    .replace(/(?:^|,?\s+)por favor$/i, "")
    .replace(/(?:^|\s+)(?:al|en el)\s+(?:simulador|playground|circuito)$/i, "");
  const rating = detail.match(/^(?:de\s+)?([+-]?\d+(?:[.,]\d+)?)\s*([kKM]\s*[Ωω]|\p{L}*)$/u);
  if (detail && !rating) return null;

  const [, amount, unit = "Ω"] = rating ?? [];
  const ohms = /^(?:Ω|ohm(?:io)?s?)$/i;
  const kiloOhms = /^(?:k\s*Ω|k(?:ilo)?ohm(?:io)?s?)$/i;
  const megaOhms = /^(?:MΩ|Mohms?|megaohm(?:io)?s?)$/;
  const multiplier = ohms.test(unit) ? 1 : kiloOhms.test(unit) ? 1000 : megaOhms.test(unit) ? 1_000_000 : null;
  if (multiplier === null) {
    const error = /^(?:v|voltios?)$/i.test(unit)
      ? `¿Quisiste decir ${amount} Ω? El valor de una resistencia se indica en ohmios.`
      : "Indica el valor de la resistencia en ohmios, por ejemplo, 220 Ω.";
    return Response.json({ error }, { status: 422 });
  }
  const value = amount === undefined ? 470 : Number(amount.replace(",", ".")) * multiplier;
  return draftResponse({
    draft: { components: [{ id: "resistor", kind: "resistor", value }], connections: [] },
    explanation: "La resistencia quedó lista para conectar.",
  });
}

function transistorMotorRecipe(voltage: number): CircuitRecipe {
  const baseResistance = Math.max(1, Math.ceil((voltage - 6) / 6)) * 1000;
  return {
    draft: {
      components: [
        { id: "source", kind: "battery", value: voltage },
        { id: "motor", kind: "dc-motor", value: voltage },
        { id: "transistor", kind: "transistor", polarity: "NPN", value: 100 },
        { id: "control", kind: "switch", on: true },
        { id: "base", kind: "resistor", value: baseResistance },
        { id: "flyback", kind: "diode", value: 0.7 },
      ],
      connections: [
        { from: { componentId: "source", terminalId: "+" }, to: { componentId: "motor", terminalId: "+" } },
        { from: { componentId: "motor", terminalId: "-" }, to: { componentId: "transistor", terminalId: "C" } },
        { from: { componentId: "transistor", terminalId: "E" }, to: { componentId: "source", terminalId: "-" } },
        { from: { componentId: "source", terminalId: "+" }, to: { componentId: "control", terminalId: "1" } },
        { from: { componentId: "control", terminalId: "2" }, to: { componentId: "base", terminalId: "1" } },
        { from: { componentId: "base", terminalId: "2" }, to: { componentId: "transistor", terminalId: "B" } },
        { from: { componentId: "flyback", terminalId: "K" }, to: { componentId: "motor", terminalId: "+" } },
        { from: { componentId: "flyback", terminalId: "A" }, to: { componentId: "motor", terminalId: "-" } },
      ],
    },
    explanation: `Conecté el motor DC y la fuente de ${voltage} V con un transistor NPN. El interruptor controla la base a través de una resistencia de ${baseResistance / 1000} kΩ y queda cerrado para la primera simulación. El diodo de rueda libre va en paralelo con el motor, con el cátodo al positivo.`,
  };
}

function ledRecipe(): CircuitRecipe {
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

function ledWithSwitchRecipe(): CircuitRecipe {
  const result: CircuitRecipe = {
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

function resistorSeriesRecipe(): CircuitRecipe {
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

function capacitorPotentiometerRecipe(): CircuitRecipe {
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

function simpleSeriesRecipe(text: string): CircuitRecipe | null {
  if (/paralel/i.test(text)) return null;
  const led = /\bleds?\b/i.test(text);
  const switchPart = /\b(?:switch|interruptor)\b/i.test(text);
  const buzzer = /\bbuzzer(?:s)?\b/i.test(text);
  const motor = motorMention.test(text);
  const button = /\b(?:pulsador(?:es)?|botones?)\b/i.test(text);
  const potentiometer = /\bpotenci[oó]metros?\b/i.test(text);
  const diode = /\bdiodos?\b/i.test(text);
  const resistorMentioned = /\b(?:resistencias?|resistor(?:es)?|resistors?)\b/i.test(text);
  if (!led && !switchPart && !button && !buzzer && !motor && !diode && !resistorMentioned) return null;

  const quantity = text.match(/\b(?:dos|2|tres|3|cuatro|4)\s+(?:resistencias?|resistor(?:es)?|resistors?)\b/i)?.[0];
  const resistorCount = quantity ? (/(?:dos|2)/i.test(quantity) ? 2 : /(?:tres|3)/i.test(quantity) ? 3 : 4) : resistorMentioned || led || diode ? 1 : 0;
  const sourceValue = buzzer ? 5 : motor ? 6 : 9;
  const components: DraftComponent[] = [{ id: "source", kind: "battery", value: sourceValue }];
  const chain: DraftComponent[] = [];
  if (switchPart) chain.push({ id: "switch", kind: "switch", on: true });
  if (button) chain.push({ id: "button", kind: "push-button", on: false });
  if (potentiometer) chain.push({ id: "potentiometer", kind: "potentiometer", value: 10, position: 0.5 });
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
    if (component.kind === "potentiometer") return ["A", "W"];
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
    : component.kind === "push-button" ? "pulsador suelto"
    : component.kind === "potentiometer" ? "potenciómetro de 10 kΩ"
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
  const resistorResponse = addResistor(userRequest);
  if (resistorResponse) return resistorResponse;

  if (transistorMention.test(userRequest)) {
    if (!motorMention.test(userRequest) || /\b(?:pnp|mosfet|arduino|esp32|pwm|sensores?|ldr|leds?|buzzers?|pulsador(?:es)?|bot[oó]n|botones|puente\s+h|motores)\b/i.test(userRequest)) {
      return Response.json({ error: "Puedo montar un motor DC con un transistor NPN, una fuente y un interruptor. La configuración que pediste requiere otro montaje." }, { status: 422 });
    }
    const voltages = new Set(Array.from(
      userRequest.matchAll(/(-?\d+(?:[.,]\d+)?)\s*(?:v|voltios?)\b/gi),
      ([, value]) => Number(value.replace(",", ".")),
    ));
    const [voltage = 6] = voltages;
    if (voltages.size > 1 || voltage < 5 || voltage > 24) {
      return Response.json({ error: "Indica un solo voltaje entre 5 y 24 V para la fuente y el motor." }, { status: 422 });
    }
    return draftResponse(transistorMotorRecipe(voltage));
  }
  const namesPart = /\b(?:bater[ií]as?|pilas?|fuentes?|leds?|resistencias?|resistores?|resistor|switch(?:es)?|interruptores?|pulsador(?:es)?|botones?|diodos?|capacitor(?:es)?|inductores?|potenci[oó]metros?|fotorresistencias?|sensores?|motor(?:es)?|buzzers?|microchips?|arduino|esp32)\b/i.test(userRequest);
  if (/\b(?:circuitos?|componentes?|partes)\b/i.test(userRequest) && !namesPart) {
    return Response.json({ error: "Dime qué componentes quieres conectar o qué debe hacer el circuito; si lo sabes, indica si van en serie o en paralelo." }, { status: 422 });
  }
  if (isLedRequest(userRequest)) {
    if (/\b(?:pulsador(?:es)?|botones?|potenci[oó]metros?)\b/i.test(userRequest)) {
      const controlledLed = simpleSeriesRecipe(userRequest);
      if (controlledLed) return draftResponse(controlledLed);
    }
    return draftResponse(/\b(?:switch|interruptor)\b/i.test(userRequest) ? ledWithSwitchRecipe() : ledRecipe());
  }
  if (/\b(?:dos|2)\s+(?:resistencias?|resistores?)\b/i.test(userRequest) && /\bserie\b/i.test(userRequest)) {
    return draftResponse(resistorSeriesRecipe());
  }
  if (/\bcapacitor(?:es)?\b/i.test(userRequest) && /\bpotenci[oó]metros?\b/i.test(userRequest)) {
    return draftResponse(capacitorPotentiometerRecipe());
  }
  const simpleRecipe = simpleSeriesRecipe(userRequest);
  if (simpleRecipe) return draftResponse(simpleRecipe);

  return Response.json({ error: "Puedo armar circuitos sencillos en serie, un motor DC controlado por un transistor NPN o un divisor con potenciómetro y capacitor. Dime qué componentes quieres usar y qué debe hacer el circuito." }, { status: 422 });

}
