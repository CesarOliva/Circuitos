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

// Circuito de demostración del hero: protoboard alimentada por una fuente de 9 V, un interruptor,
// dos resistencias en ramas paralelas y dos LEDs encendidos.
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
      type: "switch",
      id: "S1",
      className: "Switch",
      terminals: [{ id: "1", text: "1" }, { id: "2", text: "2" }],
      properties: { closed: true },
    },
    ...(() => {
      const [x, y] = atHole(4, "d", PLAYGROUND_PIN_POSITIONS.switch[0]);
      return { x, y, seated: true };
    })(),
  },
  {
    spec: {
      type: "resistor",
      id: "R1",
      className: "Resistor",
      terminals: [{ id: "1", text: "1" }, { id: "2", text: "2" }],
      properties: { resistance: 330, tolerance: 5 },
    },
    ...(() => {
      const [x, y] = atHole(9, "d", PLAYGROUND_PIN_POSITIONS.resistor[0]);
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
      const [x, y] = atHole(16, "d", PLAYGROUND_PIN_POSITIONS.led[0]);
      return { x, y, seated: true, glow: "#38bdf8" };
    })(),
  },
  {
    spec: {
      type: "resistor",
      id: "R2",
      className: "Resistor",
      terminals: [{ id: "1", text: "1" }, { id: "2", text: "2" }],
      properties: { resistance: 470, tolerance: 5 },
    },
    ...(() => {
      const [x, y] = atHole(20, "g", PLAYGROUND_PIN_POSITIONS.resistor[0]);
      return { x, y, seated: true };
    })(),
  },
  {
    spec: {
      type: "led",
      id: "LED2",
      className: "LED",
      terminals: [{ id: "A", text: "A" }, { id: "K", text: "K" }],
      properties: { color: "red", forwardVoltage: 2.0 },
    },
    ...(() => {
      const [x, y] = atHole(26, "g", PLAYGROUND_PIN_POSITIONS.led[0]);
      return { x, y, seated: true, glow: "#ff4d5a" };
    })(),
  },
];

const DEMO_WIRES: DemoWire[] = [
  { from: ["V1", "+"], to: ["PB1", "top+2"], color: "#e5484d" },
  { from: ["V1", "-"], to: ["PB1", "top-2"], color: "#1f8fff" },
  { from: ["PB1", "top+4"], to: ["PB1", "a4"], color: "#e5484d" },
  { from: ["PB1", "e5"], to: ["PB1", "e9"], color: "#f2c230" },
  { from: ["PB1", "c12"], to: ["PB1", "c16"], color: "#ff8a3d" },
  { from: ["PB1", "a17"], to: ["PB1", "top-17"], color: "#1f8fff" },
  { from: ["PB1", "top+20"], to: ["PB1", "j20"], color: "#e5484d" },
  { from: ["PB1", "f23"], to: ["PB1", "f26"], color: "#33c27a" },
  { from: ["PB1", "j27"], to: ["PB1", "top-27"], color: "#1f8fff" },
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
      const pins = part.seated ? PLAYGROUND_PIN_POSITIONS[part.spec.type] : undefined;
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
        const light = new THREE.PointLight(part.glow, 65, 85, 1);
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
