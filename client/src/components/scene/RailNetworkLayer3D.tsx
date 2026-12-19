import React, { useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import type { HoverPayload, NetworkStationTuple, RailEdgeTuple } from '../../types';
import { lonLatToWorld, MAP_BASE_HEIGHT, ROUTE_STATE_LIFT } from '../../utils/geo';

interface RailNetworkLayer3DProps {
  stations: NetworkStationTuple[];
  edges: RailEdgeTuple[];
  dimmed: boolean;
  onHover?: (payload: HoverPayload | null) => void;
}

const NET_Y = MAP_BASE_HEIGHT + ROUTE_STATE_LIFT + 0.025;

interface IndexedStation {
  code: string;
  name: string;
  state: string;
  tier: number;
  x: number;
  y: number;
  z: number;
}

export const RailNetworkLayer3D: React.FC<RailNetworkLayer3DProps> = ({
  stations,
  edges,
  dimmed,
  onHover,
}) => {
  const { camera } = useThree();
  const branchMatRef = useRef<THREE.LineBasicMaterial>(null);
  const trunkMatRef = useRef<THREE.LineBasicMaterial>(null);
  const tier2PtsRef = useRef<THREE.PointsMaterial>(null);
  const tier3PtsRef = useRef<THREE.PointsMaterial>(null);
  const tier4PtsRef = useRef<THREE.PointsMaterial>(null);

  const [visibleLabels, setVisibleLabels] = useState<IndexedStation[]>([]);
  const lastCheckRef = useRef(0);
  const tmpVec = useMemo(() => new THREE.Vector3(), []);
  const camTargetDir = useMemo(() => new THREE.Vector3(), []);
  const camHit = useMemo(() => new THREE.Vector3(), []);
  const groundPlane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), -NET_Y), []);

  // Build single-draw-call LineSegments geometries for trunk vs branch Indian rail lines
  const { trunkGeom, branchGeom } = useMemo(() => {
    const trunkPos: number[] = [];
    const branchPos: number[] = [];

    for (let i = 0; i < edges.length; i++) {
      const [lon1, lat1, lon2, lat2, weight] = edges[i];
      const [x1, z1] = lonLatToWorld(lon1, lat1);
      const [x2, z2] = lonLatToWorld(lon2, lat2);
      if (weight >= 2) {
        trunkPos.push(x1, NET_Y + 0.012, z1, x2, NET_Y + 0.012, z2);
      } else {
        branchPos.push(x1, NET_Y, z1, x2, NET_Y, z2);
      }
    }

    const tG = new THREE.BufferGeometry();
    tG.setAttribute('position', new THREE.Float32BufferAttribute(trunkPos, 3));
    const bG = new THREE.BufferGeometry();
    bG.setAttribute('position', new THREE.Float32BufferAttribute(branchPos, 3));
    return { trunkGeom: tG, branchGeom: bG };
  }, [edges]);

  // Index stations & split into tier-grouped GPU Points geometries for Google Maps-style zoom reveal
  const { indexedStations, tier1Geom, tier2Geom, tier3Geom, tier4Geom } = useMemo(() => {
    const t1: number[] = [];
    const t2: number[] = [];
    const t3: number[] = [];
    const t4: number[] = [];
    const list: IndexedStation[] = [];

    for (let i = 0; i < stations.length; i++) {
      const [code, name, lon, lat, state, tier] = stations[i];
      const [x, z] = lonLatToWorld(lon, lat);
      const y = NET_Y + 0.025;
      if (tier === 1) t1.push(x, y + 0.015, z);
      else if (tier === 2) t2.push(x, y + 0.01, z);
      else if (tier === 3) t3.push(x, y + 0.005, z);
      else t4.push(x, y, z);

      if (tier <= 3) {
        list.push({ code, name, state, tier, x, y: y + 0.03, z });
      }
    }

    const mkPts = (arr: number[]) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      return g;
    };

    return {
      indexedStations: list,
      tier1Geom: mkPts(t1),
      tier2Geom: mkPts(t2),
      tier3Geom: mkPts(t3),
      tier4Geom: mkPts(t4),
    };
  }, [stations]);

  useFrame(() => {
    // Measure camera altitude/zoom distance to map center plane
    camera.getWorldDirection(camTargetDir);
    const hit = camera.position.y;
    const alt = Math.max(0.5, hit);

    // Smooth Google Maps-style zoom fade for rail network & station tiers
    const baseDim = dimmed ? 0.4 : 1.0;

    if (trunkMatRef.current) {
      trunkMatRef.current.opacity = THREE.MathUtils.clamp((0.46 + (34 - alt) * 0.006), 0.25, 0.72) * baseDim;
    }
    if (branchMatRef.current) {
      branchMatRef.current.opacity = THREE.MathUtils.clamp((26 - alt) / 24, 0.12, 0.42) * baseDim;
    }
    if (tier2PtsRef.current) {
      tier2PtsRef.current.opacity = THREE.MathUtils.clamp((28 - alt) / 10, 0.15, 0.85) * baseDim;
    }
    if (tier3PtsRef.current) {
      tier3PtsRef.current.opacity = THREE.MathUtils.clamp((17 - alt) / 7, 0.0, 0.78) * baseDim;
    }
    if (tier4PtsRef.current) {
      tier4PtsRef.current.opacity = THREE.MathUtils.clamp((9.5 - alt) / 4.5, 0.0, 0.65) * baseDim;
    }

    // Update visible Google Maps-style station labels ~6x/sec (zero frame lag!)
    const now = performance.now();
    if (now - lastCheckRef.current < 160) return;
    lastCheckRef.current = now;

    // Raycast camera center onto ground plane for accurate proximity sorting
    const ray = new THREE.Ray(camera.position, camTargetDir);
    const hitPt = ray.intersectPlane(groundPlane, camHit) || camera.position;

    // Determine max tier & label radius based on zoom altitude
    const maxTier = alt < 8 ? 3 : alt < 17 ? 2 : 1;
    const maxRadius = alt < 7 ? 7 : alt < 14 ? 12 : alt < 24 ? 22 : 42;
    const maxLabels = dimmed ? 8 : alt < 9 ? 20 : alt < 18 ? 18 : 14;
    const minSpacingSq = alt < 8 ? 0.55 * 0.55 : alt < 16 ? 1.45 * 1.45 : 2.9 * 2.9;

    const candidates: { s: IndexedStation; score: number }[] = [];
    for (let i = 0; i < indexedStations.length; i++) {
      const s = indexedStations[i];
      if (s.tier > maxTier) continue;
      const dx = s.x - hitPt.x;
      const dz = s.z - hitPt.z;
      const dist = Math.hypot(dx, dz);
      if (dist > maxRadius && s.tier > 1) continue;
      // Prioritize higher-tier hubs, then closer to camera focus
      candidates.push({ s, score: s.tier * 6 + dist * 0.6 });
    }
    candidates.sort((a, b) => a.score - b.score);

    // Greedy non-overlapping spatial decluttering (just like Google Maps!)
    const chosen: IndexedStation[] = [];
    for (let i = 0; i < candidates.length && chosen.length < maxLabels; i++) {
      const cand = candidates[i].s;
      tmpVec.set(cand.x, cand.y, cand.z);
      let overlaps = false;
      for (let j = 0; j < chosen.length; j++) {
        const c2 = chosen[j];
        const d2 = (cand.x - c2.x) ** 2 + (cand.z - c2.z) ** 2;
        if (d2 < minSpacingSq) {
          overlaps = true;
          break;
        }
      }
      if (!overlaps) chosen.push(cand);
    }

    setVisibleLabels(chosen);
  });

  return (
    <group name="india-rail-network">
      {/* Real Indian Railways Branch Corridors (1 GPU draw call) */}
      <lineSegments geometry={branchGeom}>
        <lineBasicMaterial
          ref={branchMatRef}
          color="#1e3a5f"
          transparent
          opacity={0.22}
          depthWrite={false}
        />
      </lineSegments>

      {/* Real Indian Railways Trunk / Mainline Corridors (1 GPU draw call) */}
      <lineSegments geometry={trunkGeom}>
        <lineBasicMaterial
          ref={trunkMatRef}
          color="#3b6ea5"
          transparent
          opacity={0.48}
          depthWrite={false}
        />
      </lineSegments>

      {/* Exact-Coordinate Station Nodes by Zoom Tier (Google Maps progressive reveal) */}
      <points geometry={tier4Geom}>
        <pointsMaterial
          ref={tier4PtsRef}
          color="#64748b"
          size={0.075}
          sizeAttenuation
          transparent
          opacity={0}
          depthWrite={false}
        />
      </points>
      <points geometry={tier3Geom}>
        <pointsMaterial
          ref={tier3PtsRef}
          color="#7dd3fc"
          size={0.11}
          sizeAttenuation
          transparent
          opacity={0.15}
          depthWrite={false}
        />
      </points>
      <points geometry={tier2Geom}>
        <pointsMaterial
          ref={tier2PtsRef}
          color="#93c5fd"
          size={0.15}
          sizeAttenuation
          transparent
          opacity={0.55}
          depthWrite={false}
        />
      </points>
      <points geometry={tier1Geom}>
        <pointsMaterial
          color="#e2e8f0"
          size={0.22}
          sizeAttenuation
          transparent
          opacity={dimmed ? 0.45 : 0.92}
          depthWrite={false}
        />
      </points>

      {/* Clean non-overlapping Google Maps-style station labels */}
      {visibleLabels.map((st) => (
        <Html
          key={st.code}
          position={[st.x, st.y + 0.08, st.z]}
          center
          zIndexRange={[4, 0]}
          style={{ pointerEvents: onHover ? 'auto' : 'none' }}
        >
          <div
            onMouseEnter={(e) =>
              onHover?.({
                kind: 'station',
                x: e.clientX,
                y: e.clientY,
                code: st.code,
                name: st.name,
                state: st.state,
                tier: st.tier,
              })
            }
            onMouseMove={(e) =>
              onHover?.({
                kind: 'station',
                x: e.clientX,
                y: e.clientY,
                code: st.code,
                name: st.name,
                state: st.state,
                tier: st.tier,
              })
            }
            onMouseLeave={() => onHover?.(null)}
            className={`px-1.5 py-0.5 rounded whitespace-nowrap select-none cursor-default transition-colors ${
              st.tier === 1
                ? 'bg-slate-950/72 text-slate-100 text-[9px] font-semibold tracking-wide border border-slate-700/50 hover:border-sky-400/70'
                : st.tier === 2
                ? 'bg-slate-950/60 text-slate-300 text-[8.5px] font-medium border border-slate-800/40'
                : 'text-slate-400 text-[8px] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]'
            }`}
          >
            {st.tier === 1 ? (
              <span className="flex items-center gap-1">
                <span className="w-1 h-1 rounded-full bg-sky-400" />
                <span className="font-mono">{st.code}</span>
              </span>
            ) : (
              st.code
            )}
          </div>
        </Html>
      ))}
    </group>
  );
};
