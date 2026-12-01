"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { CHIP_HALF, PARTS, type P2, type Via } from "./layout";
import type { IntroState, PartKey } from "./timeline";

/*
  Componentes 3D procedurales (sin modelos externos que descargar): resistencias de película de
  carbono con su código de colores, LED de 5 mm con cúpula y pestaña, un chip con pines y un "die"
  que simula procesamiento (la IA que reconoce componentes) y los pads de las vías.

  Cada pieza aparece con su valor de S.parts y, al converger, viaja al centro encogiéndose.
*/

const BAND_COLORS = {
  black: "#121212",
  brown: "#6b3a1e",
  red: "#c4261f",
  orange: "#e66b16",
  green: "#1f8a3a",
  gold: "#c9a24a",
} as const;

const METAL = new THREE.MeshStandardMaterial({ color: "#c3ccd8", metalness: 1, roughness: 0.28 });
const COPPER = new THREE.MeshStandardMaterial({ color: "#b98543", metalness: 1, roughness: 0.4, emissive: "#3a2208", emissiveIntensity: 0.2 });

/** Cilindro delgado entre dos puntos: patas y alambres. */
function Wire({ from, to, radius = 0.014 }: { from: THREE.Vector3Tuple; to: THREE.Vector3Tuple; radius?: number }) {
  const { position, quaternion, length } = useMemo(() => {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const dir = b.clone().sub(a);
    return {
      position: a.clone().add(b).multiplyScalar(0.5),
      quaternion: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()),
      length: dir.length(),
    };
  }, [from, to]);
  return (
    <mesh position={position} quaternion={quaternion} material={METAL}>
      <cylinderGeometry args={[radius, radius, length, 8]} />
    </mesh>
  );
}

/** Aparición, caída suave y convergencia al centro. */
function usePartMotion(state: React.RefObject<IntroState>, key: PartKey, home: P2) {
  const group = useRef<THREE.Group>(null);
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const S = state.current;
    const appear = S.parts[key];
    const converge = S.converge;
    const keep = 1 - converge;
    // Se encoge en vez de ocultarse: así sus shaders se compilan en el primer cuadro y no a mitad de la intro.
    g.scale.setScalar(Math.max(0.0001, appear * keep));
    g.position.set(home[0] * keep, home[1] * keep, (1 - Math.min(appear, 1)) * 0.7 + converge * 0.4);
    g.rotation.z = converge * 1.1;
  });
  return group;
}

export function Resistor({ state, part }: { state: React.RefObject<IntroState>; part: "r1" | "r2" }) {
  const def = PARTS[part];
  const home: P2 = [(def.a[0] + def.b[0]) / 2, (def.a[1] + def.b[1]) / 2];
  const half = Math.abs(def.a[0] - def.b[0]) / 2;
  const group = usePartMotion(state, part, home);
  const body = useMemo(
    () => new THREE.MeshPhysicalMaterial({ color: "#d8c3a0", roughness: 0.5, clearcoat: 0.5, clearcoatRoughness: 0.35 }),
    [],
  );
  useEffect(() => () => body.dispose(), [body]);
  // Las bandas leen de izquierda a derecha desde el lado del chip; la de tolerancia queda separada.
  const towardChip = Math.sign(-home[0]);
  const bandX = [0.11, 0.05, -0.01, -0.12].map((x) => x * towardChip);

  return (
    <group ref={group}>
      <group position={[0, 0, 0.2]}>
        <mesh rotation={[0, 0, Math.PI / 2]} material={body}>
          <capsuleGeometry args={[0.095, 0.3, 6, 18]} />
        </mesh>
        {def.bands.map((band, i) => (
          <mesh key={i} position={[bandX[i], 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.099, 0.099, 0.032, 22]} />
            <meshStandardMaterial
              color={BAND_COLORS[band]}
              roughness={band === "gold" ? 0.3 : 0.6}
              metalness={band === "gold" ? 0.9 : 0}
            />
          </mesh>
        ))}
      </group>
      <Wire from={[-half, 0, 0]} to={[-half, 0, 0.2]} />
      <Wire from={[half, 0, 0]} to={[half, 0, 0.2]} />
      <Wire from={[-half, 0, 0.2]} to={[-0.2, 0, 0.2]} />
      <Wire from={[half, 0, 0.2]} to={[0.2, 0, 0.2]} />
    </group>
  );
}

export function Led({ state, part }: { state: React.RefObject<IntroState>; part: "led1" | "led2" }) {
  const def = PARTS[part];
  const home: P2 = [(def.anode[0] + def.cathode[0]) / 2, def.anode[1]];
  const legX = (def.anode[0] - def.cathode[0]) / 2; // ánodo (pata larga) hacia fuera
  const group = usePartMotion(state, part, home);
  const light = useRef<THREE.PointLight>(null);
  const dome = useRef<THREE.Mesh>(null);
  const lens = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: def.color,
        emissive: def.color,
        emissiveIntensity: 0,
        roughness: 0.12,
        metalness: 0,
        transparent: true,
        opacity: 0.88,
        toneMapped: false,
      }),
    [def.color],
  );
  useEffect(() => () => lens.dispose(), [lens]);

  useFrame(() => {
    const S = state.current;
    const keep = 1 - S.converge;
    const on = S.leds * keep;
    const material = dome.current?.material as THREE.MeshStandardMaterial | undefined;
    if (material) material.emissiveIntensity = 0.15 + on * 1.7; // compartido por las tres piezas del LED
    if (light.current) {
      light.current.intensity = on * 3.2;
      light.current.position.set(home[0] * keep, home[1] * keep, 0.45);
    }
  });

  // La luz vive fuera del grupo y existe desde el inicio (a intensidad 0): si el número de luces
  // visibles cambiara, three.js recompilaría todos los materiales a mitad de la animación.
  return (
    <>
    <pointLight ref={light} color={def.color} position={[home[0], home[1], 0.45]} intensity={0} distance={3.2} decay={2} />
    <group ref={group}>
      <Wire from={[legX, 0, 0]} to={[legX * 0.4, 0, 0.26]} />
      <Wire from={[-legX, 0, 0]} to={[-legX * 0.4, 0, 0.26]} />
      <group position={[0, 0, 0.26]} rotation={[Math.PI / 2, 0, 0]}>
        <mesh position={[0, 0.016, 0]} material={lens}>
          <cylinderGeometry args={[0.138, 0.138, 0.032, 28]} />
        </mesh>
        <mesh position={[0, 0.16, 0]} material={lens}>
          <cylinderGeometry args={[0.12, 0.12, 0.26, 28, 1, true]} />
        </mesh>
        <mesh ref={dome} position={[0, 0.29, 0]} material={lens}>
          <sphereGeometry args={[0.12, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2]} />
        </mesh>
      </group>
    </group>
    </>
  );
}

const dieVertex = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
// Rejilla de celdas que parpadean: un núcleo "procesando".
const dieFragment = /* glsl */ `
  uniform float uTime;
  uniform float uPower;
  uniform vec3 uColor;
  varying vec2 vUv;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main() {
    vec2 g = vUv * 8.0;
    vec2 cell = floor(g);
    vec2 f = fract(g);
    float box = step(0.14, f.x) * step(f.x, 0.86) * step(0.14, f.y) * step(f.y, 0.86);
    float blink = step(0.55, fract(hash(cell) + uTime * (0.8 + hash(cell + 3.1) * 2.2)));
    float edge = 1.0 - smoothstep(0.0, 0.08, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));
    float lum = (box * (0.25 + blink * 0.75) + edge * 0.8) * uPower;
    gl_FragColor = vec4(uColor * lum, 1.0);
  }
`;

export function Chip({ state, accent }: { state: React.RefObject<IntroState>; accent: string }) {
  const group = usePartMotion(state, "chip", [0, 0]);
  const dieMesh = useRef<THREE.Mesh>(null);
  const pins = useMemo(() => {
    const list: { p: THREE.Vector3Tuple; r: number }[] = [];
    const offsets = [-0.375, -0.225, -0.075, 0.075, 0.225, 0.375];
    for (const o of offsets) {
      list.push({ p: [o, CHIP_HALF + 0.035, 0.05], r: 0 });
      list.push({ p: [o, -CHIP_HALF - 0.035, 0.05], r: 0 });
      list.push({ p: [CHIP_HALF + 0.035, o, 0.05], r: Math.PI / 2 });
      list.push({ p: [-CHIP_HALF - 0.035, o, 0.05], r: Math.PI / 2 });
    }
    return list;
  }, []);
  const die = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: dieVertex,
        fragmentShader: dieFragment,
        uniforms: { uTime: { value: 0 }, uPower: { value: 0 }, uColor: { value: new THREE.Color(accent) } },
        toneMapped: false,
      }),
    [accent],
  );
  useEffect(() => () => die.dispose(), [die]);

  useFrame(({ clock }) => {
    const S = state.current;
    const material = dieMesh.current?.material as THREE.ShaderMaterial | undefined;
    if (!material) return;
    material.uniforms.uTime.value = clock.elapsedTime;
    material.uniforms.uPower.value = 0.35 + S.core * 2.4 + S.leds * 0.5;
  });

  return (
    <group ref={group}>
      <mesh position={[0, 0, 0.1]}>
        <boxGeometry args={[CHIP_HALF * 2, CHIP_HALF * 2, 0.16]} />
        <meshStandardMaterial color="#0c111b" roughness={0.42} metalness={0.35} />
      </mesh>
      <mesh ref={dieMesh} position={[0, 0, 0.181]} material={die}>
        <planeGeometry args={[0.6, 0.6]} />
      </mesh>
      {/* marca del pin 1 */}
      <mesh position={[-0.4, 0.4, 0.181]}>
        <circleGeometry args={[0.035, 16]} />
        <meshStandardMaterial color="#26324a" roughness={0.6} />
      </mesh>
      {pins.map(({ p, r }, i) => (
        <mesh key={i} position={p} rotation={[0, 0, r]} material={METAL}>
          <boxGeometry args={[0.07, 0.1, 0.03]} />
        </mesh>
      ))}
    </group>
  );
}

/** Pads de las vías: un InstancedMesh (un draw call) que brilla cuando su pista llega. */
export function Vias({ vias, state }: { vias: Via[]; state: React.RefObject<IntroState> }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => new THREE.CylinderGeometry(0.06, 0.06, 0.02, 18).rotateX(Math.PI / 2), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  useLayoutEffect(() => {
    if (!mesh.current) return;
    vias.forEach((via, i) => {
      dummy.position.set(via.position[0], via.position[1], 0.005);
      dummy.updateMatrix();
      mesh.current!.setMatrixAt(i, dummy.matrix);
    });
    mesh.current.instanceMatrix.needsUpdate = true;
  }, [vias, dummy]);

  useFrame(() => {
    const S = state.current;
    if (!mesh.current) return;
    const keep = 1 - S.converge;
    mesh.current.scale.setScalar(S.reveal > 0.5 ? Math.max(0.0001, keep) : 0.0001);
    (mesh.current.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.2 + S.pulseAmp * 0.5;
  });

  return <instancedMesh ref={mesh} args={[geometry, COPPER, vias.length]} />;
}
