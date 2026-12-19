import React, { useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import * as THREE from 'three';
import type { ActiveTrainItem, HoverPayload } from '../../types';
import { lonLatToWorld, MAP_BASE_HEIGHT, ROUTE_STATE_LIFT } from '../../utils/geo';

interface ActiveTrainsLayer3DProps {
  trains: ActiveTrainItem[];
  onHover: (payload: HoverPayload | null) => void;
  onSelectTrain: (trainNumber: string) => void;
}

const TRAIN_Y = MAP_BASE_HEIGHT + ROUTE_STATE_LIFT + 0.085;

// Shared lightweight precision bullet geometry (reused by all active trains!)
const sharedHullGeom = new THREE.BoxGeometry(0.11, 0.068, 0.34);
const sharedNoseGeom = new THREE.ConeGeometry(0.056, 0.14, 8);
sharedNoseGeom.rotateX(Math.PI / 2);
const sharedStripeGeom = new THREE.BoxGeometry(0.114, 0.015, 0.342);
const sharedVisorGeom = new THREE.BoxGeometry(0.092, 0.022, 0.08);
const sharedHitGeom = new THREE.BoxGeometry(0.32, 0.24, 0.52);

const sharedHullMat = new THREE.MeshStandardMaterial({
  color: '#dce4ee',
  metalness: 0.65,
  roughness: 0.25,
});
const sharedVisorMat = new THREE.MeshStandardMaterial({
  color: '#020617',
  metalness: 0.92,
  roughness: 0.08,
});
const sharedHeadlampMat = new THREE.MeshBasicMaterial({
  color: '#fffbeb',
  toneMapped: false,
});
const sharedHitMat = new THREE.MeshBasicMaterial({
  visible: false,
});

interface TrainRunner {
  item: ActiveTrainItem;
  curve: THREE.CatmullRomCurve3;
  curveLen: number;
  baseProgress: number;
  worldRatePerSec: number;
  linePts: [number, number, number][];
}

export const ActiveTrainsLayer3D: React.FC<ActiveTrainsLayer3DProps> = ({
  trains,
  onHover,
  onSelectTrain,
}) => {
  const [hoveredNum, setHoveredNum] = useState<string | null>(null);
  const groupRefs = useRef<(THREE.Group | null)[]>([]);
  const elapsedRef = useRef(0);

  const tmpPos = useMemo(() => new THREE.Vector3(), []);
  const tmpTan = useMemo(() => new THREE.Vector3(), []);
  const tmpLook = useMemo(() => new THREE.Vector3(), []);

  const runners = useMemo<TrainRunner[]>(() => {
    return trains
      .filter((t) => t.coords && t.coords.length >= 2)
      .map((item) => {
        const pts = item.coords.map(([lon, lat]) => {
          const [x, z] = lonLatToWorld(lon, lat);
          return new THREE.Vector3(x, TRAIN_Y, z);
        });
        const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.35);
        const curveLen = Math.max(0.5, curve.getLength());
        // Subtle live visual glide (~10x faster than real life so movement feels alive immediately)
        const durationSec = Math.max(90, item.durationMin * 0.45);
        return {
          item,
          curve,
          curveLen,
          baseProgress: item.progress,
          worldRatePerSec: 1 / durationSec,
          linePts: pts.map((p) => [p.x, p.y - 0.02, p.z] as [number, number, number]),
        };
      });
  }, [trains]);

  useFrame((_, delta) => {
    elapsedRef.current += Math.min(delta, 0.05);
    const t = elapsedRef.current;

    for (let i = 0; i < runners.length; i++) {
      const grp = groupRefs.current[i];
      if (!grp) continue;
      const r = runners[i];
      const u = (r.baseProgress + t * r.worldRatePerSec) % 1;
      const clampedU = Math.max(0.002, Math.min(0.998, u));
      r.curve.getPointAt(clampedU, tmpPos);
      r.curve.getTangentAt(clampedU, tmpTan);
      grp.position.copy(tmpPos);
      tmpLook.copy(tmpPos).add(tmpTan);
      grp.lookAt(tmpLook);
    }
  });

  const hoveredRunner = useMemo(
    () => (hoveredNum ? runners.find((r) => r.item.number === hoveredNum) || null : null),
    [hoveredNum, runners]
  );

  return (
    <group name="all-active-trains">
      {/* Highlight the hovered train's full route corridor cleanly */}
      {hoveredRunner && (
        <Line
          points={hoveredRunner.linePts}
          color={hoveredRunner.item.source === 'railradar' ? '#22d3ee' : '#f97316'}
          lineWidth={2.4}
          transparent
          opacity={0.85}
        />
      )}

      {runners.map((r, idx) => {
        const isHovered = hoveredNum === r.item.number;
        const isLive = r.item.source === 'railradar';
        const stripeColor = isLive ? '#22d3ee' : '#f97316';
        const scale = isHovered ? 1.45 : 1.0;

        return (
          <group
            key={r.item.number}
            ref={(el) => {
              groupRefs.current[idx] = el;
            }}
            scale={[scale, scale, scale]}
          >
            {/* Invisible generous pointer hitbox for effortless hovering */}
            <mesh
              geometry={sharedHitGeom}
              material={sharedHitMat}
              onPointerOver={(e) => {
                e.stopPropagation();
                setHoveredNum(r.item.number);
                document.body.style.cursor = 'pointer';
                onHover({ kind: 'train', x: e.clientX, y: e.clientY, train: r.item });
              }}
              onPointerMove={(e) => {
                e.stopPropagation();
                onHover({ kind: 'train', x: e.clientX, y: e.clientY, train: r.item });
              }}
              onPointerOut={(e) => {
                e.stopPropagation();
                setHoveredNum(null);
                document.body.style.cursor = 'default';
                onHover(null);
              }}
              onClick={(e) => {
                e.stopPropagation();
                onSelectTrain(r.item.number);
              }}
            />

            {/* Sleek pearl-silver miniature Vande Bharat body */}
            <mesh geometry={sharedHullGeom} material={sharedHullMat} castShadow />

            {/* Aerodynamic nose cone */}
            <mesh geometry={sharedNoseGeom} material={sharedHullMat} position={[0, -0.004, 0.24]} />

            {/* Saffron (active fleet) or Cyan (RailRadar live verified) accent stripe */}
            <mesh geometry={sharedStripeGeom} position={[0, -0.015, 0]}>
              <meshStandardMaterial
                color={stripeColor}
                emissive={stripeColor}
                emissiveIntensity={isHovered ? 1.4 : isLive ? 0.9 : 0.45}
              />
            </mesh>

            {/* Flush smoked cockpit visor */}
            <mesh geometry={sharedVisorGeom} material={sharedVisorMat} position={[0, 0.016, 0.145]} />

            {/* Single crisp headlamp beacon */}
            <mesh position={[0, -0.005, 0.295]} material={sharedHeadlampMat}>
              <sphereGeometry args={[0.014, 6, 6]} />
            </mesh>

            {/* Tiny glowing ruby tail dot */}
            <mesh position={[0, 0, -0.174]}>
              <sphereGeometry args={[0.013, 6, 6]} />
              <meshBasicMaterial color="#ff2d55" toneMapped={false} />
            </mesh>

            {/* Subtle hover beacon halo */}
            {isHovered && (
              <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.032, 0]}>
                <ringGeometry args={[0.2, 0.26, 24]} />
                <meshBasicMaterial color={stripeColor} transparent opacity={0.85} side={THREE.DoubleSide} />
              </mesh>
            )}
          </group>
        );
      })}
    </group>
  );
};
