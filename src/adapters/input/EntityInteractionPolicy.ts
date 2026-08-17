import { CanonicalWorldDocument, EntityDefinition, VisualMeshCapability } from '../../core/document/schema';

const PEDAGOGICAL_CAPABILITIES = new Set([
  'movable',
  'hasMass',
  'hasVelocity',
  'hasPosition',
  'physics.thruster',
  'physics.forceField',
  'electromagnetism.charge',
  'chemistry.molecularBond',
  'chemistry.ljParticle',
  'quantum.wavePacket',
  'relativity.frame',
  'logic.rules',
  'simulation.causalModel'
]);

/**
 * Interact mode exposes lesson subjects, not every collider used to stage the
 * scene. Edit mode can still select every authored entity.
 */
export function isLearnerSelectableEntity(
  entity: EntityDefinition,
  document: CanonicalWorldDocument
): boolean {
  if ((entity.affordances || []).length > 0) return true;

  if (entity.capabilities.some(capability => PEDAGOGICAL_CAPABILITIES.has(capability.type))) return true;

  return (document.installedModules || []).some(installation =>
    Object.values(installation.bindings).includes(entity.id)
  );
}

/** Translucent volumes should not make visible subjects behind them unreachable. */
export function visualMeshBlocksPointer(capability: VisualMeshCapability): boolean {
  return (capability.opacity ?? 1) >= 0.55;
}

export function isDirectPhysicsDraggable(entity: EntityDefinition): boolean {
  const rigidBody = entity.capabilities.find(capability => capability.type === 'physics.rigidBody');
  const isDynamic = rigidBody?.type === 'physics.rigidBody' && !rigidBody.isStatic;
  const isAuthoredMovable = entity.capabilities.some(capability => capability.type === 'movable');
  const hasProjectionGesture = entity.affordances?.some(affordance => affordance.type === 'projection-gesture') ?? false;
  return Boolean(isDynamic && isAuthoredMovable && !hasProjectionGesture);
}

export function isProjectedAnchorOccluded(
  hits: readonly Readonly<{ distance: number; entityId?: string; pointerOccluder?: boolean }>[],
  targetDistance: number,
  anchorEntityId: string,
  toleranceMeters = 0.06
): boolean {
  const nearest = hits.find(hit => hit.pointerOccluder === true);
  return Boolean(
    nearest
    && nearest.distance < targetDistance - toleranceMeters
    && nearest.entityId !== anchorEntityId
  );
}
