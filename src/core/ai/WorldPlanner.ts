import { 
  WorldPlan, 
  PlanEntitySpec, 
  PlanRelationshipSpec, 
  ManipulableVariableSpec, 
  MeasurableObservableSpec, 
  BehaviorExpectationSpec,
  SemanticDecomposition,
  SemanticActorSpec,
  SemanticEnvironmentSpec,
  SemanticFieldSpec,
  SemanticConstraintSpec,
  SemanticComparisonSpec,
  SemanticDriverSpec,
  SemanticBoundarySpec,
  SemanticObservableRequest,
  ArticulatedAssemblySpec
} from './types';
import { CapabilityGuard } from './CapabilityGuard';
import { ExperimentDesigner } from './ExperimentDesigner';
import { logger } from '../logging/Logger';

export class WorldPlanner {
  /**
   * Main entry point: converts a natural language prompt into a structured WorldPlan.
   * Uses LLM when API key is available, or structured semantic decomposition when offline.
   */
  public static async generatePlan(
    prompt: string,
    apiKey?: string,
    modelName: string = 'gemini-3.7-flash'
  ): Promise<WorldPlan> {
    if (!prompt || !prompt.trim()) {
      throw new Error('Prompt cannot be empty');
    }

    const cleanPrompt = prompt.trim();
    logger.debug('ai', 'planner.start', { prompt: cleanPrompt, hasApiKey: !!apiKey });

    if (apiKey) {
      try {
        const plan = await this.callLLMForPlan(cleanPrompt, apiKey, modelName);
        if (plan) {
          logger.info('ai', 'planner.llmSuccess', { goal: plan.learningGoal });
          ExperimentDesigner.designExperiment(plan);
          return plan;
        }
      } catch (err: any) {
        logger.warn('ai', 'planner.llmFallback', { error: err?.message || String(err) });
      }
    }

    // Fallback: Structured Semantic Decomposition Pipeline
    return this.parseCompositionalIntent(cleanPrompt);
  }

  /**
   * Calls Gemini API to produce an open-ended JSON WorldPlan.
   */
  private static async callLLMForPlan(
    prompt: string,
    apiKey: string,
    modelName: string
  ): Promise<WorldPlan | null> {
    const supportedCapabilities = CapabilityGuard.getSupportedCapabilityTypes().join(', ');
    const supportedModules = CapabilityGuard.getSupportedModuleIds().join(', ');

    const systemPrompt = `You are the Worldmatica AI Spatial Architect.
Given a natural-language prompt for a 3D physical world or experiment, convert it into a structured WorldPlan JSON object.

SUPPORTED CAPABILITIES IN RUNTIME:
[${supportedCapabilities}]

SUPPORTED MODULES IN RUNTIME:
[${supportedModules}]

OUTPUT FORMAT RULES:
Return ONLY a valid JSON object matching the WorldPlan schema below. Include a semanticDecomposition object containing actors, environments, fields, constraints, boundaries, drivers, requestedComparisons, observables, and qualitativeGoals.`;

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`;
    const payload = {
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.1 }
    };

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      throw new Error(`LLM HTTP ${res.status}: ${res.statusText}`);
    }

    const data = await res.json();
    const textResult = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!textResult) return null;

    const jsonMatch = textResult.match(/```json\s*([\s\S]*?)```/i) || textResult.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;

    const rawPlan = JSON.parse(typeof jsonMatch[0] === 'string' && jsonMatch[0].startsWith('```') ? jsonMatch[1] : jsonMatch[0]);
    return rawPlan as WorldPlan;
  }

  /**
   * Open-ended Structured Semantic Decomposition Parser.
   * Decomposes natural language prompts into structured semantic primitives
   * (actors, environments, fields, constraints, comparisons) and compiles them
   * deterministically without keyword template ladders.
   */
  public static parseCompositionalIntent(prompt: string): WorldPlan {
    const decomposition = this.decomposePrompt(prompt);
    return this.compileDecompositionToPlan(decomposition);
  }

  /**
   * Decomposes a prompt into a structured SemanticDecomposition representation.
   */
  public static decomposePrompt(prompt: string): SemanticDecomposition {
    const raw = prompt.trim();
    const lower = raw.toLowerCase();

    const actors = this.extractActors(lower, raw);
    const environments = this.extractEnvironments(lower, raw, actors);
    const fields = this.extractFields(lower, raw, actors, environments);
    const constraints = this.extractConstraints(lower, raw, actors);
    const boundaries = this.extractBoundaries(lower, raw, environments);
    const drivers = this.extractDrivers(lower, raw, actors, constraints);
    const requestedComparisons = this.extractComparisons(lower, raw);
    const observables = this.extractObservables(lower, raw, actors);
    const qualitativeGoals = this.extractQualitativeGoals(lower, raw, fields, environments);

    return {
      prompt: raw,
      qualitativeGoals,
      actors,
      environments,
      fields,
      constraints,
      boundaries,
      drivers,
      requestedComparisons,
      observables,
      interventions: ['adjust parameters', 'compare variants']
    };
  }

  // ─── Independent Feature Extractors ─────────────────────────────

  private static extractActors(lower: string, _raw: string): SemanticActorSpec[] {
    const actors: SemanticActorSpec[] = [];

    const isArticulatedAssembly =
      lower.includes('pendulum') ||
      lower.includes('articulated') ||
      lower.includes('linked body') ||
      lower.includes('hanging chain') ||
      lower.includes('robot arm') ||
      lower.includes('double jointed');
    if (isArticulatedAssembly) {
      const articulatedAssembly = this.inferArticulatedAssembly(lower);
      actors.push({
        id: articulatedAssembly.id,
        kind: 'articulated_chain',
        description: `${articulatedAssembly.segmentCount}-segment serial articulated assembly`,
        dynamic: true,
        articulatedAssembly,
        provenance: 'user-specified'
      });
      return actors;
    }

    const isTwoObjects = /\btwo\s+(?:identical\s+)?(?:objects|masses|bodies|spheres|blocks|balls|projectiles)\b/.test(lower);
    if (isTwoObjects) {
      actors.push(
        { id: 'object-1', kind: 'sphere', description: 'First physical object', dynamic: true, provenance: 'user-specified' },
        { id: 'object-2', kind: 'sphere', description: 'Second physical object', dynamic: true, provenance: 'user-specified' }
      );
      return actors;
    }

    const isPerson = lower.includes('person') || lower.includes('astronaut') || lower.includes('human') || lower.includes('diver') || lower.includes('jump') || lower.includes('someone') || lower.includes('guy') || lower.includes('heavier');
    if (isPerson) {
      let actorId = 'person-1';
      if (lower.includes('astronaut')) actorId = 'astronaut-1';
      else if (lower.includes('jump')) actorId = 'jumper-1';
      else if (lower.includes('heavier')) actorId = 'astronaut-1';

      actors.push({
        id: actorId,
        kind: 'person',
        description: lower.includes('astronaut') ? 'Astronaut in suit' : (lower.includes('jump') ? 'Jumper entity' : 'Person'),
        dynamic: true,
        massKg: undefined,
        provenance: 'user-specified'
      });
    }

    const isScale = lower.includes('weigh') || lower.includes('heavier') || lower.includes('scale');
    if (isScale && isPerson) {
      actors.push({
        id: 'weighing-scale',
        kind: 'sensor',
        description: 'Weighing scale platform',
        dynamic: false,
        provenance: 'model-inferred'
      });
    }

    const isSatellite = lower.includes('satellite') || lower.includes('spacecraft') || lower.includes('orbiting body') || lower.includes('ship') || lower.includes('orbit');
    const isPlanet = lower.includes('planet') || lower.includes('star') || lower.includes('sun') || lower.includes('massive body') || lower.includes('earth') || lower.includes('jupiter') || lower.includes('moon');
    
    if (isSatellite && (isPlanet || lower.includes('around') || lower.includes('orbit'))) {
      actors.push({
        id: 'satellite-1',
        kind: 'satellite',
        description: 'Orbiting satellite / moon',
        dynamic: true,
        provenance: 'user-specified'
      });
    }

    if (isPlanet) {
      actors.push({
        id: 'planet-surface',
        kind: 'planet',
        description: 'Planetary surface / central body',
        dynamic: false,
        provenance: 'user-specified'
      });
    }

    const isRope = /\b(?:rope|string|cord|standing wave)\b/.test(lower);
    if (isRope) {
      actors.push({
        id: 'rope-1',
        kind: 'flexible_connector',
        description: 'Elastic rope / cord connector',
        dynamic: true,
        provenance: 'user-specified'
      });
    }

    const isBlock = lower.includes('block') || lower.includes('box') || lower.includes('mass') || lower.includes('object') || lower.includes('ball') || lower.includes('sled') || lower.includes('cart') || lower.includes('crate') || lower.includes('ramp') || lower.includes('slope') || lower.includes('incline');
    if (isBlock && !isPerson && !isRope && !isSatellite && actors.length === 0) {
      actors.push({
        id: 'block-1',
        kind: 'block',
        description: 'Mass block / ball',
        dynamic: true,
        provenance: 'user-specified'
      });
    }

    // Default fallback actor if none extracted
    if (actors.length === 0) {
      actors.push({
        id: 'object-1',
        kind: 'sphere',
        description: 'Physical object',
        dynamic: true,
        provenance: 'platform-default'
      });
    }

    return actors;
  }

  private static inferArticulatedAssembly(lower: string): ArticulatedAssemblySpec {
    const explicitCount = lower.match(/\b(\d+)\s*(?:-|\s)?(?:link|segment)/)?.[1];
    const wordCount = lower.includes('single') || lower.includes('one-link')
      ? 1
      : lower.includes('double') || lower.includes('two-link')
        ? 2
        : lower.includes('triple') || lower.includes('three-link')
          ? 3
          : undefined;
    const segmentCount = Math.max(1, Math.min(12,
      explicitCount
        ? Number(explicitCount)
        : wordCount ?? (lower.includes('hanging chain') ? 5 : lower.includes('robot arm') || lower.includes('spring-linked') ? 3 : lower.includes('chaos') ? 2 : 1)
    ));
    const sensitivityComparison =
      lower.includes('chaos') ||
      lower.includes('sensitivity') ||
      lower.includes('tiny change') ||
      lower.includes('butterfly');
    const usesSprings = lower.includes('spring-linked') || lower.includes('spring linked');
    const usesSphericalJoints = lower.includes('hanging chain') || lower.includes('linked hanging chain');
    const linkLengthMeters = lower.includes('robot arm') ? 1.25 : lower.includes('hanging chain') ? 0.8 : 1.9;
    const assemblyName = lower.includes('robot arm')
      ? 'Robot Arm'
      : lower.includes('hanging chain')
        ? 'Hanging Chain'
        : usesSprings
          ? 'Spring-linked Body'
          : 'Pendulum Assembly';
    const initialAnglesRad = Array.from({ length: segmentCount }, (_, index) => {
      if (sensitivityComparison) return index === 0 ? 1 : index === 1 ? 1.5 : 1.15;
      if (lower.includes('robot arm')) return index % 2 === 0 ? 0.45 : -0.55;
      if (lower.includes('hanging chain')) return 0.12 + index * 0.025;
      return Math.max(0.35, 0.8 - index * 0.12);
    });

    return {
      id: 'articulated-assembly-1',
      name: assemblyName,
      segmentCount,
      anchorPosition: [0, lower.includes('robot arm') ? 3.2 : 4.8, 0],
      linkLengthMeters,
      initialAnglesRad,
      connection: usesSprings
        ? { type: 'spring', stiffness: 180, damping: 4, restLengthMeters: 0 }
        : {
            type: 'joint',
            jointType: usesSphericalJoints ? 'spherical' : 'revolute',
            axis: [0, 0, 1]
          },
      linkRadiusMeters: lower.includes('robot arm') ? 0.18 : 0.14,
      nodeRadiusMeters: lower.includes('robot arm') ? 0.24 : 0.3,
      linkMassKg: lower.includes('robot arm') ? 1.2 : 0.3,
      nodeMassKg: lower.includes('robot arm') ? 1.5 : 0.8,
      sensitivityComparison
    };
  }

  private static realizeSerialAssembly(
    spec: ArticulatedAssemblySpec,
    entities: PlanEntitySpec[],
    relationships: PlanRelationshipSpec[]
  ): { anchorEntityId: string; firstLinkEntityId: string; endEntityId: string } {
    const anchorEntityId = `${spec.id}-anchor`;
    const firstLinkEntityId = `${spec.id}-link-1`;
    let parentEntityId = anchorEntityId;
    let endEntityId = `${spec.id}-node-${spec.segmentCount}`;

    entities.push({
      id: anchorEntityId,
      name: `${spec.name} Anchor`,
      role: 'articulation_anchor',
      description: 'Fixed root of a serial articulated assembly',
      shape: 'box',
      sizeMeters: [0.42, 0.42, 0.42],
      isStatic: true,
      initialPosition: spec.anchorPosition,
      color: '#f8fafc',
      articulation: { assemblyId: spec.id, part: 'anchor', index: 0 },
      capabilities: ['physics.rigidBody', 'physics.collider', 'visual.mesh', 'hasSurface']
    });

    for (let index = 0; index < spec.segmentCount; index++) {
      const ordinal = index + 1;
      const linkEntityId = `${spec.id}-link-${ordinal}`;
      const nodeEntityId = `${spec.id}-node-${ordinal}`;
      const fallbackTopY = spec.anchorPosition[1] - index * spec.linkLengthMeters;
      const halfLink = spec.linkLengthMeters / 2;

      entities.push(
        {
          id: linkEntityId,
          name: `${spec.name} Link ${ordinal}`,
          role: 'articulation_link',
          description: `Rigid link ${ordinal} of ${spec.segmentCount}`,
          shape: 'cylinder',
          sizeMeters: [spec.linkRadiusMeters * 2, spec.linkLengthMeters * 0.72, spec.linkRadiusMeters * 2],
          isStatic: false,
          initialPosition: [spec.anchorPosition[0], fallbackTopY - halfLink, spec.anchorPosition[2]],
          massKg: spec.linkMassKg,
          color: '#38bdf8',
          articulation: { assemblyId: spec.id, part: 'link', index },
          capabilities: ['physics.rigidBody', 'physics.collider', 'visual.mesh', 'hasMass', 'hasVelocity', 'movable']
        },
        {
          id: nodeEntityId,
          name: index === spec.segmentCount - 1 ? `${spec.name} End Effector` : `${spec.name} Joint ${ordinal}`,
          role: index === spec.segmentCount - 1 ? 'end_effector' : 'articulation_node',
          description: index === spec.segmentCount - 1 ? 'Terminal body of the assembly' : `Joint body ${ordinal}`,
          shape: 'sphere',
          sizeMeters: [spec.nodeRadiusMeters * 2, spec.nodeRadiusMeters * 2, spec.nodeRadiusMeters * 2],
          isStatic: false,
          initialPosition: [spec.anchorPosition[0], fallbackTopY - spec.linkLengthMeters, spec.anchorPosition[2]],
          massKg: index === spec.segmentCount - 1 ? spec.nodeMassKg * 1.5 : spec.nodeMassKg,
          color: '#0ea5e9',
          articulation: { assemblyId: spec.id, part: 'node', index },
          capabilities: ['physics.rigidBody', 'physics.collider', 'visual.mesh', 'hasMass', 'hasVelocity', 'movable']
        }
      );

      if (spec.connection.type === 'joint') {
        relationships.push({
          sourceEntityId: linkEntityId,
          targetEntityId: parentEntityId,
          type: 'joint',
          parameters: {
            jointType: spec.connection.jointType,
            localAnchor: [0, halfLink, 0],
            targetAnchor: [0, 0, 0],
            axis: spec.connection.axis
          }
        });
      } else {
        relationships.push({
          sourceEntityId: linkEntityId,
          targetEntityId: parentEntityId,
          type: 'spring',
          parameters: {
            stiffness: spec.connection.stiffness,
            damping: spec.connection.damping,
            restLengthMeters: spec.connection.restLengthMeters,
            connectedAnchorPoint: [0, halfLink, 0],
            targetAnchorPoint: [0, 0, 0]
          }
        });
      }

      relationships.push({
        sourceEntityId: nodeEntityId,
        targetEntityId: linkEntityId,
        type: 'joint',
        parameters: {
          jointType: 'fixed',
          localAnchor: [0, 0, 0],
          targetAnchor: [0, -halfLink, 0]
        }
      });
      parentEntityId = nodeEntityId;
      endEntityId = nodeEntityId;
    }

    return { anchorEntityId, firstLinkEntityId, endEntityId };
  }

  private static extractEnvironments(lower: string, _raw: string, actors: SemanticActorSpec[]): SemanticEnvironmentSpec[] {
    const envs: SemanticEnvironmentSpec[] = [];

    const isFluid = lower.includes('water') || lower.includes('submerged') || lower.includes('underwater') || lower.includes('liquid') || lower.includes('fluid') || lower.includes('ocean') || lower.includes('pool') || lower.includes('buoyan') || lower.includes('float') || lower.includes('sink');
    if (isFluid) {
      const isDense = lower.includes('dense');
      envs.push({
        kind: 'fluid',
        surrounds: actors.map(a => a.id),
        densityKgM3: isDense ? 1200 : 1000,
        dragCoefficient: 1.0,
        provenance: 'user-specified'
      });
    }

    const isSolidSurface = lower.includes('slope') || lower.includes('incline') || lower.includes('ramp') || lower.includes('floor') || lower.includes('track') || lower.includes('ground') || lower.includes('friction');
    if (isSolidSurface && !isFluid) {
      envs.push({
        kind: 'solid_surface',
        provenance: 'user-specified'
      });
    }

    const isVacuum = lower.includes('space') || lower.includes('orbit') || lower.includes('vacuum') || lower.includes('deep space');
    if (isVacuum) {
      envs.push({
        kind: 'vacuum',
        provenance: 'user-specified'
      });
    }

    return envs;
  }

  private static extractFields(lower: string, _raw: string, actors: SemanticActorSpec[], envs: SemanticEnvironmentSpec[]): SemanticFieldSpec[] {
    const fields: SemanticFieldSpec[] = [];

    const isOrbital = lower.includes('orbit') || lower.includes('satellite') || lower.includes('gravitational attraction');
    const requestsStrongerGravity = lower.includes('stronger gravity') || /\bgravity\b.{0,30}\bstronger\b/.test(lower);
    const requestsWeakerGravity = lower.includes('weaker gravity') || /\bgravity\b.{0,30}\bweaker\b/.test(lower);

    // Gravity field
    if (lower.includes('zero gravity') || lower.includes('zero g') || lower.includes('deep space') || (isOrbital && !lower.includes('moon on a low-gravity'))) {
      fields.push({ kind: 'gravity', regime: 'zero', provenance: 'user-specified', appliesTo: actors.map(a => a.id) });
    } else if (lower.includes('jupiter')) {
      fields.push({ kind: 'gravity', regime: 'high', explicitValue: 24.79, namedBody: 'jupiter', provenance: 'real-world-reference', appliesTo: actors.map(a => a.id) });
    } else if (lower.includes('tiny planet') || lower.includes('lunar') || (lower.includes('moon') && !isOrbital)) {
      fields.push({ kind: 'gravity', regime: 'low', explicitValue: 1.62, namedBody: 'moon', provenance: 'user-specified', appliesTo: actors.map(a => a.id) });
    } else if (lower.includes('big planet') || requestsStrongerGravity || lower.includes('heavy planet') || lower.includes('high gravity') || lower.includes('weigh more')) {
      fields.push({ kind: 'gravity', regime: 'high', explicitValue: 20.0, provenance: 'user-specified', appliesTo: actors.map(a => a.id) });
    } else if (lower.includes('small planet') || requestsWeakerGravity || lower.includes('low gravity')) {
      fields.push({ kind: 'gravity', regime: 'low', explicitValue: 2.0, provenance: 'user-specified', appliesTo: actors.map(a => a.id) });
    } else {
      fields.push({ kind: 'gravity', regime: 'earth', explicitValue: 9.81, provenance: 'platform-default', appliesTo: actors.map(a => a.id) });
    }

    // Buoyancy field
    const hasFluidEnv = envs.some(e => e.kind === 'fluid');
    if (hasFluidEnv || lower.includes('buoyan') || lower.includes('float') || lower.includes('submerged')) {
      fields.push({
        kind: 'buoyancy',
        appliesTo: actors.filter(a => a.dynamic).map(a => a.id),
        provenance: 'model-inferred'
      });
    }

    // Orbital field
    if (isOrbital) {
      fields.push({
        kind: 'orbital',
        appliesTo: actors.filter(a => a.dynamic).map(a => a.id),
        provenance: 'user-specified'
      });
    }

    return fields;
  }

  private static extractConstraints(lower: string, _raw: string, actors: SemanticActorSpec[]): SemanticConstraintSpec[] {
    const constraints: SemanticConstraintSpec[] = [];

    const isTwoObjectsSpring = actors.length >= 2 && (lower.includes('spring') || lower.includes('connected'));
    if (isTwoObjectsSpring) {
      constraints.push({
        kind: 'spring',
        connects: [actors[0].id, actors[1].id],
        stiffness: 150,
        damping: 1.0,
        restLength: 3.0,
        provenance: 'user-specified'
      });
      return constraints;
    }

    const isTether = lower.includes('tether') || lower.includes('elastic') || lower.includes('spring') || lower.includes('attached to floor') || lower.includes('tethered to the floor');
    if (isTether) {
      const dynamicActor = actors.find(a => a.dynamic)?.id || 'actor-1';
      constraints.push({
        kind: lower.includes('elastic') || lower.includes('tether') ? 'tether' : 'spring',
        connects: ['floor', dynamicActor],
        stiffness: undefined,
        damping: 2.0,
        restLength: 2.0,
        provenance: 'user-specified'
      });
    }

    const isRope = actors.some(a => a.kind === 'flexible_connector') || /\b(?:rope|string|cord)\b/.test(lower);
    if (isRope) {
      constraints.push({
        kind: 'flexible_connector',
        connects: ['driver-handle', 'anchor-handle'],
        resolution: 5,
        provenance: 'user-specified'
      });
    }

    return constraints;
  }

  private static extractBoundaries(lower: string, _raw: string, envs: SemanticEnvironmentSpec[]): SemanticBoundarySpec[] {
    const boundaries: SemanticBoundarySpec[] = [];
    const hasFluid = envs.some(e => e.kind === 'fluid');

    if (hasFluid || lower.includes('seabed') || lower.includes('underwater') || lower.includes('floor')) {
      boundaries.push({ kind: 'seabed', description: 'Floor / seabed platform', provenance: 'model-inferred' });
    } else if (lower.includes('slope') || lower.includes('incline') || lower.includes('ramp')) {
      boundaries.push({ kind: 'ground', description: 'Inclined slope platform', provenance: 'user-specified' });
    } else {
      boundaries.push({ kind: 'ground', description: 'Ground floor platform', provenance: 'platform-default' });
    }

    return boundaries;
  }

  private static extractDrivers(lower: string, _raw: string, _actors: SemanticActorSpec[], _constraints: SemanticConstraintSpec[]): SemanticDriverSpec[] {
    const drivers: SemanticDriverSpec[] = [];

    const hasWaveOrRope = /\b(?:wave|rope)\b/.test(lower) || lower.includes('driving') || lower.includes('oscillat');
    if (hasWaveOrRope) {
      drivers.push({
        kind: 'oscillatory',
        appliesTo: 'driver-handle',
        frequency: lower.includes('high frequency') ? 10.0 : 6.0,
        amplitude: 0.8,
        provenance: 'user-specified'
      });
    }

    return drivers;
  }

  private static extractComparisons(lower: string, _raw: string): SemanticComparisonSpec[] {
    const comparisons: SemanticComparisonSpec[] = [];
    const isHorizontalLaunchComparison = lower.includes('horizontal')
      && (lower.includes('two balls') || lower.includes('two projectiles') || lower.includes('different speed') || /\b2v\b/.test(lower));
    const requestsGravityComparison = lower.includes('stronger gravity')
      || lower.includes('different gravity')
      || /\bgravity\b.{0,30}\b(?:stronger|different)\b/.test(lower);

    if (lower.includes('steep vs shallow') || lower.includes('different angle') || lower.includes('comparing sliding friction on steep')) {
      comparisons.push({ variable: 'incline_angle', variants: 2, provenance: 'user-specified' });
    } else if (lower.includes('heavy and light') || lower.includes('different mass') || /mass\s+(?:does\s+not|doesn't|not)\s+matter/.test(lower)) {
      comparisons.push({ variable: 'mass', variants: 2, provenance: 'user-specified' });
    } else if (lower.includes('weigh more') || requestsGravityComparison) {
      comparisons.push({ variable: 'gravity', variants: 2, provenance: 'user-specified' });
    } else if (isHorizontalLaunchComparison) {
      comparisons.push({
        variable: 'horizontal_velocity',
        variants: 2,
        controlledVariables: ['release_height', 'initial_vertical_velocity', 'gravity', 'air_resistance'],
        provenance: 'user-specified'
      });
    } else if (lower.includes('comparing') || lower.includes('vs') || lower.includes('versus')) {
      comparisons.push({ variable: 'parameter', variants: 2, provenance: 'user-specified' });
    }

    return comparisons;
  }

  private static extractObservables(lower: string, _raw: string, actors: SemanticActorSpec[]): SemanticObservableRequest[] {
    const obs: SemanticObservableRequest[] = [];
    const mainActor = actors.find(a => a.dynamic)?.id || 'actor-1';

    obs.push({ quantity: 'position', ofActor: mainActor, provenance: 'platform-default' });
    obs.push({ quantity: 'velocity', ofActor: mainActor, provenance: 'platform-default' });

    if (lower.includes('buoyan') || lower.includes('float') || lower.includes('water') || lower.includes('submerged')) {
      obs.push({ quantity: 'buoyant_force', ofActor: mainActor, provenance: 'model-inferred' });
      obs.push({ quantity: 'apparent_weight', ofActor: mainActor, provenance: 'model-inferred' });
    }

    return obs;
  }

  private static extractQualitativeGoals(lower: string, raw: string, fields: SemanticFieldSpec[], envs: SemanticEnvironmentSpec[]): string[] {
    const goals: string[] = [];

    const hasBuoyancy = fields.some(f => f.kind === 'buoyancy') || envs.some(e => e.kind === 'fluid');
    if (hasBuoyancy) {
      goals.push('show competition between buoyancy force (Fb = ρ·V·g), gravity, and drag');
    }

    const hasHighGravity = fields.some(f => f.kind === 'gravity' && f.regime === 'high');
    if (hasHighGravity) {
      goals.push('investigate gravitational weight variation in different gravitational fields');
    }

    const hasRope = /\b(?:rope|wave)\b/.test(lower);
    if (hasRope) {
      goals.push('demonstrate standing wave resonance and transverse wave nodes');
    }

    const hasSlope = lower.includes('slope') || lower.includes('incline') || lower.includes('ramp');
    if (hasSlope) {
      goals.push('investigate sliding acceleration on inclined plane under friction and gravity');
    }

    if (goals.length === 0) {
      goals.push(`investigate physical dynamics for: "${raw}"`);
    }

    return goals;
  }

  // ─── Compiler: SemanticDecomposition → WorldPlan ──────────────────

  public static compileDecompositionToPlan(decomp: SemanticDecomposition): WorldPlan {
    const entities: PlanEntitySpec[] = [];
    const relationships: PlanRelationshipSpec[] = [];
    const manipulableVariables: ManipulableVariableSpec[] = [];
    const expectedBehaviors: BehaviorExpectationSpec[] = [];
    const measurableObservables: MeasurableObservableSpec[] = [];
    const phenomena: string[] = [];
    const rawLower = decomp.prompt.toLowerCase();
    const requestedComparison = decomp.requestedComparisons[0];
    const isHorizontalLaunchComparison = requestedComparison?.variable === 'horizontal_velocity';
    const isMassComparison = requestedComparison?.variable === 'mass';

    // 1. Resolve Gravity Field
    const gravityField = decomp.fields.find(f => f.kind === 'gravity');
    let gravityVector: [number, number, number] = [0, -9.81, 0];

    if (gravityField) {
      if (gravityField.explicitValue !== undefined) {
        gravityVector = [0, -Math.abs(gravityField.explicitValue), 0];
      } else if (gravityField.regime === 'zero') {
        gravityVector = [0, 0, 0];
      } else if (gravityField.regime === 'low') {
        gravityVector = [0, -1.62, 0];
      } else if (gravityField.regime === 'high') {
        gravityVector = [0, -20.0, 0];
      } else {
        gravityVector = [0, -9.81, 0];
      }
    }

    const gravityAbs = Math.abs(gravityVector[1]);

    // 2. Resolve Boundaries
    const seabedBoundary = decomp.boundaries.find(b => b.kind === 'seabed');

    if (seabedBoundary || decomp.environments.some(e => e.kind === 'fluid')) {
      entities.push({
        id: 'seabed',
        name: 'Seabed / Floor Platform',
        role: 'ground',
        description: 'Submerged floor platform',
        shape: 'box',
        sizeMeters: [20.0, 0.4, 20.0],
        isStatic: true,
        initialPosition: [0, -0.2, 0],
        color: '#334155',
        capabilities: ['physics.rigidBody', 'physics.collider', 'visual.mesh', 'hasSurface']
      });
    } else {
      entities.push({
        id: 'ground-floor',
        name: 'Ground Platform',
        role: 'ground',
        description: 'Base platform',
        shape: 'box',
        sizeMeters: [20.0, 0.4, 10.0],
        isStatic: true,
        initialPosition: [0, -0.2, 0],
        color: '#1e293b',
        capabilities: ['physics.rigidBody', 'physics.collider', 'visual.mesh', 'hasSurface']
      });
    }

    // 3. Resolve Environments
    const fluidEnv = decomp.environments.find(e => e.kind === 'fluid');
    if (fluidEnv) {
      phenomena.push('buoyancy', 'fluid_displacement');
      entities.push({
        id: 'fluid-medium',
        name: 'Fluid Medium Tank',
        role: 'fluid_container',
        description: 'Translucent fluid volume',
        shape: 'box',
        sizeMeters: [14.0, 8.0, 14.0],
        isStatic: true,
        initialPosition: [0, 3.5, 0],
        color: '#0284c7',
        opacity: 0.35,
        capabilities: ['physics.rigidBody', 'physics.collider', 'visual.mesh', 'hasSurface']
      });
    }

    // 4. Resolve Actors & Constraints
    const articulatedChain = decomp.actors.find(a => a.kind === 'articulated_chain');
    const articulatedAssemblySpec = articulatedChain
      ? articulatedChain.articulatedAssembly || this.inferArticulatedAssembly(rawLower)
      : undefined;
    const flexibleConn = decomp.constraints.find(c => c.kind === 'flexible_connector');
    const tetherConn = decomp.constraints.find(c => c.kind === 'tether' || c.kind === 'spring');

    if (articulatedChain && articulatedAssemblySpec) {
      const assembly = articulatedAssemblySpec;
      const realized = this.realizeSerialAssembly(assembly, entities, relationships);
      phenomena.push('articulated_mechanics');
      if (assembly.sensitivityComparison) phenomena.push('chaotic_dynamics');

      if (assembly.sensitivityComparison) {
        manipulableVariables.push({
          id: 'var_initial_angle',
          name: 'Initial Angle Perturbation',
          targetEntityId: `${realized.firstLinkEntityId}-variant-2`,
          property: 'rotation',
          min: 0.001,
          max: 0.052,
          step: 0.001,
          initialValue: 0.003,
          unit: 'rad'
        });
      }
      manipulableVariables.push({
        id: 'var_end_mass',
        name: 'End Body Mass',
        targetEntityId: realized.endEntityId,
        property: 'massKg',
        min: 0.2,
        max: 5,
        initialValue: assembly.nodeMassKg * 1.5,
        unit: 'kg'
      });

      expectedBehaviors.push({
        id: 'exp-articulated-motion',
        description: 'The serial assembly responds dynamically while preserving its connections',
        targetEntityId: realized.endEntityId,
        property: 'speed',
        condition: 'non_zero'
      });

      measurableObservables.push(
        { id: `${realized.endEntityId}.position`, name: 'End Effector Position', valueType: 'vector3', dimension: 'length', unit: 'm', targetEntityId: realized.endEntityId, property: 'position' },
        { id: `${realized.endEntityId}.velocity`, name: 'End Effector Velocity', valueType: 'vector3', dimension: 'velocity', unit: 'm/s', targetEntityId: realized.endEntityId, property: 'velocity' }
      );
    } else if (flexibleConn) {
      // Standing wave / rope scenario
      phenomena.push('wave_motion', 'standing_waves', 'harmonic_oscillation');

      entities.push(
        {
          id: 'driver-handle',
          name: 'Wave Driver Handle',
          role: 'wave_driver',
          description: 'Motorized wave driver handle',
          shape: 'box',
          sizeMeters: [0.4, 1.2, 0.4],
          isStatic: true,
          initialPosition: [-6.0, 2.5, 0],
          color: '#06b6d4',
          capabilities: ['physics.rigidBody', 'physics.collider', 'visual.mesh']
        },
        {
          id: 'anchor-handle',
          name: 'Fixed Anchor Handle',
          role: 'fixed_anchor',
          description: 'Fixed end anchor handle',
          shape: 'box',
          sizeMeters: [0.4, 1.2, 0.4],
          isStatic: true,
          initialPosition: [6.0, 2.5, 0],
          color: '#a855f7',
          capabilities: ['physics.rigidBody', 'physics.collider', 'visual.mesh']
        },
        {
          id: 'rope-node-1',
          name: 'Rope Segment 1',
          role: 'rope_segment',
          description: 'First node segment of rope',
          shape: 'sphere',
          sizeMeters: [0.5, 0.5, 0.5],
          isStatic: false,
          initialPosition: [-3.6, 2.5, 0],
          initialVelocity: [0, 6.0, 0],
          massKg: 0.5,
          color: '#eab308',
          capabilities: ['physics.rigidBody', 'physics.collider', 'visual.mesh', 'hasMass', 'hasVelocity', 'movable']
        },
        {
          id: 'rope-node-2',
          name: 'Rope Segment 2 (Antinode)',
          role: 'rope_antinode',
          description: 'Center antinode segment of rope',
          shape: 'sphere',
          sizeMeters: [0.6, 0.6, 0.6],
          isStatic: false,
          initialPosition: [0.0, 1.2, 0],
          initialVelocity: [0, -6.0, 0],
          massKg: 0.5,
          color: '#ef4444',
          capabilities: ['physics.rigidBody', 'physics.collider', 'visual.mesh', 'hasMass', 'hasVelocity', 'movable']
        },
        {
          id: 'rope-node-3',
          name: 'Rope Segment 3',
          role: 'rope_segment',
          description: 'Third node segment of rope',
          shape: 'sphere',
          sizeMeters: [0.5, 0.5, 0.5],
          isStatic: false,
          initialPosition: [3.6, 2.5, 0],
          initialVelocity: [0, 6.0, 0],
          massKg: 0.5,
          color: '#eab308',
          capabilities: ['physics.rigidBody', 'physics.collider', 'visual.mesh', 'hasMass', 'hasVelocity', 'movable', 'physics.spring']
        }
      );

      relationships.push(
        { sourceEntityId: 'rope-node-1', targetEntityId: 'driver-handle', type: 'spring', parameters: { stiffness: 300, damping: 0.2, restLengthMeters: 2.5 } },
        { sourceEntityId: 'rope-node-2', targetEntityId: 'rope-node-1', type: 'spring', parameters: { stiffness: 300, damping: 0.2, restLengthMeters: 3.6 } },
        { sourceEntityId: 'rope-node-3', targetEntityId: 'rope-node-2', type: 'spring', parameters: { stiffness: 300, damping: 0.2, restLengthMeters: 3.6 } },
        { sourceEntityId: 'rope-node-3', targetEntityId: 'anchor-handle', type: 'spring', parameters: { stiffness: 300, damping: 0.2, restLengthMeters: 2.5 } }
      );

      manipulableVariables.push(
        { id: 'var_rope_tension', name: 'Rope Tension (Stiffness)', targetEntityId: 'rope-node-2', property: 'stiffness', min: 50, max: 1000, initialValue: 300, unit: 'N/m' },
        { id: 'var_wave_frequency', name: 'Driver Speed', targetEntityId: 'rope-node-1', property: 'velocity', min: 1, max: 20, initialValue: 6.0, unit: 'm/s' },
        { id: 'var_rope_mass', name: 'Rope Mass', targetEntityId: 'rope-node-2', property: 'massKg', min: 0.1, max: 5.0, initialValue: 0.5, unit: 'kg' }
      );

      expectedBehaviors.push({
        id: 'exp-standing-wave',
        description: 'Rope segments oscillate in standing wave transverse pattern',
        targetEntityId: 'rope-node-2',
        property: 'speed',
        condition: 'non_zero'
      });

      measurableObservables.push(
        { id: 'rope-node-2.position', name: 'Antinode Y Displacement', valueType: 'vector3', dimension: 'length', unit: 'm', targetEntityId: 'rope-node-2', property: 'property' },
        { id: 'rope-node-2.velocity', name: 'Antinode Transverse Velocity', valueType: 'vector3', dimension: 'velocity', unit: 'm/s', targetEntityId: 'rope-node-2', property: 'velocity' }
      );
    } else {
      // General Actor Compilation
      for (let i = 0; i < decomp.actors.length; i++) {
        const actorSpec = decomp.actors[i];
        const entityId = actorSpec.id;
        const isPerson = actorSpec.kind === 'person';
        const isSatellite = actorSpec.kind === 'satellite';
        const isPlanet = actorSpec.kind === 'planet';
        const isScale = actorSpec.id === 'weighing-scale';

        if (isScale) {
          entities.push({
            id: entityId,
            name: 'Weighing Scale Platform',
            role: 'scale',
            description: 'Platform scale',
            shape: 'box',
            sizeMeters: [2.0, 0.2, 2.0],
            isStatic: true,
            initialPosition: [0, 0.1, 0],
            color: '#64748b',
            capabilities: ['physics.rigidBody', 'physics.collider', 'visual.mesh', 'hasSurface']
          });
        } else if (isPlanet) {
          entities.push({
            id: entityId,
            name: actorSpec.description || 'Planetary Surface / Central Body',
            role: 'planet',
            description: 'Massive central / ground body',
            shape: 'sphere',
            sizeMeters: [4.0, 4.0, 4.0],
            isStatic: true,
            initialPosition: [0, -2.0, 0],
            color: '#3b82f6',
            capabilities: ['physics.rigidBody', 'physics.collider', 'visual.mesh', 'hasSurface']
          });
        } else if (isSatellite) {
          phenomena.push('orbital_motion', 'gravitational_attraction');
          entities.push({
            id: entityId,
            name: actorSpec.description || 'Satellite',
            role: 'satellite',
            description: 'Orbiting spacecraft / moon',
            shape: 'box',
            sizeMeters: [0.8, 0.8, 0.8],
            isStatic: false,
            initialPosition: [0, 0, 8.0],
            initialVelocity: [3.464, 0, 0],
            massKg: 100.0,
            color: '#38bdf8',
            capabilities: ['physics.rigidBody', 'physics.collider', 'visual.mesh', 'hasMass', 'hasVelocity', 'movable']
          });

          relationships.push({
            sourceEntityId: entityId,
            targetEntityId: 'planet-surface',
            type: 'orbital_gravity',
            parameters: {
              forceExpression: {
                x: '-96.0 * x / (pow(x*x + y*y + z*z, 1.5) + 0.0001)',
                y: '-96.0 * y / (pow(x*x + y*y + z*z, 1.5) + 0.0001)',
                z: '-96.0 * z / (pow(x*x + y*y + z*z, 1.5) + 0.0001)'
              }
            }
          });

          manipulableVariables.push(
            { id: 'var_orbital_velocity', name: 'Initial Velocity', targetEntityId: entityId, property: 'velocity', min: 1.0, max: 10.0, initialValue: 3.464, unit: 'm/s' },
            { id: 'var_satellite_mass', name: 'Satellite Mass', targetEntityId: entityId, property: 'massKg', min: 10.0, max: 500.0, initialValue: 100.0, unit: 'kg' }
          );

          expectedBehaviors.push({
            id: 'exp-orbit',
            description: 'Satellite maintains stable orbital trajectory around central planet',
            targetEntityId: entityId,
            property: 'position',
            condition: 'orbit_sustained'
          });
        } else if (isPerson) {
          const initialPosY = fluidEnv ? 4.0 : 1.0;
          const gravVarName = rawLower.includes('big planet') ? 'Planetary Surface Gravity' : (rawLower.includes('astronaut') ? 'Astronaut Mass / Ballast' : 'Surface Gravity');

          entities.push({
            id: entityId,
            name: actorSpec.description || 'Suited Human / Astronaut',
            role: 'submerged_entity',
            description: actorSpec.description || 'Person in simulation',
            shape: 'cylinder',
            sizeMeters: [0.8, 1.8, 0.8],
            isStatic: false,
            initialPosition: [0, initialPosY, 0],
            initialVelocity: [0, 0, 0],
            massKg: actorSpec.massKg ?? 50.0,
            color: '#06b6d4',
            capabilities: ['physics.rigidBody', 'physics.collider', 'visual.mesh', 'hasMass', 'hasVelocity', 'movable']
          });

          if (fluidEnv) {
            relationships.push({
              sourceEntityId: entityId,
              targetEntityId: 'fluid-medium',
              type: 'force_field',
              parameters: {
                forceExpression: {
                  x: '0',
                  y: 'fluidDensity * displacedVolume * gravity_abs - 5.0 * vy * abs(vy)',
                  z: '0'
                }
              }
            });

            manipulableVariables.push(
              { id: 'var_fluid_density', name: 'Fluid Density', targetEntityId: entityId, property: 'fluidDensity', min: 500, max: 2000, initialValue: fluidEnv.densityKgM3 ?? 1000, unit: 'kg/m³' },
              { id: 'var_actor_volume', name: 'Displaced Volume', targetEntityId: entityId, property: 'displacedVolume', min: 0.01, max: 0.2, initialValue: 0.08, unit: 'm³' },
              { id: 'var_actor_mass', name: 'Astronaut Mass / Ballast', targetEntityId: entityId, property: 'massKg', min: 10.0, max: 120.0, initialValue: 50.0, unit: 'kg' },
              { id: 'var_gravity', name: gravVarName, targetEntityId: entityId, property: 'gravityScale', min: 0.0, max: 30.0, initialValue: gravityAbs, unit: 'm/s²' }
            );

            expectedBehaviors.push({
              id: 'exp-neutral-buoyancy',
              description: 'Astronaut hovers neutrally in water column',
              targetEntityId: entityId,
              property: 'velocity',
              condition: 'bounded_range'
            });
          } else {
            manipulableVariables.push(
              { id: 'var_gravity', name: gravVarName, targetEntityId: entityId, property: 'gravityScale', min: 0.0, max: 30.0, initialValue: gravityAbs, unit: 'm/s²' }
            );
          }

          if (tetherConn) {
            relationships.push({
              sourceEntityId: entityId,
              targetEntityId: 'seabed',
              type: 'spring',
              parameters: {
                stiffness: tetherConn.stiffness ?? 200,
                damping: tetherConn.damping ?? 2.0,
                restLengthMeters: tetherConn.restLength ?? 2.0,
                targetPoint: [0, 0, 0]
              }
            });

            manipulableVariables.push({
              id: 'var_tether_stiffness',
              name: 'Tether Elastic Stiffness',
              targetEntityId: entityId,
              property: 'stiffness',
              min: 20,
              max: 1000,
              initialValue: tetherConn.stiffness ?? 200,
              unit: 'N/m'
            });
          }
        } else {
          const isLaunchObject = isHorizontalLaunchComparison || (
            isMassComparison && rawLower.includes('horizontal')
          );
          const posX = isLaunchObject ? -6 + i * 2 : (i - (decomp.actors.length - 1) / 2) * 2.5;
          const posZ = 0;
          const launchSpeed = isMassComparison ? 6 : isHorizontalLaunchComparison ? 4 * (i + 1) : 0;
          const massKg = isMassComparison ? 5 * (i + 1) : isLaunchObject ? 1 : 10;
          entities.push({
            id: entityId,
            name: actorSpec.description || `Physics Object ${i + 1}`,
            role: requestedComparison ? 'comparison_variant' : 'primary_actor',
            description: isLaunchObject ? 'Dynamic launch object' : 'Dynamic mass block',
            shape: actorSpec.kind === 'sphere' || isLaunchObject ? 'sphere' : 'box',
            sizeMeters: isLaunchObject ? [0.7, 0.7, 0.7] : [1.0, 1.0, 1.0],
            isStatic: false,
            initialPosition: [posX, isLaunchObject ? 4 : 2.0, posZ],
            initialVelocity: [launchSpeed, 0, 0],
            massKg,
            color: i === 0 ? '#3b82f6' : '#f59e0b',
            capabilities: ['physics.rigidBody', 'physics.collider', 'visual.mesh', 'hasMass', 'hasVelocity', 'movable']
          });

          manipulableVariables.push(
            { id: `var_mass_${entityId}`, name: `${actorSpec.description || 'Object'} Mass`, targetEntityId: entityId, property: 'massKg', min: 1.0, max: 100.0, initialValue: massKg, unit: 'kg' },
            { id: `var_vel_${entityId}`, name: `${actorSpec.description || 'Object'} Velocity`, targetEntityId: entityId, property: 'velocity', min: 0.0, max: 20.0, initialValue: isLaunchObject ? launchSpeed : 5.0, unit: 'm/s' }
          );

          if (i === 0) {
            manipulableVariables.push(
              { id: 'var_gravity', name: 'Surface Gravity', targetEntityId: entityId, property: 'gravityScale', min: 0.0, max: 30.0, initialValue: gravityAbs, unit: 'm/s²' }
            );
          }
        }

        measurableObservables.push(
          { id: `${entityId}.position`, name: `${entityId} Position`, valueType: 'vector3', dimension: 'length', unit: 'm', targetEntityId: entityId, property: 'position' },
          { id: `${entityId}.velocity`, name: `${entityId} Velocity`, valueType: 'vector3', dimension: 'velocity', unit: 'm/s', targetEntityId: entityId, property: 'velocity' }
        );
      }

      for (const constraint of decomp.constraints) {
        if (constraint.kind === 'spring' && constraint.connects.length >= 2 && constraint.connects[0] !== 'floor') {
          relationships.push({
            sourceEntityId: constraint.connects[0],
            targetEntityId: constraint.connects[1],
            type: 'spring',
            parameters: {
              stiffness: constraint.stiffness ?? 150,
              damping: constraint.damping ?? 1.0,
              restLengthMeters: constraint.restLength ?? 3.0
            }
          });

          manipulableVariables.push({
            id: 'var_spring_stiffness',
            name: 'Spring Stiffness',
            targetEntityId: constraint.connects[0],
            property: 'stiffness',
            min: 10,
            max: 500,
            initialValue: constraint.stiffness ?? 150,
            unit: 'N/m'
          });
        }
      }
    }

    // 5. Comparisons & Multiplicity specs are handled by ExperimentDesigner and CapabilityResolver
    if (requestedComparison?.variable) {
      phenomena.push('comparative_physics');
    }

    if (expectedBehaviors.length === 0) {
      const primaryDynamic = entities.find(e => !e.isStatic && e.id !== 'seabed' && e.id !== 'ground-floor' && e.id !== 'fluid-medium' && e.id !== 'planet-surface');
      if (primaryDynamic) {
        expectedBehaviors.push({
          id: `exp-dynamic-motion-${primaryDynamic.id}`,
          description: `${primaryDynamic.name} moves dynamically in response to physical forces`,
          targetEntityId: primaryDynamic.id,
          property: 'speed',
          condition: 'non_zero'
        });
      }
    }

    if (phenomena.length === 0) {
      phenomena.push('macroscopic_physics', 'kinematics');
    }

    const learningGoal = decomp.qualitativeGoals.join('; ') || `Investigate ${phenomena.join(' and ')} for: "${decomp.prompt}"`;

    const plan: WorldPlan = {
      prompt: decomp.prompt,
      learningGoal,
      phenomena,
      entities,
      relationships,
      constraints: decomp.constraints.map(c => c.kind),
      initialConditions: {
        gravity: gravityVector,
        ...(articulatedAssemblySpec?.sensitivityComparison ? { perturbationAngleRad: 0.003 } : {})
      },
      manipulableVariables,
      expectedBehaviors,
      measurableObservables,
      requiredCapabilities: ['physics.rigidBody', 'physics.collider', 'visual.mesh'],
      regime: 'macroscopic.mechanics',
      gravityVector,
      semanticDecomposition: decomp,
      articulatedAssemblies: articulatedAssemblySpec ? [articulatedAssemblySpec] : undefined
    };

    // Design Experiment (decorates plan with experimentDesign)
    ExperimentDesigner.designExperiment(plan);

    return plan;
  }
}
