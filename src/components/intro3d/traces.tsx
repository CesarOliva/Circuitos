"use client";

import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { TraceDef } from "./layout";

/*
  Pistas luminosas. Todas las pistas de una capa son UNA sola malla (un draw call): cada tubo lleva
  atributos por vértice con su retraso, longitud y semilla, y el shader hace el resto:
    · dibujo progresivo desde el borde (uReveal) con una punta brillante,
    · chispas que viajan hacia el centro (uSparks),
    · un pulso de energía (uPulse) que deja la pista "cargada" a su paso.
  uv.x de TubeGeometry va de 0 a 1 a lo largo de la pista, en longitud de arco.
*/

const vertexShader = /* glsl */ `
  attribute float aDelay;
  attribute float aLen;
  attribute float aSeed;
  attribute float aDim;
  varying float vT;
  varying float vDelay;
  varying float vLen;
  varying float vSeed;
  varying float vDim;
  varying float vDepth;
  void main() {
    vT = uv.x;
    vDelay = aDelay;
    vLen = aLen;
    vSeed = aSeed;
    vDim = aDim;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform float uReveal;
  uniform float uSparks;
  uniform float uPulse;
  uniform float uPulseAmp;
  uniform float uFade;
  uniform vec3 uColor;
  uniform vec3 uHot;
  varying float vT;
  varying float vDelay;
  varying float vLen;
  varying float vSeed;
  varying float vDim;
  varying float vDepth;

  // Cada pista tarda este tramo del avance global en dibujarse completa.
  const float SPAN = 0.55;

  void main() {
    float local = clamp((uReveal - vDelay) / SPAN, 0.0, 1.0);
    if (local <= 0.0 || vT > local) discard;

    // Punta brillante mientras la pista se dibuja
    float toHead = (local - vT) * vLen;
    float head = exp(-toHead * toHead * 5.0) * (1.0 - step(0.999, local));

    // Chispas: guiones cortos y rápidos que corren hacia el centro
    float s = fract(vT * vLen * 0.22 - uTime * (0.6 + vSeed * 0.55) + vSeed * 13.0);
    float spark = smoothstep(0.93, 0.985, s) * (1.0 - smoothstep(0.985, 1.0, s)) * uSparks;

    // Pulso de energía y la estela cargada que deja detrás
    float pd = (vT - uPulse) * vLen;
    float pulse = exp(-pd * pd * 1.4) * uPulseAmp;
    float charged = (1.0 - smoothstep(uPulse - 0.04, uPulse, vT)) * 0.32 * uPulseAmp;

    float glow = 0.15 + head * 2.6 + spark * 2.3 + pulse * 3.4 + charged;
    vec3 col = mix(uColor, uHot, clamp(head + spark * 0.8 + pulse, 0.0, 1.0));
    float haze = 1.0 - smoothstep(10.0, 26.0, vDepth);
    gl_FragColor = vec4(col * glow * vDim * uFade * haze, 1.0);
  }
`;

export type TraceUniforms = {
  uTime: { value: number };
  uReveal: { value: number };
  uSparks: { value: number };
  uPulse: { value: number };
  uPulseAmp: { value: number };
  uFade: { value: number };
  uColor: { value: THREE.Color };
  uHot: { value: THREE.Color };
};

function polylineLength(points: [number, number][]) {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  return length;
}

function buildTraceGeometry(defs: TraceDef[]) {
  const parts = defs.map((def) => {
    const path = new THREE.CurvePath<THREE.Vector3>();
    for (let i = 1; i < def.points.length; i++) {
      const [x0, y0] = def.points[i - 1];
      const [x1, y1] = def.points[i];
      path.add(new THREE.LineCurve3(new THREE.Vector3(x0, y0, def.z), new THREE.Vector3(x1, y1, def.z)));
    }
    const length = polylineLength(def.points);
    const tube = new THREE.TubeGeometry(path, Math.max(8, Math.ceil(length * 10)), def.radius, 5, false);
    const n = tube.attributes.position.count;
    const fill = (value: number) => new THREE.Float32BufferAttribute(new Float32Array(n).fill(value), 1);
    tube.setAttribute("aDelay", fill(def.delay));
    tube.setAttribute("aLen", fill(length));
    tube.setAttribute("aSeed", fill(def.seed));
    tube.setAttribute("aDim", fill(def.dim));
    tube.deleteAttribute("normal"); // el shader no ilumina: menos memoria
    return tube;
  });
  const merged = mergeGeometries(parts, false);
  parts.forEach((geometry) => geometry.dispose());
  return merged;
}

type Props = {
  defs: TraceDef[];
  color: string;
  hot: string;
  /** Capas internas del PCB, bajo el tablero: se pintan justo después de él para verse a través. */
  innerLayer?: boolean;
  /** Lee el estado de la intro en cada cuadro y actualiza los uniforms. */
  drive: (uniforms: TraceUniforms, elapsed: number) => void;
};

export function Traces({ defs, color, hot, drive, innerLayer = false }: Props) {
  const geometry = useMemo(() => buildTraceGeometry(defs), [defs]);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: {
          uTime: { value: 0 },
          uReveal: { value: 0 },
          uSparks: { value: 0 },
          uPulse: { value: -1 },
          uPulseAmp: { value: 0 },
          uFade: { value: 1 },
          uColor: { value: new THREE.Color(color) },
          uHot: { value: new THREE.Color(hot) },
        } satisfies TraceUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    [color, hot],
  );

  // Creados a mano con useMemo: R3F no los libera solo, así que se liberan aquí.
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);

  useFrame(({ clock }) => drive(material.uniforms as unknown as TraceUniforms, clock.elapsedTime));

  return <mesh geometry={geometry} material={material} frustumCulled={false} renderOrder={innerLayer ? -1 : 0} />;
}
