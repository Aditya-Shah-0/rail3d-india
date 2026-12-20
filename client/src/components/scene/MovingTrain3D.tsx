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
  /** Fixed world-space scale (small from space, naturally big when zoomed in!) */
  scale?: number;
  onHover?: (hovered: boolean, clientX: number, clientY: number) => void;
  onClick?: () => void;
}

// Precision true-scale miniature Vande Bharat Sleeper EMU dimensions (~55% smaller!)
const CAR_LENGTH = 0.112;
const CAR_GAP = 0.009;
const CAR_SPACING = CAR_LENGTH + CAR_GAP;
const BODY_W = 0.046;
const BODY_H = 0.036;

const SAFFRON_PRIMARY = '#f97316';
const PEARL_BODY = '#dce4ee';
const GRAPHITE_SKIRT = '#0f172a';
const GLASS_TINT = '#090e1a';
const AC_ROOF = '#2b394e';

/**
 * Sleek aerodynamic bullet-nose cab cap for the Vande Bharat Sleeper.
 */
function buildNoseGeometry(): THREE.BufferGeometry {
  const slices = 10;
  const ringSegs = 12;
  const length = 0.062;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= slices; i++) {
    const t = i / slices;
    const z = t * length;
    const wScale = Math.pow(1 - t, 0.56);
    const hScale = Math.pow(1 - t, 0.62);
    const dropY = -t * t * 0.01;
    const hw = (BODY_W / 2) * wScale;
    const hh = (BODY_H / 2) * hScale;

    for (let j = 0; j < ringSegs; j++) {
      const a = (j / ringSegs) * Math.PI * 2;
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
  const totalCars = coachCount + 2;
  const carRefs = useRef<(THREE.Group | null)[]>([]);
  const pulseRingRef = useRef<THREE.Mesh>(null);
  const curveLength = useMemo(() => curve.getLength(), [curve]);
  const noseGeom = useMemo(() => buildNoseGeometry(), []);

  const accentColor = SAFFRON_PRIMARY;
  const glowColor = trainColor || SAFFRON_PRIMARY;

  const tmpPos = useMemo(() => new THREE.Vector3(), []);
  const tmpTan = useMemo(() => new THREE.Vector3(), []);
  const tmpLook = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ clock }) => {
    const p = Math.max(0, Math.min(1, progressRef.current));
    const du = curveLength > 0 ? (CAR_SPACING * scale) / curveLength : 0.006;

    for (let i = 0; i < totalCars; i++) {
      const grp = carRefs.current[i];
      if (!grp) continue;
      const u = Math.max(0.0005, Math.min(0.9995, p - i * du));
      curve.getPointAt(u, tmpPos);
      curve.getTangentAt(u, tmpTan);

      grp.position.copy(tmpPos);
      grp.position.y += 0.018 * scale;
      tmpLook.copy(grp.position).add(tmpTan);
      grp.lookAt(tmpLook);

      if (i === 0) {
        trainPosRef.current.copy(grp.position);
      }
    }

    if (pulseRingRef.current) {
      const t = (clock.elapsedTime * 0.9) % 1;
      const s = 0.6 + t * 1.1;
      pulseRingRef.current.scale.set(s, s, 1);
      pulseRingRef.current.position.set(
        trainPosRef.current.x,
        trainPosRef.current.y - 0.012 * scale,
        trainPosRef.current.z
      );
      const mat = pulseRingRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - t) * 0.42;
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
      {/* Delicate fixed-scale ground locator ring */}
      <mesh ref={pulseRingRef} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.075 * scale, 0.09 * scale, 28]} />
        <meshBasicMaterial color={glowColor} transparent opacity={0.4} side={THREE.DoubleSide} />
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
            {/* Dark recessed underbody skirt */}
            <mesh position={[0, 0.007, 0]} castShadow>
              <boxGeometry args={[BODY_W * 0.9, 0.009, CAR_LENGTH * 0.94]} />
              <meshStandardMaterial color={GRAPHITE_SKIRT} metalness={0.5} roughness={0.55} />
            </mesh>

            {/* Primary Pearl-Silver Sleeper Coach Shell */}
            <mesh position={[0, 0.023, 0]} castShadow receiveShadow>
              <boxGeometry args={[BODY_W, BODY_H * 0.84, CAR_LENGTH]} />
              <meshStandardMaterial color={PEARL_BODY} metalness={0.62} roughness={0.24} />
            </mesh>

            {/* Saffron-Orange Livery Stripe */}
            <mesh position={[0, 0.015, 0]}>
              <boxGeometry args={[BODY_W + 0.002, 0.006, CAR_LENGTH + 0.001]} />
              <meshStandardMaterial
                color={accentColor}
                emissive={accentColor}
                emissiveIntensity={0.45}
                metalness={0.38}
                roughness={0.3}
              />
            </mesh>

            {/* Lower charcoal hairline stripe */}
            <mesh position={[0, 0.011, 0]}>
              <boxGeometry args={[BODY_W + 0.0015, 0.0022, CAR_LENGTH + 0.001]} />
              <meshStandardMaterial color="#1e293b" metalness={0.5} roughness={0.4} />
            </mesh>

            {/* Smoked Continuous Panoramic Window Ribbon */}
            <mesh position={[0, 0.025, 0]}>
              <boxGeometry args={[BODY_W + 0.002, 0.01, CAR_LENGTH * 0.9]} />
              <meshStandardMaterial
                color={GLASS_TINT}
                metalness={0.92}
                roughness={0.08}
                emissive="#1e293b"
                emissiveIntensity={0.35}
              />
            </mesh>

            {/* Soft warm recessed sleeper-berth glow */}
            <mesh position={[0, 0.025, 0]}>
              <boxGeometry args={[BODY_W + 0.0025, 0.0032, CAR_LENGTH * 0.78]} />
              <meshBasicMaterial color="#fed7aa" transparent opacity={0.35} />
            </mesh>

            {/* Streamlined roof fairing */}
            <mesh position={[0, 0.039, 0]}>
              <boxGeometry args={[BODY_W * 0.86, 0.0048, CAR_LENGTH * 0.99]} />
              <meshStandardMaterial color={AC_ROOF} metalness={0.6} roughness={0.32} />
            </mesh>

            {/* Low-profile twin HVAC pods */}
            {[-0.03, 0.03].map((rz) => (
              <mesh key={rz} position={[0, 0.0425, rz]}>
                <boxGeometry args={[BODY_W * 0.56, 0.0032, 0.03]} />
                <meshStandardMaterial color="#334155" metalness={0.5} roughness={0.45} />
              </mesh>
            ))}

            {/* Rubber gangway diaphragm */}
            {!isTail && (
              <mesh position={[0, 0.022, -(CAR_LENGTH / 2 + CAR_GAP / 2)]}>
                <boxGeometry args={[BODY_W * 0.82, BODY_H * 0.72, CAR_GAP + 0.002]} />
                <meshStandardMaterial color="#0b1120" roughness={0.9} metalness={0.1} />
              </mesh>
            )}

            {/* Streamlined Single-Arm Pantograph on car 1 */}
            {hasPantograph && (
              <group position={[0, 0.043, 0]}>
                <mesh position={[0, 0.0045, -0.005]} rotation={[0.45, 0, 0]}>
                  <boxGeometry args={[0.0026, 0.013, 0.0026]} />
                  <meshStandardMaterial color="#94a3b8" metalness={0.85} roughness={0.2} />
                </mesh>
                <mesh position={[0, 0.011, 0.0035]} rotation={[-0.45, 0, 0]}>
                  <boxGeometry args={[0.0026, 0.013, 0.0026]} />
                  <meshStandardMaterial color="#cbd5e1" metalness={0.85} roughness={0.2} />
                </mesh>
                <mesh position={[0, 0.016, 0.008]}>
                  <boxGeometry args={[0.028, 0.002, 0.003]} />
                  <meshStandardMaterial color="#e2e8f0" metalness={0.9} roughness={0.15} />
                </mesh>
              </group>
            )}

            {/* Subtle top locator dot ONLY on lead car so tiny train stays easy to spot from space */}
            {isLead && (
              <mesh position={[0, 0.055, 0]}>
                <sphereGeometry args={[0.022, 8, 8]} />
                <meshBasicMaterial color={accentColor} toneMapped={false} />
              </mesh>
            )}

            {/* Aerodynamic Bullet Nose for Lead (+Z) & Tail (-Z) Motor Cars */}
            {isEndCar && (
              <group
                position={[0, 0.023, isLead ? CAR_LENGTH / 2 - 0.002 : -(CAR_LENGTH / 2 - 0.002)]}
                rotation={[0, isLead ? 0 : Math.PI, 0]}
              >
                <mesh geometry={noseGeom} castShadow>
                  <meshStandardMaterial color={PEARL_BODY} metalness={0.65} roughness={0.2} />
                </mesh>
                <mesh position={[0, -0.005, 0.019]} rotation={[0.16, 0, 0]}>
                  <boxGeometry args={[BODY_W * 0.78, 0.0055, 0.032]} />
                  <meshStandardMaterial
                    color={accentColor}
                    emissive={accentColor}
                    emissiveIntensity={0.45}
                    metalness={0.4}
                    roughness={0.28}
                  />
                </mesh>
                <mesh position={[0, 0.0075, 0.019]} rotation={[0.42, 0, 0]}>
                  <boxGeometry args={[BODY_W * 0.74, 0.009, 0.025]} />
                  <meshStandardMaterial color="#020617" metalness={0.95} roughness={0.05} />
                </mesh>

                {/* Crisp dual LED headlamps / tail lamps */}
                {[-0.011, 0.011].map((lx) => (
                  <mesh key={lx} position={[lx, -0.003, 0.048]}>
                    <sphereGeometry args={[0.0038, 8, 8]} />
                    <meshBasicMaterial
                      color={isLead ? '#fffbeb' : '#ff2d55'}
                      toneMapped={false}
                    />
                  </mesh>
                ))}

                {isLead && (
                  <>
                    <mesh position={[0, -0.008, 0.145]} rotation={[-Math.PI / 2, 0, 0]}>
                      <coneGeometry args={[0.045, 0.19, 12, 1, true]} />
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
                      intensity={0.6}
                      distance={1.0}
                      position={[0, 0.04, 0.06]}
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
