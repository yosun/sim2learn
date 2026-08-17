import { WorldPlan, ResolvedWorldPlan, ResolvedEntity } from './types';
import { CapabilityResolver } from './CapabilityResolver';
import { ArticulatedAssemblyMetadataSchema, CanonicalWorldDocument, EntityDefinition, ObservableDefinition } from '../document/schema';
import { WorldCommand } from '../commands/schema';

export class WorldBuilder {
  /**
   * Refinement 8: Deterministically translates a ResolvedWorldPlan into typed WorldCommands
   * and a CanonicalWorldDocument. Does NOT perform AI planning or primitive inference.
   */
  public static buildWorldFromResolvedPlan(resolvedPlan: ResolvedWorldPlan): {
    document: CanonicalWorldDocument;
    commands: WorldCommand[];
  } {
    const worldId = resolvedPlan.worldId;
    const plan = resolvedPlan.conceptualPlan;

    const entitiesRecord: Record<string, EntityDefinition> = {};
    const observablesList: ObservableDefinition[] = [];
    const installedModules: any[] = [];
    const commands: WorldCommand[] = [];

    // 1. Build Entities and Entity Creation Commands deterministically from ResolvedEntity[]
    for (const resEntity of resolvedPlan.resolvedEntities) {
      const entity = this.buildEntityFromResolved(resEntity);
      entitiesRecord[entity.id] = entity;

      commands.push({
        type: 'entity.create',
        entity
      });

      // Register default observables for dynamic entities
      if (!resEntity.isStatic) {
        observablesList.push(
          { id: `${entity.id}.position`, valueType: 'vector3', dimension: 'length', unit: 'm', authority: 'physics' },
          { id: `${entity.id}.velocity`, valueType: 'vector3', dimension: 'velocity', unit: 'm/s', authority: 'physics' }
        );
      }
    }

    // 2. Build Measurable Observables from Conceptual Plan Specs
    if (plan.measurableObservables) {
      for (const obsSpec of plan.measurableObservables) {
        if (!observablesList.some(o => o.id === obsSpec.id)) {
          observablesList.push({
            id: obsSpec.id,
            valueType: obsSpec.valueType,
            dimension: obsSpec.dimension || 'none',
            unit: obsSpec.unit || '',
            authority: 'physics'
          });
        }
      }
    }

    // 3. Install Resolved Lenses & Core Modules
    const primaryDynamicEntity = resolvedPlan.resolvedEntities.find(e => !e.isStatic);
    for (const moduleId of resolvedPlan.installedModuleIds) {
      if (primaryDynamicEntity) {
        installedModules.push({
          installationId: `inst-${moduleId.replace(/[^a-z0-9]/g, '-')}`,
          moduleId,
          moduleVersion: '1.0.0',
          bindings: { target: primaryDynamicEntity.runtimeId },
          configuration: {},
          installedAtRevision: 0,
          owns: { observables: [], presentations: [], interactions: [], challenges: [] }
        });

        commands.push({
          type: 'module.install',
          moduleId,
          moduleVersion: '1.0.0',
          bindings: { target: primaryDynamicEntity.runtimeId },
          configuration: {}
        });
      }
    }

    const articulatedAssemblies = (plan.articulatedAssemblies || []).flatMap(assembly => {
      const assemblyEntities = resolvedPlan.resolvedEntities.filter(entity => entity.articulation?.assemblyId === assembly.id);
      const variantIds = [...new Set(assemblyEntities.map(entity => entity.variantId || 'base'))];

      return variantIds.flatMap(variantId => {
        const members = assemblyEntities.filter(entity => (entity.variantId || 'base') === variantId);
        const anchor = members.find(entity => entity.articulation?.part === 'anchor');
        const links = members
          .filter(entity => entity.articulation?.part === 'link')
          .sort((a, b) => (a.articulation?.index || 0) - (b.articulation?.index || 0));
        const nodes = members
          .filter(entity => entity.articulation?.part === 'node')
          .sort((a, b) => (a.articulation?.index || 0) - (b.articulation?.index || 0));
        const end = nodes.at(-1);
        if (!anchor || !end || links.length === 0 || nodes.length === 0) return [];

        const variant = plan.experimentDesign?.variants.find(item => item.id === variantId);
        return [ArticulatedAssemblyMetadataSchema.parse({
          id: `${assembly.id}:${variantId}`,
          assemblyId: assembly.id,
          variantId,
          name: variant?.name || assembly.name,
          color: variant?.color || '#3b82f6',
          anchorEntityId: anchor.runtimeId,
          endEntityId: end.runtimeId,
          linkEntityIds: links.map(entity => entity.runtimeId),
          nodeEntityIds: nodes.map(entity => entity.runtimeId),
          linkLengthMeters: assembly.linkLengthMeters,
          initialAnglesRad: assembly.initialAnglesRad
        })];
      });
    });

    // A serial assembly exposes the same projection-space trace gesture regardless
    // of whether it represents a pendulum, robot arm, or hanging chain. The first
    // experiment variant owns the learner handle to keep comparison scenes light.
    const primaryAssembly = articulatedAssemblies[0];
    if (primaryAssembly) {
      const endEntity = entitiesRecord[primaryAssembly.endEntityId];
      if (endEntity) {
        endEntity.affordances = [
          ...(endEntity.affordances || []),
          {
            id: `${primaryAssembly.id}:trace-launch`,
            type: 'projection-gesture',
            targetEntityId: primaryAssembly.linkEntityIds.at(-1) || primaryAssembly.endEntityId,
            anchorEntityId: primaryAssembly.endEntityId,
            anchorSpace: 'entity-local',
            anchorOffsetMeters: [0, 0, 0],
            gesture: {
              kind: 'path',
              axis: 'free',
              maxScreenDistancePixels: 240,
              minimumSampleDistancePixels: 4
            },
            action: {
              type: 'set-linear-velocity',
              response: 'follows-trace',
              maxSpeedMetersPerSecond: 8,
              releaseSpring: false,
              consumeAfterCommit: false
            },
            feedback: {
              label: 'Initial motion path',
              instruction: 'Trace the direction the end body should initially move',
              color: primaryAssembly.color,
              valueUnit: 'm/s'
            }
          }
        ];
      }
    }

    // 4. Construct Canonical World Document
    const document: CanonicalWorldDocument = {
      schemaVersion: '0.2.0',
      id: worldId,
      name: plan.experimentDesign?.strategy === 'perturbation_comparison'
        ? `${plan.articulatedAssemblies?.[0]?.name || 'Dynamics'}: Sensitivity Lab`
        : plan.learningGoal ? `Lab: ${plan.learningGoal.slice(0, 40)}` : 'Generated Physics Lab',
      version: 1,
      regime: 'macroscopic.mechanics',
      regimeConfig: {
        type: 'macroscopic.mechanics',
        gravity: resolvedPlan.gravityVector,
        defaultFrictionCoefficient: 0.3,
        airResistanceCoefficient: 0.0,
        defaultRestitution: 0.5
      },
      metadata: {
        prompt: plan.prompt,
        learningGoal: plan.learningGoal,
        phenomena: plan.phenomena,
        manipulableVariables: plan.manipulableVariables,
        expectedBehaviors: plan.expectedBehaviors,
        experimentStrategy: plan.experimentDesign?.strategy,
        experimentDesign: plan.experimentDesign,
        articulatedAssemblies,
        ...(plan.initialConditions?.perturbationAngleRad !== undefined
          ? { perturbationAngleRad: plan.initialConditions.perturbationAngleRad }
          : {})
      },
      entities: entitiesRecord,
      observables: observablesList,
      installedModules
    };

    return { document, commands };
  }

  /**
   * Backwards compatible entry point: Resolves plan via CapabilityResolver then builds world.
   */
  public static buildWorldFromPlan(plan: WorldPlan): {
    document: CanonicalWorldDocument;
    commands: WorldCommand[];
  } {
    const resolvedPlan = CapabilityResolver.resolvePlan(plan);
    return this.buildWorldFromResolvedPlan(resolvedPlan);
  }

  /**
   * Deterministically constructs a Zod-valid EntityDefinition from ResolvedEntity
   */
  private static buildEntityFromResolved(resEntity: ResolvedEntity): EntityDefinition {
    const capabilities = resEntity.resolvedCapabilities.map(rc => rc.capability);

    return {
      id: resEntity.runtimeId,
      name: resEntity.name,
      transform: {
        position: resEntity.position,
        rotation: { type: 'quaternion', value: resEntity.rotationQuat }
      },
      capabilities
    };
  }
}
