import { Html } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { WorldRuntime } from '../core/runtime/WorldRuntime';
import { ProjectionGestureAffordance } from '../core/document/schema';
import { useAppStore } from '../ui/store';
import {
  buildProjectionGestureCommand,
  projectionGestureFrictionValue,
  projectionGestureMagnitude,
  projectionGestureScreenVector,
  ProjectionGestureTrace,
  ScreenPoint
} from '../adapters/input/ProjectionGestureAdapter';
import './ProjectionGestureOverlay.css';
import { isProjectedAnchorOccluded } from '../adapters/input/EntityInteractionPolicy';

type ProjectedAnchor = Readonly<{
  x: number;
  y: number;
  ndcZ: number;
  visible: boolean;
}>;

type ActiveGesture = Readonly<{
  affordance: ProjectionGestureAffordance;
  visualAnchor: ProjectedAnchor;
  trace: ProjectionGestureTrace;
  pointerId: number;
  currentFriction?: number;
}>;

function sameAnchors(a: Readonly<Record<string, ProjectedAnchor>>, b: Readonly<Record<string, ProjectedAnchor>>): boolean {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every(key => {
    const left = a[key];
    const right = b[key];
    return right
      && left.visible === right.visible
      && Math.abs(left.x - right.x) < 0.5
      && Math.abs(left.y - right.y) < 0.5
      && Math.abs(left.ndcZ - right.ndcZ) < 0.001;
  });
}

export function ProjectionGestureOverlay({ runtime }: { runtime: WorldRuntime }) {
  const { camera, gl, scene } = useThree();
  const interactionMode = useAppStore(state => state.interactionMode);
  const [anchors, setAnchors] = useState<Readonly<Record<string, ProjectedAnchor>>>({});
  const [active, setActive] = useState<ActiveGesture | null>(null);
  const activeRef = useRef<ActiveGesture | null>(null);

  const updateActive = (next: ActiveGesture | null) => {
    activeRef.current = next;
    setActive(next);
  };

  const affordances = Object.values(runtime.document.entities).flatMap(entity =>
    (entity.affordances || []).filter(
      (affordance): affordance is ProjectionGestureAffordance => affordance.type === 'projection-gesture'
    )
  );

  useFrame(() => {
    if (interactionMode !== 'interact') return;
    const rect = gl.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const next: Record<string, ProjectedAnchor> = {};
    for (const affordance of affordances) {
      const transform = runtime.physics?.getTransform(affordance.anchorEntityId);
      const entity = runtime.document.entities[affordance.anchorEntityId];
      const position = transform?.position || entity?.transform?.position;
      if (!position) continue;
      const offset = new THREE.Vector3(...affordance.anchorOffsetMeters);
      if (affordance.anchorSpace === 'entity-local') {
        const rotation = transform?.rotation || (
          entity?.transform?.rotation?.type === 'quaternion'
            ? entity.transform.rotation.value
            : [0, 0, 0, 1] as const
        );
        offset.applyQuaternion(new THREE.Quaternion(...rotation));
      }
      const worldAnchor = new THREE.Vector3(
        position[0] + offset.x,
        position[1] + offset.y,
        position[2] + offset.z
      );
      const projected = worldAnchor.clone().project(camera);
      const targetDistance = camera.position.distanceTo(worldAnchor);
      const direction = worldAnchor.clone().sub(camera.position).normalize();
      const raycaster = new THREE.Raycaster(camera.position, direction, 0, targetDistance);
      const occluded = isProjectedAnchorOccluded(
        raycaster.intersectObjects(scene.children, true).map(intersection => ({
          distance: intersection.distance,
          entityId: intersection.object.userData.entityId,
          pointerOccluder: intersection.object.userData.pointerOccluder
        })),
        targetDistance,
        affordance.anchorEntityId
      );
      next[affordance.id] = {
        x: (projected.x + 1) * rect.width / 2,
        y: (1 - projected.y) * rect.height / 2,
        ndcZ: projected.z,
        visible: projected.z >= -1 && projected.z <= 1 && !occluded
      };
    }
    setAnchors(previous => sameAnchors(previous, next) ? previous : next);
  });

  const canvasPoint = (clientX: number, clientY: number): ScreenPoint => {
    const rect = gl.domElement.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  const currentFriction = (affordance: ProjectionGestureAffordance): number | undefined => {
    const entity = runtime.document.entities[affordance.targetEntityId];
    const collider = entity?.capabilities.find(capability => capability.type === 'physics.collider');
    return collider?.type === 'physics.collider' ? collider.friction : undefined;
  };

  const handlePoint = (affordance: ProjectionGestureAffordance, anchor: ProjectedAnchor): ScreenPoint => {
    if (affordance.action.type !== 'set-friction-coefficient') return anchor;
    const coefficient = currentFriction(affordance) ?? affordance.action.minimumCoefficient;
    const normalized = (coefficient - affordance.action.minimumCoefficient)
      / (affordance.action.maximumCoefficient - affordance.action.minimumCoefficient);
    return { x: anchor.x, y: anchor.y - 42 - normalized * 58 };
  };

  const beginGesture = (
    event: React.PointerEvent<SVGCircleElement>,
    affordance: ProjectionGestureAffordance,
    visualAnchor: ProjectedAnchor
  ) => {
    if (useAppStore.getState().activePointerInteraction) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const start = affordance.action.type === 'set-friction-coefficient'
      ? handlePoint(affordance, visualAnchor)
      : canvasPoint(event.clientX, event.clientY);
    updateActive({
      affordance,
      visualAnchor,
      trace: { origin: start, points: [start] },
      pointerId: event.pointerId,
      currentFriction: currentFriction(affordance)
    });
    const store = useAppStore.getState();
    store.setSelectedEntityId(affordance.anchorEntityId);
    store.setActivePointerInteraction({ kind: 'projection-gesture', entityId: affordance.anchorEntityId });
    store.setIsTransforming(true);
  };

  const moveGesturePoint = (pointerId: number, clientX: number, clientY: number) => {
    const current = activeRef.current;
    if (!current || pointerId !== current.pointerId) return;
    let point = canvasPoint(clientX, clientY);
    if (current.affordance.gesture.axis === 'vertical') {
      point = { x: current.trace.origin.x, y: point.y };
    }
    const last = current.trace.points.at(-1) || current.trace.origin;
    const minimumDistance = current.affordance.gesture.kind === 'path'
      ? current.affordance.gesture.minimumSampleDistancePixels
      : 0;
    if (Math.hypot(point.x - last.x, point.y - last.y) < minimumDistance) return;
    updateActive({ ...current, trace: { ...current.trace, points: [...current.trace.points, point] } });
  };

  const moveGesture = (event: React.PointerEvent<SVGCircleElement>) => {
    if (!activeRef.current || event.pointerId !== activeRef.current.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    moveGesturePoint(event.pointerId, event.clientX, event.clientY);
  };

  const screenVectorToWorld = (screenVector: ScreenPoint, anchor: ProjectedAnchor): [number, number, number] => {
    const rect = gl.domElement.getBoundingClientRect();
    const unproject = (point: ScreenPoint) => new THREE.Vector3(
      point.x / rect.width * 2 - 1,
      1 - point.y / rect.height * 2,
      anchor.ndcZ
    ).unproject(camera);
    const origin = unproject({ x: anchor.x, y: anchor.y });
    const endpoint = unproject({ x: anchor.x + screenVector.x, y: anchor.y + screenVector.y });
    const direction = endpoint.sub(origin);
    return [direction.x, direction.y, direction.z];
  };

  const finishGesturePoint = (pointerId: number, clientX: number, clientY: number) => {
    const current = activeRef.current;
    if (!current || pointerId !== current.pointerId) return;

    let endpoint = canvasPoint(clientX, clientY);
    if (current.affordance.gesture.axis === 'vertical') {
      endpoint = { x: current.trace.origin.x, y: endpoint.y };
    }
    const trace = { ...current.trace, points: [...current.trace.points, endpoint] };
    const magnitude = projectionGestureMagnitude(current.affordance, trace);
    if (magnitude > 0.015 || current.affordance.action.type === 'set-friction-coefficient') {
      const vector = projectionGestureScreenVector(current.affordance, trace);
      const worldDirection = screenVectorToWorld(vector, current.visualAnchor);
      runtime.dispatchCommand(buildProjectionGestureCommand(current.affordance, runtime.document, trace, worldDirection));
      if (current.affordance.action.type === 'set-linear-velocity') {
        runtime.start();
        useAppStore.getState().setIsPlaying(true);
      }
    }
    updateActive(null);
    const store = useAppStore.getState();
    store.setIsTransforming(false);
    store.clearActivePointerInteraction('projection-gesture');
  };

  const finishGesture = (event: React.PointerEvent<SVGCircleElement>) => {
    if (!activeRef.current || event.pointerId !== activeRef.current.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    finishGesturePoint(event.pointerId, event.clientX, event.clientY);
  };

  // Pointer capture is not equally reliable across SVG/browser combinations.
  // Window listeners make the draw gesture durable even when the pointer leaves
  // the handle or a fast drag completes before React renders another frame.
  useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      if (!activeRef.current) return;
      event.preventDefault();
      moveGesturePoint(event.pointerId, event.clientX, event.clientY);
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!activeRef.current) return;
      finishGesturePoint(event.pointerId, event.clientX, event.clientY);
    };
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  });

  useEffect(() => () => {
    const store = useAppStore.getState();
    if (store.activePointerInteraction?.kind === 'projection-gesture') {
      store.setIsTransforming(false);
      store.clearActivePointerInteraction('projection-gesture');
    }
  }, []);

  if (interactionMode !== 'interact' || affordances.length === 0) return null;

  const renderActiveGesture = () => {
    if (!active) return null;
    const { affordance, visualAnchor, trace } = active;
    const endpoint = trace.points.at(-1) || trace.origin;
    const magnitude = projectionGestureMagnitude(affordance, trace);
    const value = affordance.action.type === 'set-friction-coefficient'
      ? projectionGestureFrictionValue(affordance, trace, active.currentFriction ?? affordance.action.minimumCoefficient)
      : magnitude * affordance.action.maxSpeedMetersPerSecond;

    if (affordance.gesture.kind === 'path') {
      const points = [trace.origin, ...trace.points].map(point => `${point.x},${point.y}`).join(' ');
      return (
        <>
          <polyline className="projection-gesture__path" points={points} style={{ stroke: affordance.feedback.color }} />
          <circle cx={endpoint.x} cy={endpoint.y} r={12} fill={affordance.feedback.color} className="projection-gesture__active-handle" />
          <GestureValueLabel x={endpoint.x} y={endpoint.y} label={affordance.feedback.label} value={value} unit={affordance.feedback.valueUnit} />
        </>
      );
    }

    const lineStart = affordance.action.type === 'set-linear-velocity' && affordance.action.response === 'opposes-drag'
      ? endpoint
      : { x: visualAnchor.x, y: visualAnchor.y };
    const lineEnd = affordance.action.type === 'set-linear-velocity' && affordance.action.response === 'opposes-drag'
      ? { x: visualAnchor.x, y: visualAnchor.y }
      : endpoint;
    return (
      <>
        <line
          x1={lineStart.x} y1={lineStart.y} x2={lineEnd.x} y2={lineEnd.y}
          className="projection-gesture__vector projection-gesture__vector--active"
          style={{ stroke: affordance.feedback.color }}
          markerEnd={`url(#projection-arrow-${affordance.id})`}
        />
        <circle cx={endpoint.x} cy={endpoint.y} r={12} fill={affordance.feedback.color} className="projection-gesture__active-handle" />
        <GestureValueLabel x={endpoint.x} y={endpoint.y} label={affordance.feedback.label} value={value} unit={affordance.feedback.valueUnit} />
      </>
    );
  };

  return (
    <Html
      fullscreen
      zIndexRange={[700, 681]}
      calculatePosition={() => [gl.domElement.clientWidth / 2, gl.domElement.clientHeight / 2]}
      style={{ pointerEvents: 'none' }}
    >
      <div className="projection-gesture-layer" data-testid="projection-gesture-layer">
        <svg width="100%" height="100%" aria-label="Direct simulation gestures">
          <defs>
            {affordances.map(affordance => (
              <marker key={affordance.id} id={`projection-arrow-${affordance.id}`} markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto" markerUnits="strokeWidth">
                <path d="M0,0 L0,6 L7,3 z" fill={affordance.feedback.color} />
              </marker>
            ))}
          </defs>
          {!active && affordances.map(affordance => {
            const anchor = anchors[affordance.id];
            if (!anchor?.visible) return null;
            const handle = handlePoint(affordance, anchor);
            const isPath = affordance.gesture.kind === 'path';
            const lineStart = affordance.action.type === 'set-linear-velocity' && affordance.action.response === 'opposes-drag'
              ? { x: anchor.x - 58, y: anchor.y + 10 }
              : { x: anchor.x, y: anchor.y };
            const lineEnd = affordance.action.type === 'set-linear-velocity' && affordance.action.response === 'opposes-drag'
              ? { x: anchor.x, y: anchor.y }
              : handle;
            return (
              <g key={affordance.id} data-affordance-id={affordance.id}>
                {!isPath && (
                  <line
                    x1={lineStart.x} y1={lineStart.y} x2={lineEnd.x} y2={lineEnd.y}
                    className="projection-gesture__vector"
                    style={{ stroke: affordance.feedback.color }}
                    markerEnd={`url(#projection-arrow-${affordance.id})`}
                  />
                )}
                {isPath && (
                  <path
                    d={`M ${anchor.x - 42} ${anchor.y + 12} Q ${anchor.x} ${anchor.y - 42} ${anchor.x + 42} ${anchor.y + 4}`}
                    className="projection-gesture__path projection-gesture__path--hint"
                    style={{ stroke: affordance.feedback.color }}
                  />
                )}
                <circle
                  cx={isPath ? anchor.x : handle.x}
                  cy={isPath ? anchor.y : handle.y}
                  r={16}
                  fill={affordance.feedback.color}
                  className="projection-gesture__handle"
                  style={{ pointerEvents: 'all' }}
                  role="button"
                  aria-label={affordance.feedback.instruction}
                  tabIndex={0}
                  onPointerDown={event => beginGesture(event, affordance, anchor)}
                  onPointerMove={moveGesture}
                  onPointerUp={finishGesture}
                  onPointerCancel={finishGesture}
                />
                <foreignObject x={(isPath ? anchor.x : handle.x) + 21} y={(isPath ? anchor.y : handle.y) - 25} width="240" height="68" style={{ pointerEvents: 'none' }}>
                  <div className="projection-gesture__hint">
                    <strong>{affordance.feedback.label}</strong>
                    <span>{affordance.feedback.instruction}</span>
                  </div>
                </foreignObject>
              </g>
            );
          })}
          {renderActiveGesture()}
        </svg>
      </div>
    </Html>
  );
}

function GestureValueLabel({ x, y, label, value, unit }: { x: number; y: number; label: string; value: number; unit: string }) {
  return (
    <foreignObject x={x + 18} y={y - 30} width="220" height="60" style={{ pointerEvents: 'none' }}>
      <div className="projection-gesture__value">
        <strong>{label}</strong>
        <span>{value.toFixed(2)} {unit}</span>
      </div>
    </foreignObject>
  );
}
