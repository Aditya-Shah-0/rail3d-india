import React, { useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import type { HoverPayload, NetworkStationTuple, RailEdgeTuple } from '../../types';
import { lonLatToWorld, MAP_BASE_HEIGHT, ROUTE_STATE_LIFT, worldToLonLat } from '../../utils/geo';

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

function shortenStationName(name: string): string {
  return name
    .replace(/\s+Junction$/i, ' Jn')
    .replace(/\s+Terminus$/i, ' Term')
    .replace(/\s+Cantonment$/i, ' Cantt')
    .replace(/\s+Central$/i, ' Ctrl');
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

  const [visibleLabels, setVisibleLabels] = useState<IndexedStation[]>([]);
  const [altLevel, setAltLevel] = useState<number>(30);
  const lastCheckRef = useRef(0);
  const lastMongoQueryRef = useRef<string>('');
  const mongoStationsRef = useRef<IndexedStation[]>([]);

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

  // Index stations & split into 3-tier GPU Points geometries (1=Hub, 2=City/Metro, 3=Local/Halt)
  const { indexedStations, tier1Geom, tier2Geom, tier3Geom } = useMemo(() => {
    const t1: number[] = [];
    const t2: number[] = [];
    const t3: number[] = [];
    const list: IndexedStation[] = [];

    for (let i = 0; i < stations.length; i++) {
      const [code, name, lon, lat, state, rawTier] = stations[i];
      const tier = rawTier <= 1 ? 1 : rawTier === 2 ? 2 : 3;
      const [x, z] = lonLatToWorld(lon, lat);
      const y = NET_Y + 0.025;
      if (tier === 1) t1.push(x, y + 0.015, z);
      else if (tier === 2) t2.push(x, y + 0.01, z);
      else t3.push(x, y, z);

      if (tier <= 2) {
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
    };
  }, [stations]);

  // Query MongoDB Atlas for exact viewport stations when zoomed in close (small/medium halts!)
  const fetchViewportStations = (hitX: number, hitZ: number, radiusWorld: number, maxTier: number) => {
    const [minLon, maxLat] = worldToLonLat(hitX - radiusWorld, hitZ - radiusWorld);
    const [maxLon, minLat] = worldToLonLat(hitX + radiusWorld, hitZ + radiusWorld);
    const bucketKey = `${maxTier}|${Math.round(minLon * 2)}|${Math.round(minLat * 2)}|${Math.round(maxLon * 2)}|${Math.round(maxLat * 2)}`;
    if (bucketKey === lastMongoQueryRef.current) return;
    lastMongoQueryRef.current = bucketKey;

    fetch(
      `/api/map/stations?minLon=${minLon.toFixed(3)}&minLat=${minLat.toFixed(3)}&maxLon=${maxLon.toFixed(3)}&maxLat=${maxLat.toFixed(3)}&maxTier=${maxTier}&limit=90`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data?.stations?.length) return;
        mongoStationsRef.current = data.stations.map(
          (s: { code: string; name: string; state: string; tier: number; lon: number; lat: number }) => {
            const [x, z] = lonLatToWorld(s.lon, s.lat);
            return {
              code: s.code,
              name: s.name,
              state: s.state || '',
              tier: s.tier,
              x,
              y: NET_Y + 0.055,
              z,
            };
          }
        );
      })
      .catch(() => {
        // Silently keep local station index if offline
      });
  };

  useFrame(() => {
    camera.getWorldDirection(camTargetDir);
    const alt = Math.max(0.5, camera.position.y);
    const baseDim = dimmed ? 0.36 : 1.0;

    // Smooth Google Maps-style zoom fade for network lines & station dot tiers
    if (trunkMatRef.current) {
      trunkMatRef.current.opacity = THREE.MathUtils.clamp(0.46 + (34 - alt) * 0.006, 0.25, 0.74) * baseDim;
    }
    if (branchMatRef.current) {
      branchMatRef.current.opacity = THREE.MathUtils.clamp((26 - alt) / 22, 0.14, 0.45) * baseDim;
    }
    if (tier2PtsRef.current) {
      tier2PtsRef.current.opacity = THREE.MathUtils.clamp((26 - alt) / 10, 0.14, 0.88) * baseDim;
    }
    if (tier3PtsRef.current) {
      tier3PtsRef.current.opacity = THREE.MathUtils.clamp((13 - alt) / 5.5, 0.0, 0.72) * baseDim;
    }

    const now = performance.now();
    if (now - lastCheckRef.current < 180) return;
    lastCheckRef.current = now;
    setAltLevel(alt);

    const ray = new THREE.Ray(camera.position, camTargetDir);
    const hitPt = ray.intersectPlane(groundPlane, camHit) || camera.position;

    // 3-Tier Google Maps-style Zoom Hierarchy:
    //   Low zoom (India view, alt >= 19)  -> Tier 1 zonal hubs (Delhi, Mumbai, Howrah, Guwahati, Dibrugarh)
    //   Med zoom (city view, alt 9..19)   -> Tier 2 metro stations (Kolkata -> Sealdah, Chitpur, Shalimar)
    //   High zoom (local view, alt < 9)   -> Tier 3 halt/village stations (Chabua, Margherita, etc.)
    const maxTier = alt < 9 ? 3 : alt < 19 ? 2 : 1;
    const maxRadius = alt < 5.5 ? 4.8 : alt < 10 ? 7.5 : alt < 19 ? 15 : 44;
    const maxLabels = dimmed ? 8 : alt < 6 ? 26 : alt < 11 ? 22 : alt < 19 ? 18 : 16;
    const minSpacingSq =
      alt < 5.5 ? 0.48 * 0.48 : alt < 10 ? 0.95 * 0.95 : alt < 19 ? 1.65 * 1.65 : 2.8 * 2.8;

    // Fetch exact viewport Tier-2/Tier-3 stations from MongoDB Atlas when zoomed into city/local view
    if (alt < 12 && !dimmed) {
      fetchViewportStations(hitPt.x, hitPt.z, maxRadius + 1.5, maxTier);
    }

    const poolMap = new Map<string, IndexedStation>();
    for (let i = 0; i < indexedStations.length; i++) {
      const s = indexedStations[i];
      if (s.tier <= Math.min(2, maxTier)) poolMap.set(s.code, s);
    }
    if (alt < 12) {
      for (let i = 0; i < mongoStationsRef.current.length; i++) {
        const s = mongoStationsRef.current[i];
        if (s.tier <= maxTier) poolMap.set(s.code, s);
      }
    }

    const candidates: { s: IndexedStation; score: number }[] = [];
    for (const s of poolMap.values()) {
      const dist = Math.hypot(s.x - hitPt.x, s.z - hitPt.z);
      if (dist > maxRadius && s.tier > 1) continue;
      candidates.push({ s, score: s.tier * 5.2 + dist * 0.72 });
    }
    candidates.sort((a, b) => a.score - b.score);

    // Greedy non-overlapping spatial decluttering (clean Google Maps labels!)
    const chosen: IndexedStation[] = [];
    for (let i = 0; i < candidates.length && chosen.length < maxLabels; i++) {
      const cand = candidates[i].s;
      let overlaps = false;
      for (let j = 0; j < chosen.length; j++) {
        const c2 = chosen[j];
        if ((cand.x - c2.x) ** 2 + (cand.z - c2.z) ** 2 < minSpacingSq) {
          overlaps = true;
          break;
        }
      }
      if (!overlaps) chosen.push(cand);
    }

    setVisibleLabels(chosen);
  });

  // Switch cleanly from compact codes (high altitude) to full readable station names (zoomed in, Google Maps style!)
  const showFullNames = altLevel < 20;

  return (
    <group name="india-rail-network">
      {/* Real Indian Railways Branch Corridors */}
      <lineSegments geometry={branchGeom}>
        <lineBasicMaterial
          ref={branchMatRef}
          color="#1e3a5f"
          transparent
          opacity={0.22}
          depthWrite={false}
        />
      </lineSegments>

      {/* Real Indian Railways Trunk / Mainline Corridors */}
      <lineSegments geometry={trunkGeom}>
        <lineBasicMaterial
          ref={trunkMatRef}
          color="#3b6ea5"
          transparent
          opacity={0.48}
          depthWrite={false}
        />
      </lineSegments>

      {/* Exact-Coordinate 3-Tier Station Nodes (all 8,697 Indian stations!) */}
      <points geometry={tier3Geom}>
        <pointsMaterial
          ref={tier3PtsRef}
          color="#64748b"
          size={0.08}
          sizeAttenuation
          transparent
          opacity={0}
          depthWrite={false}
        />
      </points>
      <points geometry={tier2Geom}>
        <pointsMaterial
          ref={tier2PtsRef}
          color="#93c5fd"
          size={0.14}
          sizeAttenuation
          transparent
          opacity={0.45}
          depthWrite={false}
        />
      </points>
      <points geometry={tier1Geom}>
        <pointsMaterial
          color="#e2e8f0"
          size={0.21}
          sizeAttenuation
          transparent
          opacity={dimmed ? 0.42 : 0.92}
          depthWrite={false}
        />
      </points>

      {/* Google Maps-style Zoom-to-Reveal Station Name Labels */}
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
                ? 'bg-slate-950/78 text-slate-100 text-[9.5px] font-semibold tracking-wide border border-slate-700/60 hover:border-sky-400/70'
                : st.tier === 2
                ? 'bg-slate-950/65 text-slate-200 text-[9px] font-medium border border-slate-800/50 hover:border-sky-400/50'
                : st.tier === 3
                ? 'text-sky-200/90 text-[8.5px] font-medium drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]'
                : 'text-slate-300/85 text-[8px] drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]'
            }`}
          >
            {st.tier === 1 ? (
              <span className="flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                <span>{showFullNames ? shortenStationName(st.name) : st.code}</span>
              </span>
            ) : showFullNames ? (
              <span>{shortenStationName(st.name)}</span>
            ) : (
              <span className="font-mono">{st.code}</span>
            )}
          </div>
        </Html>
      ))}
    </group>
  );
};
