import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import * as THREE from 'three';
import type { LiveTelemetry, TrainDetail, TrainStop } from '../../types';
import { ACTIVE_STATE_LIFT, lonLatToWorld, MAP_BASE_HEIGHT } from '../../utils/geo';
import { StationMarker3D } from './StationMarker3D';
import { MovingTrain3D } from './MovingTrain3D';

interface TrainRoute3DProps {
  selectedTrain: TrainDetail;
  progressRef: React.MutableRefObject<number>;
  telemetry: LiveTelemetry | null;
  selectedStation: TrainStop | null;
  onSelectStation: (stop: TrainStop) => void;
  trainPosRef: React.MutableRefObject<THREE.Vector3>;
}

const TRACK_Y = MAP_BASE_HEIGHT + ACTIVE_STATE_LIFT + 0.1;

function downsampleCoords(coords: [number, number][], maxPoints = 320): [number, number][] {
  if (coords.length <= maxPoints) return coords;
  const out: [number, number][] = [];
  const step = (coords.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i++) {
    out.push(coords[Math.round(i * step)]);
  }
  return out;
}

function buildCurveFromCoords(coords: [number, number][], yOffset = TRACK_Y): THREE.CatmullRomCurve3 {
  const clean = downsampleCoords(coords, 320);
  const pts = clean.map(([lon, lat]) => {
    const [x, z] = lonLatToWorld(lon, lat);
    return new THREE.Vector3(x, yOffset, z);
  });
  return new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.35);
}

export const TrainRoute3D: React.FC<TrainRoute3DProps> = ({
  selectedTrain,
  progressRef,
  telemetry,
  selectedStation,
  onSelectStation,
  trainPosRef,
}) => {
  const sleepersRef = useRef<THREE.InstancedMesh>(null);
  const [trailPts, setTrailPts] = useState<[number, number, number][]>([
    [0, TRACK_Y, 0],
    [0, TRACK_Y, 0.01],
  ]);
  const lastTrailProgress = useRef(-1);

  const { curve, baseTubeGeom, upcomingTubeGeom, stopPlacements, sleeperCount } = useMemo(() => {
    const rawCoords: [number, number][] =
      selectedTrain.trackCoordinates && selectedTrain.trackCoordinates.length >= 2
        ? selectedTrain.trackCoordinates
        : selectedTrain.stops.map((s) => [s.lon, s.lat]);

    const c = buildCurveFromCoords(rawCoords, TRACK_Y);
    const totalLen = c.getLength();
    const segs = Math.min(280, Math.max(80, Math.floor(totalLen * 10)));

    const baseTube = new THREE.TubeGeometry(c, segs, 0.018, 8, false);
    const upcomingTube = new THREE.TubeGeometry(c, segs, 0.0085, 8, false);

    // Sample curve points once for fast nearest-tangent lookup per station
    const samples = c.getPoints(200);
    const placements = selectedTrain.stops.map((stop, idx) => {
      const [wx, wz] = lonLatToWorld(stop.lon, stop.lat);
      let bestIdx = 0;
      let bestDistSq = Infinity;
      for (let i = 0; i < samples.length; i++) {
        const dx = samples[i].x - wx;
        const dz = samples[i].z - wz;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
      const u = Math.max(0.001, Math.min(0.999, bestIdx / Math.max(1, samples.length - 1)));
      const tan = c.getTangentAt(u);
      const angle = Math.atan2(tan.x, tan.z) - Math.PI / 2;
      return {
        stop,
        idx,
        position: [wx, TRACK_Y - 0.02, wz] as [number, number, number],
        angle,
      };
    });

    const count = Math.min(460, Math.max(40, Math.floor(totalLen * 6)));
    return {
      curve: c,
      baseTubeGeom: baseTube,
      upcomingTubeGeom: upcomingTube,
      stopPlacements: placements,
      sleeperCount: count,
    };
  }, [selectedTrain]);

  // Populate railroad sleeper cross-ties via InstancedMesh
  useEffect(() => {
    const mesh = sleepersRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    const pos = new THREE.Vector3();
    const tan = new THREE.Vector3();
    const look = new THREE.Vector3();

    for (let i = 0; i < sleeperCount; i++) {
      const u = i / Math.max(1, sleeperCount - 1);
      curve.getPointAt(u, pos);
      curve.getTangentAt(u, tan);
      dummy.position.set(pos.x, pos.y - 0.015, pos.z);
      look.copy(dummy.position).add(tan);
      dummy.lookAt(look);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, [curve, sleeperCount]);

  // Update glowing traversed trail smoothly behind the train
  useFrame(() => {
    const p = Math.max(0.004, Math.min(1, progressRef.current));
    if (Math.abs(p - lastTrailProgress.current) < 0.004) return;
    lastTrailProgress.current = p;
    const segs = 64;
    const pts: [number, number, number][] = [];
    for (let i = 0; i <= segs; i++) {
      const u = (i / segs) * p;
      const pt = curve.getPointAt(u);
      pts.push([pt.x, pt.y + 0.045, pt.z]);
    }
    setTrailPts(pts);
  });

  useEffect(() => {
    lastTrailProgress.current = -1;
  }, [selectedTrain]);

  useEffect(() => {
    return () => {
      baseTubeGeom.dispose();
      upcomingTubeGeom.dispose();
    };
  }, [baseTubeGeom, upcomingTubeGeom]);

  const getStopRole = (stop: TrainStop, idx: number) => {
    if (idx === 0) return 'origin' as const;
    if (idx === selectedTrain.stops.length - 1) return 'destination' as const;
    if (telemetry?.nextStation?.code === stop.code || telemetry?.nextStationCode === stop.code) {
      return 'next' as const;
    }
    if (
      telemetry?.previousStation?.code === stop.code ||
      telemetry?.currentStationCode === stop.code
    ) {
      return 'previous' as const;
    }
    if (
      telemetry?.distanceCoveredKm !== null &&
      telemetry?.distanceCoveredKm !== undefined &&
      stop.distanceKm <= telemetry.distanceCoveredKm
    ) {
      return 'passed' as const;
    }
    return 'upcoming' as const;
  };

  return (
    <group name="train-routes">
      {/* Dark track ballast bed */}
      <mesh geometry={baseTubeGeom} receiveShadow>
        <meshStandardMaterial color="#0f172a" roughness={0.75} metalness={0.35} />
      </mesh>

      {/* Railroad cross-tie sleepers */}
      <instancedMesh ref={sleepersRef} args={[undefined, undefined, sleeperCount]}>
        <boxGeometry args={[0.06, 0.007, 0.012]} />
        <meshStandardMaterial color="#334155" roughness={0.7} metalness={0.4} />
      </instancedMesh>

      {/* Glowing upcoming rail corridor */}
      <mesh geometry={upcomingTubeGeom}>
        <meshBasicMaterial color={selectedTrain.color} transparent opacity={0.45} />
      </mesh>

      {/* Bright traversed trail behind the train */}
      <Line
        points={trailPts}
        color={selectedTrain.color}
        lineWidth={3.4}
        transparent
        opacity={0.95}
      />

      {/* Always-visible Start/End Terminuses + Zoom-LOD Intermediate Stations */}
      {stopPlacements.map(({ stop, idx, position, angle }) => (
        <StationMarker3D
          key={`${stop.code}-${idx}`}
          stop={stop}
          position={position}
          tangentAngle={angle}
          role={getStopRole(stop, idx)}
          accentColor={selectedTrain.color}
          isSelected={selectedStation?.code === stop.code}
          onSelect={onSelectStation}
        />
      ))}

      {/* Animated articulated 3D train */}
      <MovingTrain3D
        curve={curve}
        progressRef={progressRef}
        trainColor={selectedTrain.color}
        trainType={selectedTrain.type}
        trainPosRef={trainPosRef}
      />
    </group>
  );
};
