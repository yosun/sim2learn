import { WorldPlan, ResolvedWorldPlan, ResolvedEntity, ResolvedCapability, ProvenanceTrace, SemanticPerturbationMagnitude } from './types';
import { CapabilityGuard } from './CapabilityGuard';
import { Capability } from '../document/schema';
import { eulerToQuaternionXYZ } from '../document/pipeline';
import { logger } from '../logging/Logger';

export class CapabilityResolver {
  /**
   * Converts a conceptual WorldPlan into a ResolvedWorldPlan constructed strictly from
   * supported runtime primitives and capabilities with complete provenance tracing.
   * Handles experimental strategy variants, assembly cloning, and data-driven visual capabilities.
   */
  public static resolvePlan(plan: WorldPlan): ResolvedWorldPlan {
    const planEntities = plan.entities || [];
    const planPhenomena = plan.phenomena || [];
    const planRelationships = plan.relationships || [];
    logger.debug('ai', 'resolver.start', { prompt: plan.prompt, entityCount: planEntities.length });

    const worldId = `world-${Date.now()}`;
    const primaryPhenomenon = planPhenomena[0] || 'macroscopic_physics';
    const baseProvenance: ProvenanceTrace = {
      learningGoal: plan.learningGoal,
      phenomenon: primaryPhenomenon
    };

    const resolvedEntities: ResolvedEntity[] = [];
    const firstVariant = plan.experimentDesign?.variants?.[0];
    const secondVariant = plan.experimentDesign?.variants?.[1];
    const explicitComparisonActors = planEntities.filter(entity => !entity.isStatic && !entity.articulation);
    const comparisonAlreadyRealized = Boolean(
      secondVariant
      && plan.semanticDecomposition?.requestedComparisons?.length
      && explicitComparisonActors.length >= 2
    );

    // 1. Resolve Base Variant Entities
    for (const entitySpec of planEntities) {
      const primitive: 'box' | 'sphere' | 'cylinder' = entitySpec.shape || 'box';
      const sizeMeters: [number, number, number] = entitySpec.sizeMeters || (primitive === 'sphere' ? [0.8, 0.8, 0.8] : [1.0, 1.0, 1.0]);
      const isStatic = Boolean(entitySpec.isStatic);
      const position: [number, number, number] = entitySpec.initialPosition || [0, isStatic ? 0 : 1, 0];
      const color = entitySpec.color || (isStatic ? '#475569' : '#06b6d4');

      let rotationQuat: [number, number, number, number] = [0, 0, 0, 1];
      if (entitySpec.id.includes('incline') || entitySpec.id.includes('ramp')) {
        rotationQuat = eulerToQuaternionXYZ(0, 0, -0.35); // 20 degree tilt
      }

      const entityProvenance: ProvenanceTrace = {
        ...baseProvenance,
        conceptualEntityId: entitySpec.id,
        resolvedPrimitiveId: `${entitySpec.id}-${primitive}`
      };

      const resolvedCapabilities: ResolvedCapability[] = [];

      // RigidBody capability
      const rbCap: Capability = {
        id: `${entitySpec.id}-rb`,
        type: 'physics.rigidBody',
        isStatic,
        massKg: entitySpec.massKg !== undefined ? entitySpec.massKg : (isStatic ? undefined : 2.0),
        linearVelocity: entitySpec.initialVelocity
      };
      resolvedCapabilities.push({
        capability: rbCap,
        provenance: { ...entityProvenance, observableId: `${entitySpec.id}-rb` }
      });

      // Collider capability
      const collCap: Capability = {
        id: `${entitySpec.id}-collider`,
        type: 'physics.collider',
        shape: {
          type: primitive,
          sizeMeters
        },
        friction: 0.3,
        restitution: 0.5
      };
      resolvedCapabilities.push({
        capability: collCap,
        provenance: { ...entityProvenance, observableId: `${entitySpec.id}-collider` }
      });

      // Visual Mesh capability
      const visualCap: Capability = {
        id: `${entitySpec.id}-visual`,
        type: 'visual.mesh',
        shape: {
          type: primitive,
          sizeMeters
        },
        color,
        ...(entitySpec.opacity !== undefined ? { opacity: entitySpec.opacity } : {})
      };
      resolvedCapabilities.push({
        capability: visualCap,
        provenance: { ...entityProvenance, observableId: `${entitySpec.id}-visual` }
      });

      // Flag capabilities
      if (isStatic) {
        resolvedCapabilities.push({
          capability: { id: `${entitySpec.id}-surface`, type: 'hasSurface' },
          provenance: entityProvenance
        });
      } else {
        resolvedCapabilities.push(
          { capability: { id: `${entitySpec.id}-hasMass`, type: 'hasMass' }, provenance: entityProvenance },
          { capability: { id: `${entitySpec.id}-hasVel`, type: 'hasVelocity' }, provenance: entityProvenance },
          { capability: { id: `${entitySpec.id}-movable`, type: 'movable' }, provenance: entityProvenance }
        );
      }

      // Check Visual Explanatory Primitives attached to this entity
      const vizSpecs = plan.experimentDesign?.visualizations || [];
      vizSpecs.forEach((viz, vizIdx) => {
        const isTarget = viz.targetEntityId === entitySpec.id || viz.sourceObservable === `${entitySpec.id}.position`;
        if (isTarget) {
          if (viz.type === 'visual.trajectoryTrail') {
            const capId = `${entitySpec.id}-trail-${vizIdx}`;
            if (!resolvedCapabilities.some(c => c.capability.id === capId)) {
              resolvedCapabilities.push({
                capability: {
                  id: capId,
                  type: 'visual.trajectoryTrail',
                  sourceObservable: viz.sourceObservable || `${entitySpec.id}.position`,
                  historySeconds: viz.historySeconds || 8,
                  color: viz.color || color
                },
                provenance: entityProvenance
              });
            }
          } else if (viz.type === 'visual.measurementLabel') {
            const capId = `${entitySpec.id}-meas-label-${vizIdx}`;
            if (!resolvedCapabilities.some(c => c.capability.id === capId)) {
              resolvedCapabilities.push({
                capability: {
                  id: capId,
                  type: 'visual.measurementLabel',
                  sourceObservable: viz.sourceObservable,
                  label: viz.label,
                  unit: viz.unit
                },
                provenance: entityProvenance
              });
            }
          }
        }
      });

      resolvedEntities.push({
        conceptualId: entitySpec.id,
        runtimeId: entitySpec.id,
        name: entitySpec.name || entitySpec.id,
        primitive,
        semanticRole: entitySpec.role,
        sizeMeters,
        isStatic,
        position,
        rotationQuat,
        initialVelocity: entitySpec.initialVelocity,
        massKg: entitySpec.massKg,
        color,
        opacity: entitySpec.opacity,
        articulation: entitySpec.articulation,
        variantId: firstVariant?.id || 'base',
        resolvedCapabilities,
        provenance: entityProvenance
      });
    }

    this.applyArticulatedAssemblyInitialPoses(resolvedEntities, plan, firstVariant?.id || 'base', 0);

    // 2. Experimental Strategy Assembly Cloning (e.g. Variant B for perturbation_comparison)
    const variantIdMap = new Map<string, string>();
    if (secondVariant && !comparisonAlreadyRealized) {
      const dynamicEntities = planEntities.filter(e => !e.isStatic && e.id !== 'seabed' && e.id !== 'ground-floor' && e.id !== 'fluid-medium');
      const dynamicAssemblyIds = new Set(dynamicEntities.map(entity => entity.articulation?.assemblyId).filter((id): id is string => Boolean(id)));
      const variantSourceSpecs = planEntities.filter(entity =>
        dynamicEntities.includes(entity) || Boolean(entity.articulation && dynamicAssemblyIds.has(entity.articulation.assemblyId))
      );
      const sourceResolvedEntities = variantSourceSpecs
        .map(spec => resolvedEntities.find(entity => entity.runtimeId === spec.id))
        .filter((entity): entity is ResolvedEntity => Boolean(entity));
      const minX = Math.min(...sourceResolvedEntities.map(entity => entity.position[0]));
      const maxX = Math.max(...sourceResolvedEntities.map(entity => entity.position[0]));
      const assemblyWidth = Number.isFinite(minX) && Number.isFinite(maxX) ? maxX - minX : 0;
      const variantOffset: [number, number, number] = [Math.max(4, assemblyWidth + 2), 0, 0];

      // Scale-aware resolution of semantic perturbation magnitude
      const deltaAngle = this.resolvePerturbationDelta(secondVariant.perturbationMagnitude || 'small_relative', 1.0);

      if (firstVariant?.color) {
        for (const sourceEntity of sourceResolvedEntities) {
          if (sourceEntity.isStatic) continue;
          sourceEntity.color = firstVariant.color;
          sourceEntity.resolvedCapabilities = sourceEntity.resolvedCapabilities.map(resolved =>
            resolved.capability.type === 'visual.mesh'
              ? { ...resolved, capability: { ...resolved.capability, color: firstVariant.color } }
              : resolved
          );
        }
      }

      for (const entitySpec of variantSourceSpecs) {
        const cloneId = `${entitySpec.id}-variant-2`;
        const baseEntity = resolvedEntities.find(e => e.runtimeId === entitySpec.id);
        if (!baseEntity) continue;
        variantIdMap.set(entitySpec.id, cloneId);

        const clonePos: [number, number, number] = [
          baseEntity.position[0] + variantOffset[0],
          baseEntity.position[1] + variantOffset[1],
          baseEntity.position[2] + variantOffset[2]
        ];

        // Apply scale-relative perturbation to rotation/position if this is the perturbed target
        let cloneQuat = baseEntity.rotationQuat;
        if (!entitySpec.articulation && entitySpec === dynamicEntities[0]) {
          cloneQuat = eulerToQuaternionXYZ(0, 0, deltaAngle);
        }

        const cloneProvenance: ProvenanceTrace = {
          ...baseProvenance,
          conceptualEntityId: cloneId,
          resolvedPrimitiveId: `${cloneId}-${baseEntity.primitive}`
        };

        const cloneCapabilities: ResolvedCapability[] = baseEntity.resolvedCapabilities.map(c => {
          const capId = c.capability.id.replace(entitySpec.id, cloneId);
          if (c.capability.type === 'visual.mesh') {
            return {
              capability: {
                ...c.capability,
                id: capId,
                color: baseEntity.isStatic ? c.capability.color : secondVariant.color || c.capability.color
              },
              provenance: cloneProvenance
            };
          } else if (c.capability.type === 'visual.trajectoryTrail') {
            return {
              capability: { ...c.capability, id: capId, sourceObservable: `${cloneId}.position`, color: secondVariant.color || '#f59e0b' },
              provenance: cloneProvenance
            };
          }
          return {
            capability: { ...c.capability, id: capId },
            provenance: cloneProvenance
          };
        });

        resolvedEntities.push({
          ...baseEntity,
          conceptualId: cloneId,
          runtimeId: cloneId,
          name: `${baseEntity.name} (Variant B)`,
          position: clonePos,
          rotationQuat: cloneQuat,
          color: baseEntity.isStatic ? baseEntity.color : secondVariant.color || baseEntity.color,
          variantId: secondVariant.id,
          resolvedCapabilities: cloneCapabilities,
          provenance: cloneProvenance
        });
      }

      const perturbation = Number(plan.initialConditions?.perturbationAngleRad ?? deltaAngle);
      this.applyArticulatedAssemblyInitialPoses(resolvedEntities, plan, secondVariant.id, perturbation);
    }

    // 3. Resolve Relationships into Capabilities (Joints, Springs, Forces)
    const relsToProcess = [...planRelationships];
    // If Variant B exists, duplicate relationships for Variant B
    if (secondVariant && !comparisonAlreadyRealized) {
      for (const rel of planRelationships) {
        const clonedSource = variantIdMap.get(rel.sourceEntityId);
        if (clonedSource) {
          relsToProcess.push({
            ...rel,
            sourceEntityId: clonedSource,
            targetEntityId: variantIdMap.get(rel.targetEntityId) || rel.targetEntityId
          });
        }
      }
    }

    for (const rel of relsToProcess) {
      const sourceEntity = resolvedEntities.find(e => e.runtimeId === rel.sourceEntityId);
      const targetEntity = resolvedEntities.find(e => e.runtimeId === rel.targetEntityId);

      if (!sourceEntity || !targetEntity) continue;

      const relProvenance: ProvenanceTrace = {
        ...baseProvenance,
        conceptualRelationshipId: `${rel.sourceEntityId}->${rel.targetEntityId}`,
        conceptualEntityId: rel.sourceEntityId
      };

      if (rel.type === 'joint') {
        const jointType = (rel.parameters?.jointType as 'revolute' | 'fixed' | 'prismatic') || 'revolute';
        const localAnchor = this.readVector3(rel.parameters?.localAnchor);
        const targetAnchor = this.readVector3(rel.parameters?.targetAnchor);
        const axis = this.readVector3(rel.parameters?.axis);
        const targetAxis = this.readVector3(rel.parameters?.targetAxis);
        sourceEntity.resolvedCapabilities.push({
          capability: {
            id: `${sourceEntity.runtimeId}-joint-${targetEntity.runtimeId}`,
            type: 'physics.joint',
            targetEntityId: targetEntity.runtimeId,
            jointType,
            ...(localAnchor ? { localAnchor } : {}),
            ...(targetAnchor ? { targetAnchor } : {}),
            ...(axis ? { axis } : {}),
            ...(targetAxis ? { targetAxis } : {})
          },
          provenance: relProvenance
        });
      } else if (rel.type === 'spring' || rel.type === 'tether') {
        const stiffnessValue = Number(rel.parameters?.stiffness);
        const dampingValue = Number(rel.parameters?.damping);
        const restLengthValue = Number(rel.parameters?.restLengthMeters);
        const stiffness = Number.isFinite(stiffnessValue) && stiffnessValue > 0 ? stiffnessValue : 300;
        const damping = Number.isFinite(dampingValue) && dampingValue >= 0 ? dampingValue : 2;
        const restLengthMeters = Number.isFinite(restLengthValue) && restLengthValue >= 0 ? restLengthValue : 3;
        const connectedAnchorPoint = this.readVector3(rel.parameters?.connectedAnchorPoint);
        const targetAnchorPoint = this.readVector3(rel.parameters?.targetAnchorPoint);

        sourceEntity.resolvedCapabilities.push({
          capability: {
            id: `${sourceEntity.runtimeId}-spring-${targetEntity.runtimeId}`,
            type: 'physics.spring',
            targetEntityId: targetEntity.runtimeId,
            stiffness,
            damping,
            restLengthMeters,
            ...(connectedAnchorPoint ? { connectedAnchorPoint } : {}),
            ...(targetAnchorPoint ? { targetAnchorPoint } : {})
          },
          provenance: relProvenance
        });
      } else if (rel.type === 'orbital_gravity') {
        const centralMass = targetEntity.massKg ?? 96.0;
        const G = 1.0;
        const GM = (G * centralMass).toFixed(1);

        sourceEntity.resolvedCapabilities.push({
          capability: {
            id: `${sourceEntity.runtimeId}-orbital-force`,
            type: 'physics.forceField',
            forceExpression: {
              x: `-${GM} * x / (pow(x*x + y*y + z*z, 1.5) + 0.0001)`,
              y: `-${GM} * y / (pow(x*x + y*y + z*z, 1.5) + 0.0001)`,
              z: `-${GM} * z / (pow(x*x + y*y + z*z, 1.5) + 0.0001)`
            }
          },
          provenance: relProvenance
        });

        const sourceRb = sourceEntity.resolvedCapabilities.find(c => c.capability.type === 'physics.rigidBody');
        if (sourceRb && sourceRb.capability.type === 'physics.rigidBody') {
          sourceRb.capability.gravityScale = 0;
        }
      } else if (rel.type === 'force_field') {
        const forceExpression = (rel.parameters?.forceExpression as any) || { x: '0', y: '30.0', z: '0' };
        sourceEntity.resolvedCapabilities.push({
          capability: {
            id: `${sourceEntity.runtimeId}-buoyant-force`,
            type: 'physics.forceField',
            forceExpression
          },
          provenance: relProvenance
        });
      }
    }

    // Resolve Installed Modules
    const installedModuleIds = !planPhenomena.includes('chaotic_dynamics') && CapabilityGuard.getSupportedModuleIds().includes('lens.velocityVector')
      ? ['lens.velocityVector']
      : [];

    const resolvedPlan: ResolvedWorldPlan = {
      worldId,
      conceptualPlan: plan,
      resolvedEntities,
      regime: plan.regime || 'macroscopic.mechanics',
      gravityVector: plan.gravityVector || [0, -9.81, 0],
      installedModuleIds,
      provenance: baseProvenance
    };

    logger.info('ai', 'resolver.success', { worldId, resolvedEntitiesCount: resolvedEntities.length });
    return resolvedPlan;
  }

  /**
   * Resolves semantic perturbation magnitude to scale-aware numeric delta.
   */
  private static resolvePerturbationDelta(magnitude: SemanticPerturbationMagnitude, scale: number = 1.0): number {
    switch (magnitude) {
      case 'small_relative':
        return 0.001 * scale; // 0.001 rad (~0.057 degrees) or 0.001 m
      case 'medium_relative':
        return 0.01 * scale;  // 0.01 rad (~0.57 degrees)
      case 'large_relative':
        return 0.05 * scale;  // 0.05 rad (~2.87 degrees)
      default:
        return 0.001 * scale;
    }
  }

  private static readVector3(value: unknown): [number, number, number] | undefined {
    if (!Array.isArray(value) || value.length !== 3 || value.some(v => typeof v !== 'number' || !Number.isFinite(v))) {
      return undefined;
    }
    return [value[0], value[1], value[2]];
  }

  private static applyArticulatedAssemblyInitialPoses(
    entities: ResolvedEntity[],
    plan: WorldPlan,
    variantId: string,
    firstAngleDelta: number
  ): void {
    for (const assembly of plan.articulatedAssemblies || []) {
      const assemblyEntities = entities.filter(entity =>
        entity.variantId === variantId && entity.articulation?.assemblyId === assembly.id
      );
      const anchor = assemblyEntities.find(entity => entity.articulation?.part === 'anchor');
      if (!anchor) continue;

      let top: [number, number, number] = [...anchor.position];
      for (let index = 0; index < assembly.segmentCount; index++) {
        const link = assemblyEntities.find(entity => entity.articulation?.part === 'link' && entity.articulation.index === index);
        const node = assemblyEntities.find(entity => entity.articulation?.part === 'node' && entity.articulation.index === index);
        if (!link || !node) break;

        const baseAngle = assembly.initialAnglesRad[index] ?? assembly.initialAnglesRad.at(-1) ?? 0;
        const angle = baseAngle + (index === 0 ? firstAngleDelta : 0);
        const bottom: [number, number, number] = [
          top[0] + Math.sin(angle) * assembly.linkLengthMeters,
          top[1] - Math.cos(angle) * assembly.linkLengthMeters,
          top[2]
        ];
        const rotation = eulerToQuaternionXYZ(0, 0, angle);

        link.position = [(top[0] + bottom[0]) / 2, (top[1] + bottom[1]) / 2, top[2]];
        link.rotationQuat = rotation;
        node.position = bottom;
        node.rotationQuat = rotation;
        top = bottom;
      }
    }
  }
}
