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

  // Same compact scale for START & END as regular stations — distinguished by UNIQUE shape & color, NOT size!
  const baseScale = isSelected || hovered ? 1.12 : isTerminal ? 1.0 : isMajor ? 0.94 : 0.78;

  useFrame(({ clock }) => {
    const dist = camera.position.distanceTo(worldPos);

    let targetVis = 1;
    let modelScale = baseScale;

    if (!isTerminal && !isSelected && !hovered) {
      if (role === 'next') {
        targetVis = THREE.MathUtils.clamp((32 - dist) / 8, 0, 1);
        modelScale = baseScale * THREE.MathUtils.clamp((36 - dist) / 14, 0.35, 1);
      } else if (isMajor) {
        targetVis = THREE.MathUtils.clamp((22 - dist) / 6, 0, 1);
        modelScale = baseScale * THREE.MathUtils.clamp((26 - dist) / 10, 0.2, 1);
      } else {
        targetVis = THREE.MathUtils.clamp((13 - dist) / 4, 0, 1);
        modelScale = baseScale * THREE.MathUtils.clamp((15 - dist) / 6, 0.0, 1);
      }
    }

    if (groupRef.current) {
      groupRef.current.visible = isTerminal || isSelected || hovered || modelScale > 0.08;
      groupRef.current.scale.setScalar(
        THREE.MathUtils.lerp(groupRef.current.scale.x, Math.max(0.01, modelScale), 0.16)
      );
    }

    if (Math.abs(targetVis - lastOpacityRef.current) > 0.04) {
      lastOpacityRef.current = targetVis;
      setLabelOpacity(targetVis);
    }

    if (pulseRef.current) {
      const speed = isTerminal ? 2.1 : role === 'next' ? 2.8 : 1.7;
      const wave = (clock.elapsedTime * speed) % (Math.PI * 2);
      const s = 1 + ((Math.sin(wave) + 1) / 2) * (isTerminal ? 0.95 : 0.55);
      pulseRef.current.scale.set(s, s, 1);
      const mat = pulseRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = (isTerminal ? 0.62 : 0.32) * (1.2 - (s - 1) * 0.65);
    }
  });

  const showLabel = isTerminal || isSelected || hovered || labelOpacity > 0.06;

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
      {/* Subtle compact ground pulse ring */}
      <mesh ref={pulseRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.018, 0]}>
        <ringGeometry args={[0.17, 0.22, 28]} />
        <meshBasicMaterial color={beaconColor} transparent opacity={0.55} side={THREE.DoubleSide} />
      </mesh>

      {/* UNIQUE COMPACT ORIGIN (START): Circular pad + sleek emerald arched gate + diamond emblem */}
      {isOrigin && (
        <group>
          <mesh position={[0, 0.025, 0]} receiveShadow>
            <cylinderGeometry args={[0.18, 0.21, 0.05, 24]} />
            <meshStandardMaterial color="#0f172a" roughness={0.45} metalness={0.6} />
          </mesh>
          {/* Thin emerald departure portal arch */}
          <mesh position={[0, 0.11, 0]} rotation={[0, Math.PI / 2, 0]}>
            <torusGeometry args={[0.14, 0.016, 10, 24, Math.PI]} />
            <meshStandardMaterial
              color="#10b981"
              emissive="#10b981"
              emissiveIntensity={1.1}
              metalness={0.6}
              roughness={0.25}
            />
          </mesh>
          {/* Floating emerald diamond marker (compact height, unique silhouette) */}
          <mesh position={[0, 0.26, 0]} rotation={[0, Math.PI / 4, 0]}>
            <octahedronGeometry args={[0.072, 0]} />
            <meshStandardMaterial
              color="#34d399"
              emissive="#10b981"
              emissiveIntensity={1.6}
              toneMapped={false}
            />
          </mesh>
          {/* Crisp LED rim on base */}
          <mesh position={[0, 0.052, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.155, 0.178, 24]} />
            <meshBasicMaterial color="#34d399" />
          </mesh>
        </group>
      )}

      {/* UNIQUE COMPACT DESTINATION (END): Octagonal pad + miniature heritage dome + square pin */}
      {isDest && (
        <group>
          <mesh position={[0, 0.025, 0]} receiveShadow>
            <cylinderGeometry args={[0.18, 0.21, 0.05, 8]} />
            <meshStandardMaterial color="#0f172a" roughness={0.45} metalness={0.6} />
          </mesh>
          {/* Compact rose heritage semi-dome */}
          <mesh position={[0, 0.05, 0]} castShadow>
            <sphereGeometry args={[0.125, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshStandardMaterial
              color="#881337"
              emissive="#f43f5e"
              emissiveIntensity={0.65}
              metalness={0.65}
              roughness={0.25}
            />
          </mesh>
          {/* Glowing crown collar */}
          <mesh position={[0, 0.052, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.145, 0.012, 8, 8]} />
            <meshBasicMaterial color="#fda4af" toneMapped={false} />
          </mesh>
          {/* Compact rotated rose arrival pin */}
          <mesh position={[0, 0.26, 0]} rotation={[Math.PI / 4, Math.PI / 4, 0]}>
            <boxGeometry args={[0.082, 0.082, 0.082]} />
            <meshStandardMaterial
              color="#fb7185"
              emissive="#f43f5e"
              emissiveIntensity={1.6}
              toneMapped={false}
            />
          </mesh>
        </group>
      )}

      {/* STANDARD COMPACT INTERMEDIATE STATION (reveals smoothly on zoom) */}
      {!isTerminal && (
        <group>
          <mesh position={[0, 0.032, 0.09]} castShadow receiveShadow>
            <boxGeometry args={[0.32, 0.064, 0.1]} />
            <meshStandardMaterial color="#1e293b" roughness={0.65} metalness={0.35} />
          </mesh>
          <mesh position={[0, 0.066, 0.044]}>
            <boxGeometry args={[0.31, 0.01, 0.012]} />
            <meshBasicMaterial color={beaconColor} />
          </mesh>
          {[-0.1, 0.1].map((px) => (
            <mesh key={px} position={[px, 0.11, 0.105]}>
              <cylinderGeometry args={[0.01, 0.01, 0.09, 6]} />
              <meshStandardMaterial color="#64748b" metalness={0.65} roughness={0.35} />
            </mesh>
          ))}
          <mesh position={[0, 0.16, 0.09]} castShadow>
            <boxGeometry args={[0.3, 0.024, 0.13]} />
            <meshStandardMaterial
              color="#0f172a"
              roughness={0.35}
              metalness={0.7}
              emissive={beaconColor}
              emissiveIntensity={role === 'next' || isSelected || hovered ? 0.5 : 0.22}
            />
          </mesh>
          {(role === 'next' || isSelected) && (
            <mesh position={[0, 0.26, 0]}>
              <sphereGeometry args={[0.045, 10, 10]} />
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

      {/* Floating Compact Badge (START/END always visible, same sleek compact size!) */}
      {showLabel && (
        <Html
          position={[0, isTerminal ? 0.44 : role === 'next' || isSelected ? 0.4 : 0.3, 0]}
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
              className={`px-2 py-0.5 rounded-md border backdrop-blur-md whitespace-nowrap shadow-lg flex items-center gap-1 ${
                isOrigin
                  ? 'bg-emerald-950/92 border-emerald-400/75 text-emerald-100'
                  : 'bg-rose-950/92 border-rose-400/75 text-rose-100'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 shrink-0 ${
                  isOrigin ? 'rotate-45 rounded-[1px]' : 'rounded-full'
                }`}
                style={{ backgroundColor: beaconColor, boxShadow: `0 0 6px ${beaconColor}` }}
              />
              <span className="text-[8px] font-bold uppercase tracking-wider opacity-90">
                {isOrigin ? 'START' : 'END'}
              </span>
              <span className="font-mono text-[10px] font-bold text-white">{stop.code}</span>
            </div>
          ) : (
            <div
              className={`px-1.5 py-0.5 rounded border backdrop-blur-md whitespace-nowrap shadow flex items-center gap-1 ${
                role === 'next'
                  ? 'bg-amber-950/90 border-amber-400/70 text-amber-200'
                  : isSelected || hovered
                  ? 'bg-slate-900/95 border-sky-400/80 text-sky-100'
                  : 'bg-slate-950/82 border-slate-700/60 text-slate-200'
              }`}
            >
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: beaconColor }}
              />
              <span className="font-mono text-[9.5px] font-semibold">{stop.code}</span>
              {(isSelected || hovered || role === 'next') && (
                <span className="text-[8.5px] text-slate-300 max-w-[90px] truncate">
                  {stop.city}
                </span>
              )}
            </div>
          )}
        </Html>
      )}
    </group>
  );
};
