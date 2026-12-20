import React, { useEffect, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, Stars } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type {
  ActiveTrainItem,
  GeoJsonCollection,
  HoverPayload,
  LiveTelemetry,
  NetworkStationTuple,
  RailEdgeTuple,
  TrainDetail,
  TrainStop,
} from '../../types';
import { lonLatToWorld } from '../../utils/geo';
import { IndiaMap3D } from './IndiaMap3D';
import { RailNetworkLayer3D } from './RailNetworkLayer3D';
import { ActiveTrainsLayer3D } from './ActiveTrainsLayer3D';
import { TrainRoute3D } from './TrainRoute3D';

export type CameraMode = 'overview' | 'topdown' | 'horizon' | 'follow' | 'station' | 'free';

interface Scene3DProps {
  geojson: GeoJsonCollection;
  networkStations: NetworkStationTuple[];
  railEdges: RailEdgeTuple[];
  activeTrains: ActiveTrainItem[];
  selectedTrain: TrainDetail | null;
  progressRef: React.MutableRefObject<number>;
  telemetry: LiveTelemetry | null;
  routeStates: Set<string>;
  selectedStation: TrainStop | null;
  onSelectStation: (stop: TrainStop) => void;
  onSelectActiveTrain: (trainNumber: string) => void;
  onHover: (payload: HoverPayload | null) => void;
  cameraMode: CameraMode;
  onCameraModeChange: (mode: CameraMode) => void;
  resetTrigger: number;
  onAdvanceProgress: (dt: number) => void;
}

const OVERVIEW_POS = new THREE.Vector3(-1.5, 29.5, 24.5);
const OVERVIEW_TARGET = new THREE.Vector3(-1.0, 0.2, 0.8);

const TOPDOWN_POS = new THREE.Vector3(-1.0, 42, 0.6);
const TOPDOWN_TARGET = new THREE.Vector3(-1.0, 0.2, 0.5);

const HORIZON_POS = new THREE.Vector3(-1.5, 6.2, 26.5);
const HORIZON_TARGET = new THREE.Vector3(-0.5, 0.6, 0.0);

interface CameraControllerProps {
  cameraMode: CameraMode;
  onCameraModeChange: (mode: CameraMode) => void;
  trainPosRef: React.MutableRefObject<THREE.Vector3>;
  selectedStation: TrainStop | null;
  resetTrigger: number;
}

const CameraController: React.FC<CameraControllerProps> = ({
  cameraMode,
  onCameraModeChange,
  trainPosRef,
  selectedStation,
  resetTrigger,
}) => {
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const { camera } = useThree();
  const desiredPos = useRef(OVERVIEW_POS.clone());
  const desiredTarget = useRef(OVERVIEW_TARGET.clone());
  const animating = useRef(false);
  const initialized = useRef(false);

  useEffect(() => {
    if (!initialized.current && controlsRef.current) {
      camera.position.copy(OVERVIEW_POS);
      controlsRef.current.target.copy(OVERVIEW_TARGET);
      controlsRef.current.update();
      initialized.current = true;
    }
  }, [camera]);

  useEffect(() => {
    if (!initialized.current) return;
    desiredPos.current.copy(OVERVIEW_POS);
    desiredTarget.current.copy(OVERVIEW_TARGET);
    animating.current = true;
  }, [resetTrigger]);

  useEffect(() => {
    if (!initialized.current) return;
    if (cameraMode === 'overview') {
      desiredPos.current.copy(OVERVIEW_POS);
      desiredTarget.current.copy(OVERVIEW_TARGET);
      animating.current = true;
    } else if (cameraMode === 'topdown') {
      desiredPos.current.copy(TOPDOWN_POS);
      desiredTarget.current.copy(TOPDOWN_TARGET);
      animating.current = true;
    } else if (cameraMode === 'horizon') {
      desiredPos.current.copy(HORIZON_POS);
      desiredTarget.current.copy(HORIZON_TARGET);
      animating.current = true;
    } else if (cameraMode === 'station' && selectedStation) {
      const [x, z] = lonLatToWorld(selectedStation.lon, selectedStation.lat);
      desiredTarget.current.set(x, 0.9, z);
      desiredPos.current.set(x + 0.7, 1.45, z + 1.0);
      animating.current = true;
    } else if (cameraMode === 'follow' || cameraMode === 'free') {
      animating.current = false;
    }
  }, [cameraMode, selectedStation]);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const dt = Math.min(delta, 0.05);

    if (cameraMode === 'follow') {
      const p = trainPosRef.current;
      desiredTarget.current.set(p.x, p.y, p.z);
      desiredPos.current.set(p.x + 0.45, p.y + 0.95, p.z + 1.25);
      camera.position.lerp(desiredPos.current, dt * 3.0);
      controls.target.lerp(desiredTarget.current, dt * 4.5);
      controls.update();
    } else if (animating.current) {
      camera.position.lerp(desiredPos.current, dt * 4.2);
      controls.target.lerp(desiredTarget.current, dt * 4.6);
      controls.update();
      if (
        camera.position.distanceTo(desiredPos.current) < 0.08 &&
        controls.target.distanceTo(desiredTarget.current) < 0.08
      ) {
        animating.current = false;
      }
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      enableRotate
      enableZoom
      enablePan
      screenSpacePanning={false}
      rotateSpeed={0.95}
      zoomSpeed={1.05}
      panSpeed={1.15}
      minDistance={0.55}
      maxDistance={68}
      minPolarAngle={0.02}
      maxPolarAngle={Math.PI / 2 - 0.02}
      mouseButtons={{
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.PAN,
      }}
      touches={{
        ONE: THREE.TOUCH.ROTATE,
        TWO: THREE.TOUCH.DOLLY_PAN,
      }}
      onStart={() => {
        animating.current = false;
        if (cameraMode !== 'free') {
          onCameraModeChange('free');
        }
      }}
    />
  );
};

const SimulationTicker: React.FC<{ onAdvanceProgress: (dt: number) => void }> = ({
  onAdvanceProgress,
}) => {
  useFrame((_, delta) => {
    onAdvanceProgress(Math.min(delta, 0.05));
  });
  return null;
};

export const Scene3D: React.FC<Scene3DProps> = ({
  geojson,
  networkStations,
  railEdges,
  activeTrains,
  selectedTrain,
  progressRef,
  telemetry,
  routeStates,
  selectedStation,
  onSelectStation,
  onSelectActiveTrain,
  onHover,
  cameraMode,
  onCameraModeChange,
  resetTrigger,
  onAdvanceProgress,
}) => {
  const trainPosRef = useRef(new THREE.Vector3(0, 0.9, 0));
  const accentColor = selectedTrain?.color || '#f97316';

  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{
        position: [OVERVIEW_POS.x, OVERVIEW_POS.y, OVERVIEW_POS.z],
        fov: 42,
        near: 0.1,
        far: 240,
      }}
      gl={{
        antialias: true,
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.15,
      }}
      className="w-full h-full cursor-grab active:cursor-grabbing"
      onPointerMissed={() => onHover(null)}
    >
      <color attach="background" args={['#050811']} />
      <fog attach="fog" args={['#050811', 48, 120]} />

      <Stars radius={78} depth={35} count={800} factor={2.1} saturation={0.12} fade speed={0.2} />

      {/* Refined dark studio lighting */}
      <ambientLight intensity={0.46} color="#93c5fd" />
      <hemisphereLight args={['#38bdf8', '#020617', 0.5]} />
      <directionalLight
        position={[18, 28, 20]}
        intensity={1.25}
        color="#e2e8f0"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-22}
        shadow-camera-right={22}
        shadow-camera-top={22}
        shadow-camera-bottom={-22}
      />
      <directionalLight position={[-18, 12, -16]} intensity={0.55} color="#38bdf8" />

      <SimulationTicker onAdvanceProgress={onAdvanceProgress} />

      {/* Extruded 3D India Map */}
      <IndiaMap3D
        geojson={geojson}
        activeState={selectedTrain ? telemetry?.currentState ?? null : null}
        routeStates={routeStates}
        accentColor={accentColor}
      />

      {/* Exact-Coordinate Google Maps-style Indian Railways Network (9,537 segments + 8,697 stations) */}
      {railEdges.length > 0 && networkStations.length > 0 && (
        <RailNetworkLayer3D
          stations={networkStations}
          edges={railEdges}
          dimmed={Boolean(selectedTrain)}
          onHover={onHover}
        />
      )}

      {/* DEFAULT VIEW: All currently active/moving trains across India */}
      {!selectedTrain && activeTrains.length > 0 && (
        <ActiveTrainsLayer3D
          trains={activeTrains}
          onHover={onHover}
          onSelectTrain={onSelectActiveTrain}
        />
      )}

      {/* FOCUSED VIEW: Selected train route + unique compact START/END + Vande Bharat Sleeper 3D model */}
      {selectedTrain && (
        <TrainRoute3D
          selectedTrain={selectedTrain}
          progressRef={progressRef}
          telemetry={telemetry}
          selectedStation={selectedStation}
          onSelectStation={onSelectStation}
          trainPosRef={trainPosRef}
        />
      )}

      {/* Free-Tilt 360° Orbit Controls */}
      <CameraController
        cameraMode={cameraMode}
        onCameraModeChange={onCameraModeChange}
        trainPosRef={trainPosRef}
        selectedStation={selectedStation}
        resetTrigger={resetTrigger}
      />
    </Canvas>
  );
};
