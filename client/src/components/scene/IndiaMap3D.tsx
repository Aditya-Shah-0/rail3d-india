import React, { useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import type { GeoJsonCollection, GeoJsonFeature } from '../../types';
import {
  lonLatToShape,
  MAP_BASE_HEIGHT,
  ACTIVE_STATE_LIFT,
  ROUTE_STATE_LIFT,
} from '../../utils/geo';

interface IndiaMap3DProps {
  geojson: GeoJsonCollection;
  activeState: string | null;
  routeStates: Set<string>;
  accentColor: string;
}

interface StateMeshProps {
  feature: GeoJsonFeature;
  isActive: boolean;
  isOnRoute: boolean;
  accentColor: string;
  onHover: (name: string | null, pos?: [number, number, number]) => void;
}

function createShapesFromFeature(feature: GeoJsonFeature): THREE.Shape[] {
  const shapes: THREE.Shape[] = [];
  const geom = feature.geometry;

  const buildShape = (rings: number[][][]): THREE.Shape | null => {
    if (!rings.length || rings[0].length < 3) return null;
    const shape = new THREE.Shape();
    rings[0].forEach(([lon, lat], idx) => {
      const [x, y] = lonLatToShape(lon, lat);
      if (idx === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    });
    shape.closePath();

    for (let h = 1; h < rings.length; h++) {
      const holePts = rings[h];
      if (holePts.length < 3) continue;
      const hole = new THREE.Path();
      holePts.forEach(([lon, lat], idx) => {
        const [x, y] = lonLatToShape(lon, lat);
        if (idx === 0) hole.moveTo(x, y);
        else hole.lineTo(x, y);
      });
      hole.closePath();
      shape.holes.push(hole);
    }
    return shape;
  };

  if (geom.type === 'Polygon') {
    const s = buildShape(geom.coordinates);
    if (s) shapes.push(s);
  } else if (geom.type === 'MultiPolygon') {
    for (const poly of geom.coordinates) {
      const s = buildShape(poly);
      if (s) shapes.push(s);
    }
  }
  return shapes;
}

const StateMesh: React.FC<StateMeshProps> = ({
  feature,
  isActive,
  isOnRoute,
  accentColor,
  onHover,
}) => {
  const groupRef = useRef<THREE.Group>(null);
  const matRef = useRef<THREE.MeshStandardMaterial>(null);
  const edgeMatRef = useRef<THREE.LineBasicMaterial>(null);
  const [hovered, setHovered] = useState(false);

  const { geometry, edgeGeometry, centroid } = useMemo(() => {
    const shapes = createShapesFromFeature(feature);
    const geom = new THREE.ExtrudeGeometry(shapes, {
      depth: MAP_BASE_HEIGHT,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.025,
      bevelSegments: 1,
      curveSegments: 1,
    });
    geom.rotateX(-Math.PI / 2);
    geom.computeVertexNormals();
    geom.computeBoundingBox();

    const edges = new THREE.EdgesGeometry(geom, 24);
    const center = new THREE.Vector3();
    geom.boundingBox?.getCenter(center);

    return {
      geometry: geom,
      edgeGeometry: edges,
      centroid: [center.x, MAP_BASE_HEIGHT + 0.35, center.z] as [number, number, number],
    };
  }, [feature]);

  const targetColor = useMemo(() => {
    if (isActive) return new THREE.Color(accentColor).lerp(new THREE.Color('#0f172a'), 0.42);
    if (isOnRoute) return new THREE.Color('#1a2b4a');
    if (hovered) return new THREE.Color('#1c2a42');
    return new THREE.Color('#0c1322');
  }, [isActive, isOnRoute, hovered, accentColor]);

  const targetEmissive = useMemo(() => {
    if (isActive) return new THREE.Color(accentColor);
    if (isOnRoute) return new THREE.Color(accentColor).multiplyScalar(0.18);
    if (hovered) return new THREE.Color('#38bdf8').multiplyScalar(0.15);
    return new THREE.Color('#050914');
  }, [isActive, isOnRoute, hovered, accentColor]);

  const targetEdge = useMemo(() => {
    if (isActive) return new THREE.Color(accentColor).lerp(new THREE.Color('#ffffff'), 0.35);
    if (hovered) return new THREE.Color('#7dd3fc');
    if (isOnRoute) return new THREE.Color(accentColor).lerp(new THREE.Color('#475569'), 0.52);
    return new THREE.Color('#1f2f4d');
  }, [isActive, isOnRoute, hovered, accentColor]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const targetY = isActive
      ? ACTIVE_STATE_LIFT
      : isOnRoute
      ? ROUTE_STATE_LIFT
      : hovered
      ? 0.08
      : 0;

    if (groupRef.current) {
      groupRef.current.position.y = THREE.MathUtils.lerp(
        groupRef.current.position.y,
        targetY,
        dt * 5.5
      );
    }

    if (matRef.current) {
      matRef.current.color.lerp(targetColor, dt * 6);
      matRef.current.emissive.lerp(targetEmissive, dt * 6);
      const pulse = isActive ? 0.38 + Math.sin(state.clock.elapsedTime * 3.2) * 0.1 : isOnRoute ? 0.16 : 0.04;
      matRef.current.emissiveIntensity = THREE.MathUtils.lerp(
        matRef.current.emissiveIntensity,
        pulse,
        dt * 6
      );
    }

    if (edgeMatRef.current) {
      edgeMatRef.current.color.lerp(targetEdge, dt * 7);
    }
  });

  return (
    <group
      ref={groupRef}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
        onHover(feature.properties.name, centroid);
      }}
      onPointerOut={(e) => {
        e.stopPropagation();
        setHovered(false);
        onHover(null);
      }}
    >
      <mesh geometry={geometry} receiveShadow castShadow>
        <meshStandardMaterial
          ref={matRef}
          color="#0c1322"
          roughness={0.62}
          metalness={0.25}
          emissive="#050914"
          emissiveIntensity={0.04}
        />
      </mesh>
      <lineSegments geometry={edgeGeometry}>
        <lineBasicMaterial
          ref={edgeMatRef}
          color="#1f2f4d"
          transparent
          opacity={isActive ? 1 : isOnRoute ? 0.8 : 0.65}
        />
      </lineSegments>
    </group>
  );
};

export const IndiaMap3D: React.FC<IndiaMap3DProps> = ({
  geojson,
  activeState,
  routeStates,
  accentColor,
}) => {
  const [hoveredInfo, setHoveredInfo] = useState<{
    name: string;
    pos: [number, number, number];
  } | null>(null);

  const handleHover = (name: string | null, pos?: [number, number, number]) => {
    if (name && pos) setHoveredInfo({ name, pos });
    else setHoveredInfo(null);
  };

  return (
    <group name="india-map">
      {/* Dark atmospheric base plane + subtle radar grid */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.04, 0]} receiveShadow>
        <planeGeometry args={[120, 120]} />
        <meshStandardMaterial color="#04070f" roughness={0.95} metalness={0.1} />
      </mesh>

      <gridHelper
        args={[76, 38, '#132138', '#0a1222']}
        position={[0, -0.02, 0]}
      />

      {/* Subtle glowing compass halo rings beneath India */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]}>
        <ringGeometry args={[19.5, 19.58, 96]} />
        <meshBasicMaterial color="#1e3a5f" transparent opacity={0.35} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]}>
        <ringGeometry args={[24.0, 24.04, 96]} />
        <meshBasicMaterial color="#0f2744" transparent opacity={0.28} />
      </mesh>

      {/* Extruded Indian States */}
      {geojson.features.map((feat) => {
        const name = feat.properties.name;
        const isActive = activeState === name;
        const isOnRoute = routeStates.has(name);
        return (
          <StateMesh
            key={name}
            feature={feat}
            isActive={isActive}
            isOnRoute={isOnRoute}
            accentColor={accentColor}
            onHover={handleHover}
          />
        );
      })}

      {/* Hover label for inspecting any state */}
      {hoveredInfo && hoveredInfo.name !== activeState && (
        <Html
          position={[hoveredInfo.pos[0], hoveredInfo.pos[1] + 0.55, hoveredInfo.pos[2]]}
          center
          style={{ pointerEvents: 'none' }}
          zIndexRange={[5, 0]}
        >
          <div className="px-2 py-0.5 rounded bg-slate-950/90 border border-slate-700/70 text-[10px] font-medium tracking-wide text-slate-200 whitespace-nowrap shadow-lg backdrop-blur-md">
            {hoveredInfo.name}
          </div>
        </Html>
      )}
    </group>
  );
};
