import {
  CanonicalWorldDocument,
  Capability,
  ProjectionGestureAffordance,
  Vector3
} from '../../core/document/schema';
import { WorldCommand } from '../../core/commands/schema';

export type ScreenPoint = Readonly<{ x: number; y: number }>;
export type ProjectionGestureTrace = Readonly<{
  origin: ScreenPoint;
  points: readonly ScreenPoint[];
}>;

function assertNever(value: never): never {
  throw new Error(`Unhandled projection gesture action: ${JSON.stringify(value)}`);
}

function distance(a: ScreenPoint, b: ScreenPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function projectionGestureLength(trace: ProjectionGestureTrace): number {
  if (trace.points.length === 0) return 0;
  let length = distance(trace.origin, trace.points[0]);
  for (let index = 1; index < trace.points.length; index++) {
    length += distance(trace.points[index - 1], trace.points[index]);
  }
  return length;
}

export function projectionGestureMagnitude(
  affordance: ProjectionGestureAffordance,
  trace: ProjectionGestureTrace
): number {
  const endpoint = trace.points.at(-1) || trace.origin;
  const distancePixels = affordance.gesture.kind === 'path'
    ? projectionGestureLength(trace)
    : distance(trace.origin, endpoint);
  return Math.min(1, distancePixels / affordance.gesture.maxScreenDistancePixels);
}

export function projectionGestureScreenVector(
  affordance: ProjectionGestureAffordance,
  trace: ProjectionGestureTrace
): ScreenPoint {
  const endpoint = trace.points.at(-1) || trace.origin;

  switch (affordance.action.type) {
    case 'set-linear-velocity': {
      if (affordance.action.response === 'opposes-drag') {
        return { x: trace.origin.x - endpoint.x, y: trace.origin.y - endpoint.y };
      }

      const tangentStart = trace.points.length > 2
        ? trace.points[Math.max(0, trace.points.length - 3)]
        : trace.origin;
      return { x: endpoint.x - tangentStart.x, y: endpoint.y - tangentStart.y };
    }
    case 'set-friction-coefficient':
      return { x: 0, y: trace.origin.y - endpoint.y };
    default:
      return assertNever(affordance.action);
  }
}

export function projectionGestureFrictionValue(
  affordance: ProjectionGestureAffordance,
  trace: ProjectionGestureTrace,
  currentCoefficient: number
): number {
  if (affordance.action.type !== 'set-friction-coefficient') {
    throw new Error(`Affordance '${affordance.id}' does not set friction`);
  }
  const endpoint = trace.points.at(-1) || trace.origin;
  const normalizedDelta = (trace.origin.y - endpoint.y) / affordance.gesture.maxScreenDistancePixels;
  const span = affordance.action.maximumCoefficient - affordance.action.minimumCoefficient;
  return Math.min(
    affordance.action.maximumCoefficient,
    Math.max(affordance.action.minimumCoefficient, currentCoefficient + normalizedDelta * span)
  );
}

function normalizeVector(vector: Vector3): Vector3 {
  const magnitude = Math.hypot(vector[0], vector[1], vector[2]);
  if (magnitude < 1e-8) return [0, 0, 0];
  return [vector[0] / magnitude, vector[1] / magnitude, vector[2] / magnitude];
}

export function buildProjectionGestureCommand(
  affordance: ProjectionGestureAffordance,
  document: CanonicalWorldDocument,
  trace: ProjectionGestureTrace,
  worldDirection: Vector3
): WorldCommand {
  const entity = document.entities[affordance.targetEntityId];
  if (!entity) {
    throw new Error(`Projection gesture '${affordance.id}' targets missing entity '${affordance.targetEntityId}'`);
  }

  switch (affordance.action.type) {
    case 'set-linear-velocity': {
      const action = affordance.action;
      const direction = normalizeVector(worldDirection);
      const speed = projectionGestureMagnitude(affordance, trace) * action.maxSpeedMetersPerSecond;
      const linearVelocity: Vector3 = [direction[0] * speed, direction[1] * speed, direction[2] * speed];
      let foundRigidBody = false;
      const capabilities = entity.capabilities.flatMap((capability): Capability[] => {
        if (capability.type === 'physics.spring' && action.releaseSpring) return [];
        if (capability.type === 'physics.rigidBody') {
          if (capability.isStatic) {
            throw new Error(`Projection gesture '${affordance.id}' cannot launch static entity '${entity.id}'`);
          }
          foundRigidBody = true;
          return [{ ...capability, linearVelocity }];
        }
        return [capability];
      });

      if (!foundRigidBody) {
        throw new Error(`Projection gesture '${affordance.id}' requires a dynamic physics.rigidBody`);
      }

      return {
        type: 'entity.update',
        entityId: entity.id,
        patch: {
          capabilities,
          ...(action.consumeAfterCommit
            ? { affordances: (entity.affordances || []).filter(item => item.id !== affordance.id) }
            : {})
        }
      };
    }
    case 'set-friction-coefficient': {
      const collider = entity.capabilities.find(capability => capability.type === 'physics.collider');
      if (!collider || collider.type !== 'physics.collider' || collider.friction === undefined) {
        throw new Error(`Projection gesture '${affordance.id}' requires an explicit collider friction coefficient`);
      }
      const value = projectionGestureFrictionValue(affordance, trace, collider.friction);
      return {
        type: 'interaction.commit',
        interactionId: affordance.id,
        targetEntityId: entity.id,
        reads: [`${entity.id}.physics.collider.friction`],
        writes: [`${entity.id}.physics.collider.friction`],
        result: {
          property: 'friction',
          value,
          previousValue: collider.friction
        }
      };
    }
    default:
      return assertNever(affordance.action);
  }
}
