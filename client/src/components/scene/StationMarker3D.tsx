import React, { useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import type { TrainStop } from '../../types';

interface StationMarker3DProps {
  stop: TrainStop;
  position: [number, number, number];
  tangentAngle: number;
  role: 'origin' | 'destination' | 'passed' | 'upcoming' | 'next' | 'previous';
  accentColor: string;
  isSelected: boolean;
  onSelect: (stop: TrainStop) => void;
}

export const StationMarker3D: React.FC<StationMarker3DProps> = ({
  stop,
  position,
  tangentAngle,
  role,
  accentColor,
  isSelected,
  onSelect,
}) => {
  const { camera } = useThree();
  const groupRef = useRef<THREE.Group>(null);
  const pulseRef = useRef<THREE.Mesh>(null);
  const [hovered, setHovered] = useState(false);

  const isOrigin = role === 'origin';
  const isDest = role === 'destination';
  const isTerminal = isOrigin || isDest;
  const isMajor = stop.tier === 'major' || role === 'next' || role === 'previous' || isSelected;

  const [labelOpacity, setLabelOpacity] = useState<number>(isTerminal ? 1 : 0);
  const lastOpacityRef = useRef<number>(isTerminal ? 1 : 0);

  const worldPos = useMemo(() => new THREE.Vector3(...position), [position]);

  const beaconColor = isOrigin
    ? '#10b981' // Unique Emerald START
    : isDest
    ? '#f43f5e' // Unique Rose-Crimson END
    : role === 'next'
    ? '#fbbf24'
    : role === 'passed'
    ? accentColor
    : '#38bdf8';

  // Fixed world-space micro scale — zero overlapping, never looks like toys!
  // From space: crisp tiny dots. Zoomed in: clean miniature architecture!
  const baseScale = isSelected || hovered ? 1.18 : 1.0;

  useFrame(({ clock }) => {
    const dist = camera.position.distanceTo(worldPos);

    let targetVis = 1;
    let visible = true;

    if (!isTerminal && !isSelected && !hovered) {
      if (role === 'next') {
        targetVis = THREE.MathUtils.clamp((22 - dist) / 6, 0, 1);
        visible = dist < 24;
      } else if (isMajor) {
        targetVis = THREE.MathUtils.clamp((14 - dist) / 4.5, 0, 1);
        visible = dist < 17;
      } else {
        targetVis = THREE.MathUtils.clamp((7.5 - dist) / 2.5, 0, 1);
        visible = dist < 9.5;
      }
    }

    if (groupRef.current) {
      groupRef.current.visible = visible;
      groupRef.current.scale.setScalar(
        THREE.MathUtils.lerp(groupRef.current.scale.x, baseScale, 0.16)
      );
    }

    if (Math.abs(targetVis - lastOpacityRef.current) > 0.04) {
      lastOpacityRef.current = targetVis;
      setLabelOpacity(targetVis);
    }

    if (pulseRef.current) {
      const speed = isTerminal ? 2.0 : 2.6;
      const wave = (clock.elapsedTime * speed) % (Math.PI * 2);
      const s = 1 + ((Math.sin(wave) + 1) / 2) * (isTerminal ? 0.75 : 0.45);
      pulseRef.current.scale.set(s, s, 1);
      const mat = pulseRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = (isTerminal ? 0.6 : 0.32) * (1.2 - (s - 1) * 0.65);
    }
  });

  const showLabel = isTerminal || isSelected || hovered || labelOpacity > 0.08;

  return (
    <group
      ref={groupRef}
      position={position}
      rotation={[0, tangentAngle, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(stop);
      }}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={(e) => {
        e.stopPropagation();
        setHovered(false);
        document.body.style.cursor = 'default';
      }}
    >
      {/* Invisible modest click hitbox */}
      <mesh visible={false}>
        <sphereGeometry args={[0.1, 8, 8]} />
        <meshBasicMaterial />
      </mesh>

      {/* Delicate ground pulse ring */}
      <mesh ref={pulseRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.008, 0]}>
        <ringGeometry args={[0.068, 0.088, 24]} />
        <meshBasicMaterial color={beaconColor} transparent opacity={0.55} side={THREE.DoubleSide} />
      </mesh>

      {/* UNIQUE MICRO ORIGIN (START): emerald circular pad + arched portal + tiny diamond */}
      {isOrigin && (
        <group>
          <mesh position={[0, 0.01, 0]} receiveShadow>
            <cylinderGeometry args={[0.068, 0.078, 0.02, 20]} />
            <meshStandardMaterial color="#0f172a" roughness={0.45} metalness={0.6} />
          </mesh>
          <mesh position={[0, 0.042, 0]} rotation={[0, Math.PI / 2, 0]}>
            <torusGeometry args={[0.052, 0.0065, 8, 20, Math.PI]} />
            <meshStandardMaterial
              color="#10b981"
              emissive="#10b981"
              emissiveIntensity={1.2}
              metalness={0.6}
              roughness={0.25}
            />
          </mesh>
          <mesh position={[0, 0.098, 0]} rotation={[0, Math.PI / 4, 0]}>
            <octahedronGeometry args={[0.028, 0]} />
            <meshStandardMaterial
              color="#34d399"
              emissive="#10b981"
              emissiveIntensity={1.6}
              toneMapped={false}
            />
          </mesh>
          <mesh position={[0, 0.022, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.058, 0.068, 20]} />
            <meshBasicMaterial color="#34d399" />
          </mesh>
        </group>
      )}

      {/* UNIQUE MICRO DESTINATION (END): octagonal pad + mini dome + tiny cube pin */}
      {isDest && (
        <group>
          <mesh position={[0, 0.01, 0]} receiveShadow>
            <cylinderGeometry args={[0.068, 0.078, 0.02, 8]} />
            <meshStandardMaterial color="#0f172a" roughness={0.45} metalness={0.6} />
          </mesh>
          <mesh position={[0, 0.02, 0]} castShadow>
            <sphereGeometry args={[0.048, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshStandardMaterial
              color="#881337"
              emissive="#f43f5e"
              emissiveIntensity={0.7}
              metalness={0.65}
              roughness={0.25}
            />
          </mesh>
          <mesh position={[0, 0.022, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.055, 0.005, 6, 8]} />
            <meshBasicMaterial color="#fda4af" toneMapped={false} />
          </mesh>
          <mesh position={[0, 0.098, 0]} rotation={[Math.PI / 4, Math.PI / 4, 0]}>
            <boxGeometry args={[0.03, 0.03, 0.03]} />
            <meshStandardMaterial
              color="#fb7185"
              emissive="#f43f5e"
              emissiveIntensity={1.6}
              toneMapped={false}
            />
          </mesh>
        </group>
      )}

      {/* MICRO INTERMEDIATE STATION (reveals smoothly on zoom, never overlaps!) */}
      {!isTerminal && (
        <group>
          <mesh position={[0, 0.012, 0.034]} castShadow receiveShadow>
            <boxGeometry args={[0.12, 0.024, 0.038]} />
            <meshStandardMaterial color="#1e293b" roughness={0.65} metalness={0.35} />
          </mesh>
          <mesh position={[0, 0.025, 0.017]}>
            <boxGeometry args={[0.115, 0.004, 0.005]} />
            <meshBasicMaterial color={beaconColor} />
          </mesh>
          <mesh position={[0, 0.052, 0.034]} castShadow>
            <boxGeometry args={[0.11, 0.009, 0.048]} />
            <meshStandardMaterial
              color="#0f172a"
              roughness={0.35}
              metalness={0.7}
              emissive={beaconColor}
              emissiveIntensity={role === 'next' || isSelected || hovered ? 0.6 : 0.25}
            />
          </mesh>
          {(role === 'next' || isSelected) && (
            <mesh position={[0, 0.092, 0]}>
              <sphereGeometry args={[0.02, 8, 8]} />
              <meshStandardMaterial
                color={beaconColor}
                emissive={beaconColor}
                emissiveIntensity={1.8}
                toneMapped={false}
              />
            </mesh>
          )}
        </group>
      )}

      {/* Ultra-compact floating badge (never bulky or overlapping!) */}
      {showLabel && (
        <Html
          position={[0, isTerminal ? 0.19 : 0.15, 0]}
          center
          style={{
            pointerEvents: 'none',
            opacity: isTerminal || isSelected || hovered ? 1 : labelOpacity,
            transition: 'opacity 140ms ease',
          }}
          zIndexRange={[isTerminal ? 18 : 10, 0]}
        >
          {isTerminal ? (
            <div
              className={`px-1.5 py-[1px] rounded border backdrop-blur-md whitespace-nowrap shadow flex items-center gap-1 ${
                isOrigin
                  ? 'bg-emerald-950/92 border-emerald-400/75 text-emerald-100'
                  : 'bg-rose-950/92 border-rose-400/75 text-rose-100'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 shrink-0 ${
                  isOrigin ? 'rotate-45 rounded-[1px]' : 'rounded-full'
                }`}
                style={{ backgroundColor: beaconColor }}
              />
              <span className="text-[7px] font-bold uppercase tracking-wider">
                {isOrigin ? 'S' : 'E'}
              </span>
              <span className="font-mono text-[8.5px] font-bold text-white">{stop.code}</span>
            </div>
          ) : (
            <div
              className={`px-1 py-[1px] rounded border backdrop-blur-md whitespace-nowrap flex items-center gap-1 ${
                role === 'next'
                  ? 'bg-amber-950/90 border-amber-400/70 text-amber-200'
                  : isSelected || hovered
                  ? 'bg-slate-900/95 border-sky-400/80 text-sky-100'
                  : 'bg-slate-950/78 border-slate-700/55 text-slate-200'
              }`}
            >
              <span
                className="w-1 h-1 rounded-full shrink-0"
                style={{ backgroundColor: beaconColor }}
              />
              <span className="font-mono text-[8px] font-medium">{stop.code}</span>
            </div>
          )}
        </Html>
      )}
    </group>
  );
};
