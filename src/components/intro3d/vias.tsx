"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { Via } from "./layout";
import type { IntroState } from "./timeline";

/*
  Pads de cobre donde terminan las pistas: un InstancedMesh (un draw call). Aparecen a mitad del
  dibujo de las pistas y brillan con el pulso de energía. Se encogen en vez de ocultarse para que su shader
  se compile en el primer cuadro y no a mitad de la animación.
*/

type Props = {
  vias: Via[];
  state: React.RefObject<IntroState>;
  radius?: number;
};

export function Vias({ vias, state, radius = 0.06 }: Props) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => new THREE.CylinderGeometry(radius, radius, 0.02, 18).rotateX(Math.PI / 2), [radius]);
  const material = useMemo(
    () => new THREE.MeshStandardMaterial({ color: "#b98543", metalness: 1, roughness: 0.4, emissive: "#3a2208", emissiveIntensity: 0.2 }),
    [],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);

  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const dummy = new THREE.Object3D();
    vias.forEach((via, i) => {
      dummy.position.set(via.position[0], via.position[1], 0.005);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  }, [vias]);

  useFrame(() => {
    const m = mesh.current;
    if (!m) return;
    const S = state.current;
    const shown = S.reveal > 0.5; // a mitad del dibujo de las pistas
    // La convergencia la hace el grupo de pistas que las contiene: aquí sólo aparecen.
    m.scale.setScalar(shown ? 1 : 0.0001);
    (m.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.2 + S.pulseAmp * 0.5;
  });

  return <instancedMesh ref={mesh} args={[geometry, material, vias.length]} frustumCulled={false} />;
}
