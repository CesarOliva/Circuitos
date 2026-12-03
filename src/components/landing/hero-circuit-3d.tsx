"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { PLAYGROUND_PIN_POSITIONS, bbX, bbY } from "@/components/breadboard";
import { BOARD_T, CY, STANDOFF_H, TABLE_SCALE } from "@/components/simulador/layout";
import { BREADBOARD_HEIGHT, buildBreadboard } from "@/components/simulador3d/breadboard";
import { buildModel, type Built, type ModelSpec, type Palette } from "@/components/simulador3d/model";
import { isDarkTheme, watchTheme } from "@/components/simulador3d/theme";

const SCALE = TABLE_SCALE;
const FLOOR = -BOARD_T - STANDOFF_H;
const AZIMUTH = (58 * Math.PI) / 180;
const ELEVATION = (38 * Math.PI) / 180;
const IDLE_MS = 3200;
// Holgura alrededor del circuito, para que nada toque el borde del lienzo.
const FIT_MARGIN = 1.04;
// Tamaño en pantalla del circuito: a esta distancia (en radios del circuito) y con un lienzo de este alto
// se ve del tamaño que tiene en la portada.
const DISTANCE_PER_RADIUS = 2.28;
const REFERENCE_HEIGHT = 460;
// Ángulo mínimo desde la vertical: limita cuánto se puede subir la cámara y, con él, cuánto alto debe tener el lienzo.
const MIN_POLAR = THREE.MathUtils.degToRad(46);
// Cuánto más abajo que el centro del circuito está el punto alrededor del que gira la cámara.
const TARGET_DROP = 24;

const paletteNow = (): Palette =>
  isDarkTheme()
    ? { dark: true, ink: "#c9d3e6", faint: "#3a4a66", accent: "#1f8fff" }
    : { dark: false, ink: "#1c2a44", faint: "#8294b4", accent: "#1f8fff" };

interface DemoPart {
  spec: ModelSpec;
  x: number;
  y: number;
  seated?: boolean;
  pins?: Array<[number, number]>;
  glow?: string;
}

interface DemoWire {
  from: [string, string];
  to: [string, string];
  color: string;
}

const atHole = (col: number, row: string, pin: [number, number]): [number, number] => [
  bbX(col) - pin[0],
  bbY(row) - pin[1],
];

const DIP16_TERMINALS = [
  ...["1", "2", "3", "4", "5", "6", "7", "8"].map((id) => ({ id, text: id })),
  ...["16", "15", "14", "13", "12", "11", "10", "9"].map((id) => ({ id, text: id })),
];

// Pines de un DIP-16 montado sobre el canal central (filas e y f, 8 columnas consecutivas desde startCol).
const dip16Pins = (startCol: number, originX: number, originY: number): Array<[number, number]> => [
  ...Array.from({ length: 8 }, (_, i): [number, number] => [bbX(startCol + i) - originX, bbY("e") - originY]),
  ...Array.from({ length: 8 }, (_, i): [number, number] => [bbX(startCol + 7 - i) - originX, bbY("f") - originY]),
];

// Circuito de demostración del hero: protoboard alimentada por una batería de 9 V con puentes entre rieles,
// etapa de entrada (pulsador + LDR), chip DIP-16 central con capacitor electrolítico y diodo, y etapa de salida
// con transistor BJT y tres LEDs encendidos.
const DEMO_PARTS: DemoPart[] = [
  {
    spec: { type: "breadboard", id: "PB1", className: "Breadboard", terminals: [], properties: {} },
    x: 0,
    y: 0,
  },
  {
    spec: {
      type: "dc-voltage-source",
      id: "V1",
      className: "DCVoltageSource",
      terminals: [{ id: "+", text: "+" }, { id: "-", text: "-" }],
      properties: { voltage: 9 },
    },
    x: -295,
    y: -10,
  },
  {
    spec: {
      type: "push-button",
      id: "S1",
      className: "PushButton",
      terminals: [{ id: "1", text: "1" }, { id: "2", text: "2" }],
      properties: { pressed: false },
    },
    ...(() => {
      const [x, y] = atHole(3, "d", PLAYGROUND_PIN_POSITIONS["push-button"][0]);
      return { x, y, seated: true };
    })(),
  },
  {
    spec: {
      type: "resistor",
      id: "R1",
      className: "Resistor",
      terminals: [{ id: "1", text: "1" }, { id: "2", text: "2" }],
      properties: { resistance: 10000, tolerance: 5 },
    },
    ...(() => {
      const [x, y] = atHole(5, "b", PLAYGROUND_PIN_POSITIONS.resistor[0]);
      return { x, y, seated: true };
    })(),
  },
  {
    spec: {
      type: "diode",
      id: "D1",
      className: "Diode",
      terminals: [{ id: "A", text: "A" }, { id: "K", text: "K" }],
      properties: { forwardVoltage: 0.7 },
    },
    ...(() => {
      const [x, y] = atHole(9, "c", PLAYGROUND_PIN_POSITIONS.diode[0]);
      return { x, y, seated: true };
    })(),
  },
  {
    spec: {
      type: "ldr",
      id: "LDR1",
      className: "LDR",
      terminals: [{ id: "1", text: "1" }, { id: "2", text: "2" }],
      properties: { illuminance: 300 },
    },
    ...(() => {
      const [x, y] = atHole(3, "f", PLAYGROUND_PIN_POSITIONS.ldr[0]);
      return { x, y, seated: true };
    })(),
  },
  {
    spec: {
      type: "resistor",
      id: "R2",
      className: "Resistor",
      terminals: [{ id: "1", text: "1" }, { id: "2", text: "2" }],
      properties: { resistance: 4700, tolerance: 5 },
    },
    ...(() => {
      const [x, y] = atHole(4, "i", PLAYGROUND_PIN_POSITIONS.resistor[0]);
      return { x, y, seated: true };
    })(),
  },
  {
    spec: {
      type: "microchip",
      id: "U1",
      className: "Microchip",
      terminals: DIP16_TERMINALS,
      properties: {},
    },
    ...(() => {
      const x = (bbX(12) + bbX(19)) / 2;
      const y = 12;
      return { x, y, seated: true, pins: dip16Pins(12, x, y) };
    })(),
  },
  {
    spec: {
      type: "capacitor",
      id: "C1",
      className: "Capacitor",
      terminals: [{ id: "+", text: "+" }, { id: "-", text: "-" }],
      properties: { capacitance: 0.0001, polarized: true },
    },
    ...(() => {
      const [x, y] = atHole(14, "b", PLAYGROUND_PIN_POSITIONS.capacitor[0]);
      return { x, y, seated: true };
    })(),
  },
  {
    spec: {
      type: "resistor",
      id: "R3",
      className: "Resistor",
      terminals: [{ id: "1", text: "1" }, { id: "2", text: "2" }],
      properties: { resistance: 220, tolerance: 5 },
    },
    ...(() => {
      const [x, y] = atHole(18, "c", PLAYGROUND_PIN_POSITIONS.resistor[0]);
      return { x, y, seated: true };
    })(),
  },
  {
    spec: {
      type: "led",
      id: "LED1",
      className: "LED",
      terminals: [{ id: "A", text: "A" }, { id: "K", text: "K" }],
      properties: { color: "blue", forwardVoltage: 3.1 },
    },
    ...(() => {
      const [x, y] = atHole(21, "b", PLAYGROUND_PIN_POSITIONS.led[0]);
      return { x, y, seated: true, glow: "#0a84ff" };
    })(),
  },
  {
    spec: {
      type: "resistor",
      id: "R4",
      className: "Resistor",
      terminals: [{ id: "1", text: "1" }, { id: "2", text: "2" }],
      properties: { resistance: 330, tolerance: 5 },
    },
    ...(() => {
      const [x, y] = atHole(24, "d", PLAYGROUND_PIN_POSITIONS.resistor[0]);
      return { x, y, seated: true };
    })(),
  },
  {
    spec: {
      type: "led",
      id: "LED2",
      className: "LED",
      terminals: [{ id: "A", text: "A" }, { id: "K", text: "K" }],
      properties: { color: "green", forwardVoltage: 2.2 },
    },
    ...(() => {
      const [x, y] = atHole(27, "b", PLAYGROUND_PIN_POSITIONS.led[0]);
      return { x, y, seated: true, glow: "#10d96b" };
    })(),
  },
  {
    spec: {
      type: "resistor",
      id: "R5",
      className: "Resistor",
      terminals: [{ id: "1", text: "1" }, { id: "2", text: "2" }],
      properties: { resistance: 1000, tolerance: 5 },
    },
    ...(() => {
      const [x, y] = atHole(17, "i", PLAYGROUND_PIN_POSITIONS.resistor[0]);
      return { x, y, seated: true };
    })(),
  },
  {
    spec: {
      type: "transistor-bjt",
      id: "Q1",
      className: "TransistorBJT",
      terminals: [{ id: "B", text: "B" }, { id: "C", text: "C" }, { id: "E", text: "E" }],
      properties: { polarity: "npn", beta: 100 },
    },
    ...(() => {
      const [x, y] = atHole(20, "g", PLAYGROUND_PIN_POSITIONS["transistor-bjt"][0]);
      return { x, y, seated: true };
    })(),
  },
  {
    spec: {
      type: "resistor",
      id: "R6",
      className: "Resistor",
      terminals: [{ id: "1", text: "1" }, { id: "2", text: "2" }],
      properties: { resistance: 470, tolerance: 5 },
    },
    ...(() => {
      const [x, y] = atHole(24, "i", PLAYGROUND_PIN_POSITIONS.resistor[0]);
      return { x, y, seated: true };
    })(),
  },
  {
    spec: {
      type: "led",
      id: "LED3",
      className: "LED",
      terminals: [{ id: "A", text: "A" }, { id: "K", text: "K" }],
      properties: { color: "red", forwardVoltage: 2.0 },
    },
    ...(() => {
      const [x, y] = atHole(27, "g", PLAYGROUND_PIN_POSITIONS.led[0]);
      return { x, y, seated: true, glow: "#ff2438" };
    })(),
  },
];

const DEMO_WIRES: DemoWire[] = [
  // Alimentación desde la batería de 9 V y puentes entre rieles superior e inferior
  { from: ["V1", "+"], to: ["PB1", "top+2"], color: "#e5484d" },
  { from: ["V1", "-"], to: ["PB1", "top-2"], color: "#1f8fff" },
  { from: ["PB1", "top+30"], to: ["PB1", "bottom+30"], color: "#e5484d" },
  { from: ["PB1", "top-29"], to: ["PB1", "bottom-29"], color: "#1f8fff" },
  // Entrada superior: pulsador táctil + pull-down + diodo hacia pin 1 del chip
  { from: ["PB1", "top+3"], to: ["PB1", "a3"], color: "#e5484d" },
  { from: ["PB1", "a8"], to: ["PB1", "top-8"], color: "#1f8fff" },
  { from: ["PB1", "e5"], to: ["PB1", "e9"], color: "#f2c230" },
  // Alimentación y capacitor de desacoplo del chip DIP-16
  { from: ["PB1", "top+14"], to: ["PB1", "a14"], color: "#e5484d" },
  { from: ["PB1", "a15"], to: ["PB1", "top-15"], color: "#1f8fff" },
  // Entrada inferior: divisor con fotorresistencia (LDR) hacia entrada del chip
  { from: ["PB1", "bottom+3"], to: ["PB1", "j3"], color: "#e5484d" },
  { from: ["PB1", "j7"], to: ["PB1", "bottom-7"], color: "#1f8fff" },
  { from: ["PB1", "h4"], to: ["PB1", "h13"], color: "#ff8a3d" },
  // Salidas superiores: dos LEDs con sus resistencias
  { from: ["PB1", "a22"], to: ["PB1", "top-22"], color: "#1f8fff" },
  { from: ["PB1", "c17"], to: ["PB1", "b24"], color: "#33c27a" },
  { from: ["PB1", "a28"], to: ["PB1", "top-28"], color: "#1f8fff" },
  // Salida inferior: resistencia de base directo desde f17 a Q1 (col 20) y colector al tercer LED
  { from: ["PB1", "j22"], to: ["PB1", "bottom-22"], color: "#1f8fff" },
  { from: ["PB1", "bottom+24"], to: ["PB1", "j24"], color: "#e5484d" },
  { from: ["PB1", "f28"], to: ["PB1", "f21"], color: "#f2c230" },
];

class HeroStage {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(28, 4 / 3, 1, 4000);
  private controls: OrbitControls;
  private disposables: Array<{ dispose(): void }> = [];
  private builtModels: Built[] = [];
  private raf = 0;
  private idle = 0;
  private dirty = 1;
  private center = new THREE.Vector3();
  private radius = 1;
  private reach = 1;
  private rise = 1;
  private still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(private host: HTMLElement) {
    const palette = paletteNow();
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = palette.dark ? 1.14 : 1.1;
    host.appendChild(this.renderer.domElement);

    this.scene.add(
      new THREE.HemisphereLight(
        palette.dark ? "#dfe9ff" : "#ffffff",
        palette.dark ? "#10141c" : "#b9b7b0",
        1.35,
      ),
    );
    const sun = new THREE.DirectionalLight("#ffffff", 2.4);
    sun.position.set(-140, 340, 180);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -320;
    sun.shadow.camera.right = 320;
    sun.shadow.camera.top = 320;
    sun.shadow.camera.bottom = -320;
    sun.shadow.camera.far = 1000;
    sun.shadow.bias = -0.0004;
    sun.shadow.radius = 4;
    this.scene.add(sun);

    const fill = new THREE.DirectionalLight("#7cc0ff", 0.65);
    fill.position.set(200, 120, 140);
    this.scene.add(fill);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(2400, 2400),
      new THREE.ShadowMaterial({ opacity: palette.dark ? 0.42 : 0.16 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = FLOOR - 0.01;
    ground.receiveShadow = true;
    this.disposables.push(ground.geometry, ground.material);
    this.scene.add(ground);

    const placed = new Map<string, { group: THREE.Group; built: Built }>();
    const box = new THREE.Box3();

    for (const part of DEMO_PARTS) {
      const pins = part.pins ?? (part.seated ? PLAYGROUND_PIN_POSITIONS[part.spec.type] : undefined);
      const built =
        part.spec.type === "breadboard"
          ? buildBreadboard(palette, SCALE)
          : buildModel(part.spec, palette, "loose", {}, pins);
      this.builtModels.push(built);
      for (const child of built.root.children) if (child.userData.ground) child.visible = false;

      const group = new THREE.Group();
      group.add(built.root);
      const { min, max } = built.extent;
      const lift = FLOOR + (part.seated ? BREADBOARD_HEIGHT : 0) - min.z;
      group.position.set(part.x * SCALE, lift, part.y * SCALE);

      if (part.glow) {
        built.root.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial && obj.material.transparent) {
            obj.material.emissive.set(part.glow!);
            obj.material.emissiveIntensity = 2.8;
          }
        });
        const light = new THREE.PointLight(part.glow, 52, 78, 1);
        light.position.set(0, CY, 12);
        built.root.add(light);
        this.disposables.push(light);
      }

      this.scene.add(group);
      placed.set(part.spec.id, { group, built });
      box.expandByPoint(new THREE.Vector3(group.position.x + min.x, FLOOR, group.position.z + min.y));
      box.expandByPoint(new THREE.Vector3(group.position.x + max.x, FLOOR + max.z - min.z, group.position.z + max.y));
    }

    const socket = ([id, term]: [string, string]) => {
      const item = placed.get(id);
      const end = item?.built.ends.get(term);
      if (!item || !end) return null;
      const exit = item.built.exit;
      return {
        at: new THREE.Vector3(end.x, end.z, end.y).add(item.group.position),
        out: exit ? new THREE.Vector3(exit.x, exit.z, exit.y) : new THREE.Vector3(0, 4, 7),
        upright: Boolean(exit),
      };
    };

    for (const wire of DEMO_WIRES) {
      const from = socket(wire.from);
      const to = socket(wire.to);
      if (!from || !to) continue;
      const [a, b] = [from.at, to.at];
      const lift =
        from.upright && to.upright
          ? new THREE.Vector3(0, 2.5 + a.distanceTo(b) * 0.14, 0)
          : new THREE.Vector3(0, 22 + a.distanceTo(b) * 0.2, 10);
      const a1 = a.clone().add(from.out);
      const b1 = b.clone().add(to.out);
      const path = new THREE.CurvePath<THREE.Vector3>();
      path.add(new THREE.LineCurve3(a, a1));
      path.add(new THREE.CubicBezierCurve3(a1, a1.clone().add(lift), b1.clone().add(lift), b1));
      path.add(new THREE.LineCurve3(b1, b));
      const mat = new THREE.MeshStandardMaterial({
        color: wire.color,
        roughness: 0.45,
        emissive: wire.color,
        emissiveIntensity: 0.35,
      });
      const geom = new THREE.TubeGeometry(path, 28, 1.1, 6, false);
      const mesh = new THREE.Mesh(geom, mat);
      mesh.castShadow = true;
      this.disposables.push(geom, mat);
      this.scene.add(mesh);
    }

    const sphere = box.getBoundingSphere(new THREE.Sphere());
    this.center.copy(sphere.center);
    this.radius = sphere.radius;
    // El circuito gira sobre su eje vertical: su alcance horizontal es el radio del contorno en planta
    // y el alto es el de la caja, sin importar el ángulo.
    const size = box.getSize(new THREE.Vector3());
    this.reach = Math.hypot(size.x, size.z) / 2;
    this.rise = size.y;
    const dir = new THREE.Vector3(
      Math.cos(ELEVATION) * Math.cos(AZIMUTH),
      Math.sin(ELEVATION),
      Math.cos(ELEVATION) * Math.sin(AZIMUTH),
    );
    this.camera.position.copy(this.center).addScaledVector(dir, this.radius * 3);
    this.camera.lookAt(this.center);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(this.center);
    // La cámara gira alrededor de un punto un poco más bajo que el centro del circuito: con la cámara alta,
    // la parte cercana de la protoboard baja más de lo que sube la lejana, y así queda centrada en el lienzo.
    this.controls.target.y -= TARGET_DROP;
    this.controls.enablePan = false;
    this.controls.enableZoom = false;
    this.controls.enableDamping = !this.still;
    this.controls.dampingFactor = 0.08;
    this.controls.minPolarAngle = MIN_POLAR;
    this.controls.maxPolarAngle = THREE.MathUtils.degToRad(78);
    this.controls.autoRotate = !this.still;
    this.controls.autoRotateSpeed = 0.75;
    this.controls.addEventListener("change", () => (this.dirty = Math.max(this.dirty, 1)));
    this.controls.addEventListener("start", () => {
      this.controls.autoRotate = false;
      window.clearTimeout(this.idle);
    });
    this.controls.addEventListener("end", () => {
      window.clearTimeout(this.idle);
      if (!this.still) {
        this.idle = window.setTimeout(() => {
          this.controls.autoRotate = true;
          this.run();
        }, IDLE_MS);
      }
    });
    this.controls.update();

    this.resize();
    this.run();
  }

  resize() {
    const width = this.host.clientWidth;
    const height = this.host.clientHeight;
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    // El tamaño del circuito en pantalla es fijo: la cámara se aleja en proporción al alto del lienzo,
    // así que un lienzo más grande lo deja igual de grande y con más espacio alrededor.
    // Si el lienzo es demasiado chico para que el circuito quepa entero al girar, se aleja lo justo.
    const vertical = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const horizontal = Math.atan(Math.tan(vertical) * this.camera.aspect);
    const maxElevation = Math.PI / 2 - MIN_POLAR;
    const needV = this.reach * Math.sin(maxElevation) + this.rise * Math.cos(maxElevation);
    const fit = Math.max(needV / Math.sin(vertical), this.reach / Math.sin(horizontal)) * FIT_MARGIN;
    const distance = Math.max(this.radius * DISTANCE_PER_RADIUS * (height / REFERENCE_HEIGHT), fit);
    const direction = this.camera.position.clone().sub(this.controls.target).normalize();
    this.camera.position.copy(this.controls.target).addScaledVector(direction, distance);
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.dirty = 1;
    this.run();
  }

  private run() {
    if (this.raf) return;
    const step = () => {
      const moving = this.controls.update();
      if (moving || this.dirty > 0) {
        this.renderer.render(this.scene, this.camera);
        this.dirty = Math.max(0, this.dirty - 1);
      }
      this.raf = moving || this.dirty > 0 ? requestAnimationFrame(step) : 0;
    };
    this.raf = requestAnimationFrame(step);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    window.clearTimeout(this.idle);
    this.controls.dispose();
    for (const built of this.builtModels) built.dispose();
    for (const item of this.disposables) item.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}

export default function HeroCircuit3D() {
  const hostRef = useRef<HTMLDivElement>(null);
  const [dark, setDark] = useState(() => (typeof document === "undefined" ? true : isDarkTheme()));

  useEffect(() => watchTheme(() => setDark(isDarkTheme())), []);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    let stage: HeroStage | null = null;
    try {
      stage = new HeroStage(el);
    } catch {
      return;
    }
    const ro = new ResizeObserver(() => stage?.resize());
    ro.observe(el);
    return () => {
      ro.disconnect();
      stage?.destroy();
    };
  }, [dark]);

  return (
    <div className="hero-stage-wrap">
      <div
        ref={hostRef}
        className="hero-stage-canvas"
        role="img"
        aria-label="Circuito 3D en protoboard girando. Arrastra para rotarlo."
      />
    </div>
  );
}
