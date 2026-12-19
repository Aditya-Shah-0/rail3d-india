import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

interface MovingTrain3DProps {
  curve: THREE.CatmullRomCurve3;
  progressRef: React.MutableRefObject<number>;
  trainColor: string;
  trainType: string;
  trainPosRef: React.MutableRefObject<THREE.Vector3>;
  /** Number of intermediate sleeper coaches between lead & tail motor cars */
  coachCount?: number;
  /** Uniform scale factor (default 1.0 = sleek compact miniature) */
  scale?: number;
  onHover?: (hovered: boolean, clientX: number, clientY: number) => void;
  onClick?: () => void;
}

// Precision-proportioned miniature Vande Bharat Sleeper EMU dimensions
const CAR_LENGTH = 0.255;
const CAR_GAP = 0.022;
const CAR_SPACING = CAR_LENGTH + CAR_GAP;
const BODY_W = 0.118;
const BODY_H = 0.088;

const SAFFRON_PRIMARY = '#f97316';
const PEARL_BODY = '#dce4ee';
const GRAPHITE_SKIRT = '#0f172a';
const GLASS_TINT = '#090e1a';
const AC_ROOF = '#2b394e';

/**
 * Builds a sleek, aerodynamic bullet-nose cab cap for the Vande Bharat Sleeper.
 * Oriented pointing along +Z (for lead car); rotate Y=PI for tail car.
 */
function buildNoseGeometry(): THREE.BufferGeometry {
  // Lofted cross-section taper from car body (z=0) to sharp rounded bullet tip (z=0.145)
  const slices = 10;
  const ringSegs = 12;
  const length = 0.145;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= slices; i++) {
    const t = i / slices;
    const z = t * length;
    // Smooth aerodynamic curve: fast taper at front, smooth merge at cab
    const wScale = Math.pow(1 - t, 0.56);
    const hScale = Math.pow(1 - t, 0.62);
    const dropY = -t * t * 0.024; // slight downward rake like real Vande Bharat nose
    const hw = (BODY_W / 2) * wScale;
    const hh = (BODY_H / 2) * hScale;

    for (let j = 0; j < ringSegs; j++) {
      const a = (j / ringSegs) * Math.PI * 2;
      // Slightly squared superellipse cross-section for modern EMU styling
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const x = Math.sign(ca) * Math.pow(Math.abs(ca), 0.72) * hw;
      const y = Math.sign(sa) * Math.pow(Math.abs(sa), 0.78) * hh + dropY;
      positions.push(x, y, z);
    }
  }

  for (let i = 0; i < slices; i++) {
    const r0 = i * ringSegs;
    const r1 = (i + 1) * ringSegs;
    for (let j = 0; j < ringSegs; j++) {
      const jn = (j + 1) % ringSegs;
      indices.push(r0 + j, r1 + j, r1 + jn);
      indices.push(r0 + j, r1 + jn, r0 + jn);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

export const MovingTrain3D: React.FC<MovingTrain3DProps> = ({
  curve,
  progressRef,
  trainColor,
  trainPosRef,
  coachCount = 5,
  scale = 1.0,
  onHover,
  onClick,
}) => {
  const totalCars = coachCount + 2; // Lead EMU + sleeper coaches + Tail EMU
  const carRefs = useRef<(THREE.Group | null)[]>([]);
  const pulseRingRef = useRef<THREE.Mesh>(null);
  const curveLength = useMemo(() => curve.getLength(), [curve]);
  const noseGeom = useMemo(() => buildNoseGeometry(), []);

  // Use Vande Bharat Sleeper saffron-orange signature livery paired subtly with train route color
  const accentColor = SAFFRON_PRIMARY;
  const glowColor = trainColor || SAFFRON_PRIMARY;

  const tmpPos = useMemo(() => new THREE.Vector3(), []);
  const tmpTan = useMemo(() => new THREE.Vector3(), []);
  const tmpLook = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ clock }) => {
    const p = Math.max(0, Math.min(1, progressRef.current));
    const du = curveLength > 0 ? (CAR_SPACING * scale) / curveLength : 0.012;

    for (let i = 0; i < totalCars; i++) {
      const grp = carRefs.current[i];
      if (!grp) continue;
      // Place lead cab exactly at progress p, trailing coaches seamlessly behind
      const u = Math.max(0.0005, Math.min(0.9995, p - i * du));
      curve.getPointAt(u, tmpPos);
      curve.getTangentAt(u, tmpTan);

      grp.position.copy(tmpPos);
      grp.position.y += 0.036 * scale;
      tmpLook.copy(grp.position).add(tmpTan);
      grp.lookAt(tmpLook);

      if (i === 0) {
        trainPosRef.current.copy(grp.position);
      }
    }

    if (pulseRingRef.current) {
      const t = (clock.elapsedTime * 0.9) % 1;
      const s = 0.65 + t * 1.15;
      pulseRingRef.current.scale.set(s, s, 1);
      pulseRingRef.current.position.set(
        trainPosRef.current.x,
        trainPosRef.current.y - 0.025 * scale,
        trainPosRef.current.z
      );
      const mat = pulseRingRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - t) * 0.38;
    }
  });

  const bindPointer = {
    onPointerOver: (e: any) => {
      if (!onHover) return;
      e.stopPropagation();
      document.body.style.cursor = 'pointer';
      onHover(true, e.clientX, e.clientY);
    },
    onPointerMove: (e: any) => {
      if (!onHover) return;
      e.stopPropagation();
      onHover(true, e.clientX, e.clientY);
    },
    onPointerOut: (e: any) => {
      if (!onHover) return;
      e.stopPropagation();
      document.body.style.cursor = 'default';
      onHover(false, e.clientX, e.clientY);
    },
    onClick: (e: any) => {
      if (!onClick) return;
      e.stopPropagation();
      onClick();
    },
  };

  return (
    <group name="vande-bharat-sleeper-train" {...bindPointer}>
      {/* Subtle thin locator ring beneath lead cab */}
      <mesh ref={pulseRingRef} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.16 * scale, 0.19 * scale, 28]} />
        <meshBasicMaterial color={glowColor} transparent opacity={0.35} side={THREE.DoubleSide} />
      </mesh>

      {Array.from({ length: totalCars }).map((_, idx) => {
        const isLead = idx === 0;
        const isTail = idx === totalCars - 1;
        const isEndCar = isLead || isTail;
        const hasPantograph = idx === 1;

        return (
          <group
            key={idx}
            ref={(el) => {
              carRefs.current[idx] = el;
            }}
            scale={[scale, scale, scale]}
          >
            {/* Dark recessed underbody skirt & bogie frame */}
            <mesh position={[0, 0.016, 0]} castShadow>
              <boxGeometry args={[BODY_W * 0.9, 0.022, CAR_LENGTH * 0.94]} />
              <meshStandardMaterial color={GRAPHITE_SKIRT} metalness={0.5} roughness={0.55} />
            </mesh>

            {/* Primary Pearl-Silver Sleeper Coach Shell */}
            <mesh position={[0, 0.056, 0]} castShadow receiveShadow>
              <boxGeometry args={[BODY_W, BODY_H * 0.84, CAR_LENGTH]} />
              <meshStandardMaterial
                color={PEARL_BODY}
                metalness={0.62}
                roughness={0.24}
              />
            </mesh>

            {/* Signature Vande Bharat Sleeper Saffron-Orange Livery Stripe */}
            <mesh position={[0, 0.036, 0]}>
              <boxGeometry args={[BODY_W + 0.004, 0.014, CAR_LENGTH + 0.001]} />
              <meshStandardMaterial
                color={accentColor}
                emissive={accentColor}
                emissiveIntensity={0.35}
                metalness={0.38}
                roughness={0.3}
              />
            </mesh>

            {/* Lower charcoal hairline stripe */}
            <mesh position={[0, 0.026, 0]}>
              <boxGeometry args={[BODY_W + 0.003, 0.005, CAR_LENGTH + 0.001]} />
              <meshStandardMaterial color="#1e293b" metalness={0.5} roughness={0.4} />
            </mesh>

            {/* Flush Dark Smoked Continuous Panoramic Window Ribbon */}
            <mesh position={[0, 0.062, 0]}>
              <boxGeometry args={[BODY_W + 0.004, 0.024, CAR_LENGTH * 0.9]} />
              <meshStandardMaterial
                color={GLASS_TINT}
                metalness={0.92}
                roughness={0.08}
                emissive="#1e293b"
                emissiveIntensity={0.35}
              />
            </mesh>

            {/* Subtle soft warm recessed sleeper-berth glow inside glass */}
            <mesh position={[0, 0.061, 0]}>
              <boxGeometry args={[BODY_W + 0.005, 0.008, CAR_LENGTH * 0.78]} />
              <meshBasicMaterial color="#fed7aa" transparent opacity={0.32} />
            </mesh>

            {/* Curved streamlined aerodynamic roof fairing */}
            <mesh position={[0, 0.095, 0]}>
              <boxGeometry args={[BODY_W * 0.86, 0.011, CAR_LENGTH * 0.99]} />
              <meshStandardMaterial color={AC_ROOF} metalness={0.6} roughness={0.32} />
            </mesh>

            {/* Low-profile twin HVAC pods */}
            {[-0.068, 0.068].map((rz) => (
              <mesh key={rz} position={[0, 0.103, rz]}>
                <boxGeometry args={[BODY_W * 0.56, 0.008, 0.068]} />
                <meshStandardMaterial color="#334155" metalness={0.5} roughness={0.45} />
              </mesh>
            ))}

            {/* Rubber gangway diaphragm connecting coaches smoothly */}
            {!isTail && (
              <mesh position={[0, 0.055, -(CAR_LENGTH / 2 + CAR_GAP / 2)]}>
                <boxGeometry args={[BODY_W * 0.82, BODY_H * 0.72, CAR_GAP + 0.004]} />
                <meshStandardMaterial color="#0b1120" roughness={0.9} metalness={0.1} />
              </mesh>
            )}

            {/* Streamlined Single-Arm Pantograph on car 1 */}
            {hasPantograph && (
              <group position={[0, 0.104, 0]}>
                <mesh position={[0, 0.01, -0.012]} rotation={[0.45, 0, 0]}>
                  <boxGeometry args={[0.006, 0.032, 0.006]} />
                  <meshStandardMaterial color="#94a3b8" metalness={0.85} roughness={0.2} />
                </mesh>
                <mesh position={[0, 0.026, 0.008]} rotation={[-0.45, 0, 0]}>
                  <boxGeometry args={[0.006, 0.032, 0.006]} />
                  <meshStandardMaterial color="#cbd5e1" metalness={0.85} roughness={0.2} />
                </mesh>
                <mesh position={[0, 0.038, 0.018]}>
                  <boxGeometry args={[0.068, 0.004, 0.007]} />
                  <meshStandardMaterial color="#e2e8f0" metalness={0.9} roughness={0.15} />
                </mesh>
              </group>
            )}

            {/* Aerodynamic Sculpted Bullet Nose for Lead (+Z) & Tail (-Z) Motor Cars */}
            {isEndCar && (
              <group
                position={[0, 0.056, isLead ? CAR_LENGTH / 2 - 0.004 : -(CAR_LENGTH / 2 - 0.004)]}
                rotation={[0, isLead ? 0 : Math.PI, 0]}
              >
                {/* Sculpted Pearl-Titanium Nose Cone */}
                <mesh geometry={noseGeom} castShadow>
                  <meshStandardMaterial
                    color={PEARL_BODY}
                    metalness={0.65}
                    roughness={0.2}
                  />
                </mesh>

                {/* Saffron aero fairing cheek stripe */}
                <mesh position={[0, -0.012, 0.045]} rotation={[0.16, 0, 0]}>
                  <boxGeometry args={[BODY_W * 0.78, 0.013, 0.072]} />
                  <meshStandardMaterial
                    color={accentColor}
                    emissive={accentColor}
                    emissiveIntensity={0.42}
                    metalness={0.4}
                    roughness={0.28}
                  />
                </mesh>

                {/* Smoked wrap-around aerodynamic cockpit visor */}
                <mesh position={[0, 0.018, 0.044]} rotation={[0.42, 0, 0]}>
                  <boxGeometry args={[BODY_W * 0.74, 0.022, 0.058]} />
                  <meshStandardMaterial
                    color="#020617"
                    metalness={0.95}
                    roughness={0.05}
                  />
                </mesh>

                {/* Crisp Dual LED Headlamps (Lead) or Ruby Tail Lamps (Tail) */}
                {[-0.026, 0.026].map((lx) => (
                  <mesh key={lx} position={[lx, -0.008, 0.112]}>
                    <sphereGeometry args={[0.0085, 8, 8]} />
                    <meshBasicMaterial
                      color={isLead ? '#fffbeb' : '#ff2d55'}
                      toneMapped={false}
                    />
                  </mesh>
                ))}

                {/* Delicate LED headlight beam on lead car only */}
                {isLead && (
                  <>
                    <mesh position={[0, -0.02, 0.34]} rotation={[-Math.PI / 2, 0, 0]}>
                      <coneGeometry args={[0.11, 0.44, 14, 1, true]} />
                      <meshBasicMaterial
                        color="#fef3c7"
                        transparent
                        opacity={0.14}
                        side={THREE.DoubleSide}
                        depthWrite={false}
                      />
                    </mesh>
                    <pointLight
                      color="#fff7ed"
                      intensity={1.1}
                      distance={2.0}
                      position={[0, 0.08, 0.14]}
                    />
                  </>
                )}
              </group>
            )}
          </group>
        );
      })}
    </group>
  );
};
