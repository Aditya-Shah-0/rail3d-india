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

const TRAIN_Y = MAP_BASE_HEIGHT + ROUTE_STATE_LIFT + 0.052;

// True fixed world-space micro-scale bullet train (small from space, crisp & big when zoomed in!)
const sharedHullGeom = new THREE.BoxGeometry(0.042, 0.026, 0.135);
const sharedNoseGeom = new THREE.ConeGeometry(0.021, 0.056, 8);
sharedNoseGeom.rotateX(Math.PI / 2);
const sharedStripeGeom = new THREE.BoxGeometry(0.044, 0.006, 0.136);
const sharedVisorGeom = new THREE.BoxGeometry(0.034, 0.009, 0.032);
// Generous invisible hitbox so tiny trains stay effortless to hover/click even from space view
const sharedHitGeom = new THREE.BoxGeometry(0.24, 0.18, 0.34);

const sharedHullMat = new THREE.MeshStandardMaterial({
  color: '#e2e8f0',
  metalness: 0.65,
  roughness: 0.24,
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
        // Subtle continuous forward glide along the actual track
        const durationSec = Math.max(120, item.durationMin * 0.65);
        return {
          item,
          curve,
          baseProgress: item.progress,
          worldRatePerSec: 1 / durationSec,
          linePts: pts.map((p) => [p.x, p.y - 0.015, p.z] as [number, number, number]),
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
      {/* Subtle highlighted corridor when hovering an active train */}
      {hoveredRunner && (
        <Line
          points={hoveredRunner.linePts}
          color={hoveredRunner.item.source === 'railradar' ? '#22d3ee' : '#f97316'}
          lineWidth={1.8}
          transparent
          opacity={0.85}
        />
      )}

      {runners.map((r, idx) => {
        const isHovered = hoveredNum === r.item.number;
        const isLive = r.item.source === 'railradar';
        const stripeColor = isLive ? '#22d3ee' : '#f97316';
        // Only slight emphasis on hover — preserves real-world satellite scale illusion
        const scale = isHovered ? 1.25 : 1.0;

        return (
          <group
            key={r.item.number}
            ref={(el) => {
              groupRefs.current[idx] = el;
            }}
            scale={[scale, scale, scale]}
          >
            {/* Invisible generous pointer hitbox */}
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

            {/* Tiny crisp glowing dot visible from full-India space view */}
            <mesh position={[0, 0.022, 0]}>
              <sphereGeometry args={[isHovered ? 0.048 : 0.036, 8, 8]} />
              <meshBasicMaterial color={stripeColor} toneMapped={false} />
            </mesh>

            {/* True micro-scale pearl-silver bullet train body */}
            <mesh geometry={sharedHullGeom} material={sharedHullMat} castShadow />

            {/* Tapered aerodynamic nose cone */}
            <mesh geometry={sharedNoseGeom} material={sharedHullMat} position={[0, -0.002, 0.094]} />

            {/* Signature saffron (active) or cyan (RailRadar Live GPS) accent stripe */}
            <mesh geometry={sharedStripeGeom} position={[0, -0.005, 0]}>
              <meshStandardMaterial
                color={stripeColor}
                emissive={stripeColor}
                emissiveIntensity={isHovered ? 1.5 : isLive ? 1.0 : 0.65}
              />
            </mesh>

            {/* Flush smoked cockpit visor */}
            <mesh geometry={sharedVisorGeom} material={sharedVisorMat} position={[0, 0.006, 0.056]} />

            {/* Tiny headlamp & ruby tail light */}
            <mesh position={[0, -0.002, 0.118]} material={sharedHeadlampMat}>
              <sphereGeometry args={[0.006, 6, 6]} />
            </mesh>
            <mesh position={[0, 0, -0.069]}>
              <sphereGeometry args={[0.0055, 6, 6]} />
              <meshBasicMaterial color="#ff2d55" toneMapped={false} />
            </mesh>

            {/* Subtle hover locator ring */}
            {isHovered && (
              <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.012, 0]}>
                <ringGeometry args={[0.095, 0.125, 24]} />
                <meshBasicMaterial color={stripeColor} transparent opacity={0.85} side={THREE.DoubleSide} />
              </mesh>
            )}
          </group>
        );
      })}
    </group>
  );
};
