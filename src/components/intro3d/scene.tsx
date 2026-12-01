"use client";

import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Billboard, Environment, Lightformer } from "@react-three/drei";
import { Bloom, DepthOfField, EffectComposer, Noise, ToneMapping, Vignette } from "@react-three/postprocessing";
import { BlendFunction, ToneMappingMode, type BloomEffect, type DepthOfFieldEffect } from "postprocessing";
import * as THREE from "three";
import { buildDepthTraces, buildOuterTraces, innerTraceDefs } from "./layout";
import { Chip, Led, Resistor, Vias } from "./parts";
import { Traces, type TraceUniforms } from "./traces";
import type { IntroState } from "./timeline";

export const INTRO_BG = "#05070c"; // = --background del sitio: el final empata con la página
const ACCENT = "#1f8fff";
const ACCENT_HOT = "#cfeaff";

export type Quality = "high" | "low";

type SceneProps = {
  state: React.RefObject<IntroState>;
  /** Pone la línea de tiempo en el instante actual; se llama al inicio de cada cuadro. */
  sync: () => void;
  /** Se llama una vez, cuando la escena ya pintó sus primeros cuadros, con la duración media de un cuadro (ms). */
  onReady: (frameMs: number) => void;
  quality: Quality;
};

// ── Cámara: un solo recorrido continuo, de un plano picado lejano al frente del logo ───────
const CAMERA_PATH = new THREE.CatmullRomCurve3([
  new THREE.Vector3(2.4, -10.5, 12.5),
  new THREE.Vector3(1.3, -6.6, 9.2),
  new THREE.Vector3(0.35, -2.8, 6.4),
  new THREE.Vector3(0, -0.35, 5.2),
]);

/** Media anchura del circuito central (del LED izquierdo al derecho, con margen). */
const CIRCUIT_HALF_WIDTH = 3.3;
const PATH_END_DISTANCE = CAMERA_PATH.points[CAMERA_PATH.points.length - 1].length();

function CameraRig({ state, sync }: Pick<SceneProps, "state" | "sync">) {
  const target = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, size }) => {
    sync(); // primero: todo lo demás en este cuadro lee el estado ya actualizado
    const S = state.current;
    const cam = camera as THREE.PerspectiveCamera;
    const aspect = size.width / size.height;

    // En vertical se abre el lente y, si aún no cabe, la cámara se aleja: el circuito completo
    // (los dos LED) siempre entra a lo ancho al final del acercamiento.
    const fov = aspect < 1 ? 50 : 35;
    if (cam.fov !== fov) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    const tanHalfH = Math.tan(THREE.MathUtils.degToRad(fov / 2)) * aspect;
    const fit = Math.max(1, CIRCUIT_HALF_WIDTH / tanHalfH / PATH_END_DISTANCE);
    const t = Math.min(1, Math.max(0, S.cam));

    CAMERA_PATH.getPoint(t, cam.position);
    cam.position.multiplyScalar(1 + (fit - 1) * t); // el plano general inicial ya es amplio
    cam.lookAt(target);
    cam.rotateZ((1 - t) * 0.14); // ligero alabeo que se endereza al llegar
  }, -1);
  return null;
}

function Board({ state }: Pick<SceneProps, "state">) {
  const material = useRef<THREE.MeshStandardMaterial>(null);
  useFrame(() => {
    if (material.current) material.current.opacity = state.current.bg * state.current.fade;
  });
  return (
    // Bajo las pistas con holgura (antes 0.02 → las tapaba por falta de precisión de profundidad) y pintado primero.
    <mesh position={[0, 0, -0.12]} renderOrder={-2}>
      <planeGeometry args={[60, 60]} />
      {/* Sin escribir profundidad: las capas internas (debajo) se ven a través; las piezas sí lo tapan */}
      <meshStandardMaterial ref={material} color="#070c16" roughness={0.78} metalness={0.25} transparent opacity={0} depthWrite={false} />
    </mesh>
  );
}

// ── Polvo en suspensión: partículas suaves repartidas en profundidad (paralaje y bokeh) ──────
const dustVertex = /* glsl */ `
  attribute float aSize;
  attribute float aSpeed;
  uniform float uTime;
  uniform float uPixelRatio;
  varying float vAlpha;
  void main() {
    vec3 p = position;
    p.z = mod(p.z + uTime * aSpeed + 6.0, 12.0) - 6.0;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = aSize * uPixelRatio * (14.0 / -mv.z);
    vAlpha = smoothstep(26.0, 6.0, -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;
const dustFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(uColor * a * a * vAlpha * uOpacity, 1.0);
  }
`;

function Dust({ state, count }: Pick<SceneProps, "state"> & { count: number }) {
  const { geometry, material } = useMemo(() => {
    const rand = (seed: number) => {
      const x = Math.sin(seed * 12.9898) * 43758.5453;
      return x - Math.floor(x);
    };
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const speeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (rand(i + 1) - 0.5) * 26;
      positions[i * 3 + 1] = (rand(i + 101) - 0.5) * 18;
      positions[i * 3 + 2] = (rand(i + 201) - 0.5) * 12;
      sizes[i] = 1.5 + rand(i + 301) * 4.5;
      speeds[i] = 0.25 + rand(i + 401) * 0.9;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    g.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    g.setAttribute("aSpeed", new THREE.BufferAttribute(speeds, 1));
    const m = new THREE.ShaderMaterial({
      vertexShader: dustVertex,
      fragmentShader: dustFragment,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: 1 },
        uColor: { value: new THREE.Color(ACCENT) },
        uOpacity: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    return { geometry: g, material: m };
  }, [count]);
  useEffect(() => () => {
    geometry.dispose();
    material.dispose();
  }, [geometry, material]);

  const points = useRef<THREE.Points>(null);
  useFrame(({ clock, gl }) => {
    const S = state.current;
    const u = (points.current?.material as THREE.ShaderMaterial | undefined)?.uniforms;
    if (!u) return;
    u.uTime.value = clock.elapsedTime;
    u.uPixelRatio.value = gl.getPixelRatio();
    u.uOpacity.value = S.bg * (0.55 + S.converge * 0.6) * S.fade;
  });
  return <points ref={points} geometry={geometry} material={material} frustumCulled={false} />;
}

// ── Núcleo de luz (plano con degradado radial, aditivo) ─────────────────
const glowVertex = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const coreFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uPower;
  varying vec2 vUv;
  void main() {
    float d = length(vUv - 0.5) * 2.0;
    float glow = exp(-d * d * 7.0) + exp(-d * 14.0) * 1.5;
    gl_FragColor = vec4(uColor * glow * uPower, 1.0);
  }
`;
function additive(fragmentShader: string, uniforms: Record<string, THREE.IUniform>) {
  return new THREE.ShaderMaterial({
    vertexShader: glowVertex,
    fragmentShader,
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
}

function EnergyCore({ state }: Pick<SceneProps, "state">) {
  const mesh = useRef<THREE.Mesh>(null);
  const material = useMemo(
    () => additive(coreFragment, { uColor: { value: new THREE.Color(ACCENT_HOT) }, uPower: { value: 0 } }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);
  useFrame(() => {
    const m = mesh.current;
    if (!m) return;
    const S = state.current;
    const power = S.core * S.core;
    (m.material as THREE.ShaderMaterial).uniforms.uPower.value = power * 2.6 * S.fade;
    m.scale.setScalar(0.4 + power * 3.2);
  });
  return (
    <Billboard position={[0, 0, 0.35]}>
      <mesh ref={mesh} material={material} renderOrder={10}>
        <planeGeometry args={[1, 1]} />
      </mesh>
    </Billboard>
  );
}

function Circuit({ state, quality }: Pick<SceneProps, "state" | "quality">) {
  const outer = useMemo(() => buildOuterTraces(quality === "high" ? 34 : 24), [quality]);
  const depth = useMemo(() => buildDepthTraces(quality === "high" ? 22 : 12), [quality]);
  const inner = useMemo(() => innerTraceDefs(), []);
  const group = useRef<THREE.Group>(null);

  useFrame(() => {
    const S = state.current;
    if (!group.current) return;
    // Convergencia: el tablero entero se recoge hacia el centro y gira un poco.
    const c = S.converge;
    group.current.scale.setScalar(Math.max(0.0001, 1 - c * 0.92));
    group.current.rotation.z = c * c * 0.9;
  });

  const outerDrive = (u: TraceUniforms, time: number) => {
    const S = state.current;
    u.uTime.value = time;
    u.uReveal.value = S.reveal;
    u.uSparks.value = S.sparks;
    u.uPulse.value = S.pulse;
    u.uPulseAmp.value = S.pulseAmp;
    u.uFade.value = (1 - S.converge * 0.6) * S.fade;
  };
  const innerDrive = (u: TraceUniforms, time: number) => {
    const S = state.current;
    u.uTime.value = time;
    u.uReveal.value = S.connect;
    u.uSparks.value = S.sparks * 0.5;
    u.uPulse.value = S.current;
    u.uPulseAmp.value = S.current > -0.1 ? 0.55 : 0;
    u.uFade.value = (1 - S.converge) * S.fade;
  };

  return (
    <group ref={group}>
      <Traces defs={depth} color={ACCENT} hot={ACCENT_HOT} drive={outerDrive} innerLayer />
      <Traces defs={outer.traces} color={ACCENT} hot={ACCENT_HOT} drive={outerDrive} />
      <Traces defs={inner} color={ACCENT} hot="#ffffff" drive={innerDrive} />
      <Vias vias={outer.vias} state={state} />
    </group>
  );
}

function Effects({ state, quality }: Pick<SceneProps, "state" | "quality">) {
  const bloom = useRef<BloomEffect>(null);
  const dof = useRef<DepthOfFieldEffect>(null);
  const camera = useThree((s) => s.camera);
  useFrame(() => {
    if (bloom.current) bloom.current.intensity = state.current.bloom;
    // Enfoque siempre en el centro del circuito: el primer plano y el fondo se desenfocan un poco.
    if (dof.current) dof.current.cocMaterial.focusDistance = camera.position.length();
  });
  return (
    // Orden: desenfoque → bloom (en HDR) → tone mapping a [0, 1] → viñeta y grano sobre la imagen final.
    <EffectComposer multisampling={quality === "high" ? 4 : 0} enableNormalPass={false}>
      {quality === "high" ? <DepthOfField ref={dof} focusDistance={10} focusRange={4.5} bokehScale={2.2} /> : <></>}
      <Bloom ref={bloom} mipmapBlur luminanceThreshold={0.3} luminanceSmoothing={0.25} radius={0.72} intensity={0.9} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette offset={0.28} darkness={0.78} />
      <Noise premultiply blendFunction={BlendFunction.SOFT_LIGHT} opacity={0.14} />
    </EffectComposer>
  );
}

/**
 * Avisa cuando la escena ya pintó (shaders compilados) y mide cuánto tarda un cuadro normal:
 * los dos primeros cuadros incluyen la compilación, así que se promedian el 3.º y el 4.º.
 */
function ReadySignal({ onReady }: Pick<SceneProps, "onReady">) {
  const frames = useRef(0);
  const mark = useRef(0);
  const sent = useRef(false);
  useFrame(() => {
    if (sent.current) return;
    frames.current++;
    if (frames.current === 2) mark.current = performance.now();
    if (frames.current === 4) {
      sent.current = true;
      onReady((performance.now() - mark.current) / 2);
    }
  });
  return null;
}

export default function IntroScene({ state, sync, onReady, quality }: SceneProps) {
  return (
    <Canvas
      dpr={quality === "high" ? [1, 1.75] : [1, 1.25]}
      gl={{ antialias: false, alpha: false, stencil: false, powerPreference: "high-performance" }}
      camera={{ fov: 35, near: 0.5, far: 60, position: [2.4, -10.5, 12.5] }}
      onCreated={({ scene }) => {
        scene.background = new THREE.Color(INTRO_BG);
        scene.fog = new THREE.Fog(INTRO_BG, 9, 28);
      }}
    >
      <CameraRig state={state} sync={sync} />

      {/* Luz: llave fría arriba, contra cian detrás, relleno muy bajo; el entorno sólo da reflejos al metal */}
      <ambientLight intensity={0.08} />
      <directionalLight position={[-4, 6, 8]} intensity={1.1} color="#dfe9ff" />
      <directionalLight position={[5, -3, -4]} intensity={0.9} color="#3fb6ff" />
      <Environment resolution={64} frames={1}>
        <Lightformer form="rect" intensity={2.2} position={[0, 5, 6]} scale={[10, 2, 1]} color="#bcd7ff" />
        <Lightformer form="rect" intensity={1.4} position={[-6, -2, 3]} scale={[3, 8, 1]} color="#1f8fff" />
        <Lightformer form="ring" intensity={1} position={[6, 2, 4]} scale={3} color="#ffffff" />
      </Environment>

      <Board state={state} />
      <Circuit state={state} quality={quality} />
      <Chip state={state} accent={ACCENT} />
      <Resistor state={state} part="r1" />
      <Resistor state={state} part="r2" />
      <Led state={state} part="led1" />
      <Led state={state} part="led2" />
      <EnergyCore state={state} />
      <Dust state={state} count={quality === "high" ? 260 : 120} />

      <Effects state={state} quality={quality} />
      <ReadySignal onReady={onReady} />
    </Canvas>
  );
}
