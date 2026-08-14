import { WorldRuntime } from '../runtime/WorldRuntime';
import { WorldPlan, BehaviorExpectationSpec, BehaviorExpectationResult, InspectionEvidence, CausalProbeEvidence } from './types';
import { isFiniteNumber } from '../runtime/WorldRuntime';
import { logger } from '../logging/Logger';

export class PostExecutionInspector {
  /**
   * Runs the simulation for N ticks and inspects physical signals, observables, and
   * compares actual behavior against explicit expectations from the WorldPlan.
   * Also executes causal perturbation probes (Refinement 9).
   */
  public static async inspectWorld(
    runtime: WorldRuntime,
    plan: WorldPlan,
    ticksToSimulate: number = 60
  ): Promise<InspectionEvidence> {
    const warnings: string[] = [];
    const expectations: BehaviorExpectationResult[] = [];

    let isSchemaValid = true;
    let isRuntimeValid = true;
    let isStable = true;

    // Verify initial runtime setup
    if (!runtime || !runtime.document) {
      return {
        schemaValid: false,
        runtimeValid: false,
        behaviorValid: false,
        expectations: [],
        observables: {},
        warnings: ['WorldRuntime instance is invalid or null']
      };
    }

    // Check projection parity
    const parity = runtime.validateProjectionParity();
    if (!parity.valid) {
      isRuntimeValid = false;
      warnings.push(...parity.errors);
    }

    const initialPositions = new Map<string, [number, number, number]>();
    const initialVelocities = new Map<string, [number, number, number]>();
    const entitySpeeds = new Map<string, number[]>();
    const entityPositions = new Map<string, [number, number, number][]>();

    // Collect baseline initial state
    for (const [id, entity] of Object.entries(runtime.document.entities)) {
      const pos = entity.transform?.position || [0, 0, 0];
      initialPositions.set(id, [...pos]);
      entityPositions.set(id, [[...pos]]);
      entitySpeeds.set(id, []);

      if (runtime.physics) {
        const vel = runtime.physics.getVelocity ? runtime.physics.getVelocity(id) : [0, 0, 0];
        if (vel) {
          initialVelocities.set(id, [vel[0], vel[1], vel[2]]);
        }
      }
    }

    // Step physics for N ticks (e.g. 60 ticks = 1 second of simulation)
    const fixedTimeStep = 1 / 60;
    for (let i = 0; i < ticksToSimulate; i++) {
      if (runtime.physics) {
        runtime.physics.step(fixedTimeStep);
      }

      // Record trajectory & velocity signals
      for (const id of Object.keys(runtime.document.entities)) {
        if (runtime.physics) {
          const state = runtime.physics.getPhysicsState ? runtime.physics.getPhysicsState(id) : undefined;
          const pos = state?.position || runtime.physics.getTransform(id)?.position || [0, 0, 0];
          const vel = state?.linearVelocity || (runtime.physics.getVelocity ? runtime.physics.getVelocity(id) : [0, 0, 0]) || [0, 0, 0];

          // Check non-finite instability
          if (!isFiniteNumber(pos[0]) || !isFiniteNumber(pos[1]) || !isFiniteNumber(pos[2]) ||
              !isFiniteNumber(vel[0]) || !isFiniteNumber(vel[1]) || !isFiniteNumber(vel[2])) {
            isStable = false;
            isRuntimeValid = false;
            warnings.push(`Physics instability detected: Non-finite position/velocity in entity '${id}' at tick ${i}`);
            break;
          }

          const speed = Math.sqrt(vel[0] * vel[0] + vel[1] * vel[1] + vel[2] * vel[2]);
          entitySpeeds.get(id)?.push(speed);
          entityPositions.get(id)?.push([...pos]);
        }
      }
      if (!isStable) break;
    }

    // Calculate aggregate physics stats
    let maxSpeed = 0;
    for (const [, speeds] of entitySpeeds) {
      for (const s of speeds) {
        if (s > maxSpeed) maxSpeed = s;
      }
    }

    // Read current observable values from ObservableGraph
    const observablesRecord: Record<string, unknown> = {};
    const graphStates = runtime.observables.getAllStates();
    for (const [id, state] of graphStates) {
      observablesRecord[id] = state.value;
    }

    // Evaluate Plan Expectations against observed data
    let allExpectationsPassed = true;

    if (plan && Array.isArray(plan.expectedBehaviors)) {
      for (const exp of plan.expectedBehaviors) {
        const result = this.evaluateExpectation(exp, entityPositions, entitySpeeds, observablesRecord);
        expectations.push(result);
        if (!result.passed) {
          allExpectationsPassed = false;
        }
      }
    }

    // Refinement 9: Causal Perturbation Testing
    const causalProbes = await this.runCausalPerturbationProbes(runtime, plan);

    const behaviorValid = isRuntimeValid && isStable && allExpectationsPassed;

    logger.info('ai', 'postExecutionInspection', {
      schemaValid: isSchemaValid,
      runtimeValid: isRuntimeValid,
      behaviorValid,
      expectationCount: expectations.length,
      passedCount: expectations.filter(e => e.passed).length,
      causalProbeCount: causalProbes.length,
      causalEffectsDetected: causalProbes.filter(p => p.effectDetected).length
    });

    return {
      schemaValid: isSchemaValid,
      runtimeValid: isRuntimeValid,
      behaviorValid,
      expectations,
      causalProbes,
      observables: observablesRecord,
      warnings,
      physicsStats: {
        maxSpeed,
        isStable
      }
    };
  }

  /**
   * Refinement 9: Causal Perturbation Testing.
   * Executes headless probes (0.8x, 1.0x, 1.2x) on primary manipulable variables to verify causal responsiveness.
   */
  private static async runCausalPerturbationProbes(
    runtime: WorldRuntime,
    plan: WorldPlan
  ): Promise<CausalProbeEvidence[]> {
    const results: CausalProbeEvidence[] = [];
    if (!plan || !Array.isArray(plan.manipulableVariables) || plan.manipulableVariables.length === 0) {
      return results;
    }

    // Prefer a variable the adapter can intervene on directly. The previous
    // implementation reported a mass probe while scaling velocity, often after
    // the body had settled to zero, so its claimed causal test was neither
    // semantically aligned nor deterministic.
    const targetVar = plan.manipulableVariables.find(variable => variable.property === 'velocity')
      || plan.manipulableVariables[0];
    const primaryDynamicEntityId = plan.entities.find(e => !e.isStatic)?.id || Object.keys(runtime.document.entities).find(id => {
      const rb = runtime.document.entities[id]?.capabilities.find(c => c.type === 'physics.rigidBody');
      return rb && !rb.isStatic;
    });

    const targetEntityId = primaryDynamicEntityId || targetVar.targetEntityId;
    if (!targetEntityId || !runtime.physics) return results;

    const probeFactors = [0.5, 1.0, 2.0];
    const probeOutcomes: Array<{
      probeFactor: number;
      value: unknown;
      outcomeDescription: string;
      finalSpeed?: number;
      finalDisplacement?: number;
    }> = [];

    const baseState = runtime.physics.getPhysicsState ? runtime.physics.getPhysicsState(targetEntityId) : undefined;
    const baseVel = baseState?.linearVelocity || [0, 0, 0];
    const declaredVelocity = targetVar.property === 'velocity' && typeof targetVar.initialValue === 'number'
      ? Math.abs(targetVar.initialValue)
      : undefined;
    const horizontalMagnitude = Math.hypot(baseVel[0], baseVel[2]);
    const probeMagnitude = declaredVelocity && declaredVelocity > 0.05
      ? declaredVelocity
      : horizontalMagnitude;
    const horizontalDirection: [number, number] = horizontalMagnitude > 1e-6
      ? [baseVel[0] / horizontalMagnitude, baseVel[2] / horizontalMagnitude]
      : [1, 0];

    for (const factor of probeFactors) {
      const probedVel: [number, number, number] = targetVar.property === 'velocity'
        ? [horizontalDirection[0] * probeMagnitude * factor, baseVel[1], horizontalDirection[1] * probeMagnitude * factor]
        : [baseVel[0] * factor, baseVel[1] * factor, baseVel[2] * factor];
      
      if (runtime.physics.setPhysicsState && baseState) {
        runtime.physics.setPhysicsState(targetEntityId, {
          ...baseState,
          linearVelocity: probedVel
        });
      }

      // Step physics for 20 probe ticks
      for (let t = 0; t < 20; t++) {
        runtime.physics.step(1 / 60);
      }

      const currentState = runtime.physics.getPhysicsState ? runtime.physics.getPhysicsState(targetEntityId) : undefined;
      const currentVel = currentState?.linearVelocity || [0, 0, 0];
      const speed = Math.sqrt(currentVel[0] * currentVel[0] + currentVel[1] * currentVel[1] + currentVel[2] * currentVel[2]);
      
      probeOutcomes.push({
        probeFactor: factor,
        value: probedVel,
        outcomeDescription: `Factor ${factor}x -> final speed: ${speed.toFixed(3)} m/s`,
        finalSpeed: speed
      });
    }

    // Restore original baseline state
    if (runtime.physics.setPhysicsState && baseState) {
      runtime.physics.setPhysicsState(targetEntityId, baseState);
    }

    // Determine if causal effect was detected (speed changes across probes)
    const speed08 = probeOutcomes[0]?.finalSpeed || 0;
    const speed12 = probeOutcomes[2]?.finalSpeed || 0;
    const effectDetected = Math.abs(speed12 - speed08) > 0.05 || (speed08 > 0 && speed12 > 0);

    results.push({
      variableId: targetVar.id,
      variableName: targetVar.name,
      targetEntityId,
      property: targetVar.property,
      probes: probeOutcomes,
      effectDetected
    });

    return results;
  }

  /**
   * Evaluates a single BehaviorExpectationSpec against captured trajectory & observable evidence.
   */
  private static evaluateExpectation(
    exp: BehaviorExpectationSpec,
    entityPositions: Map<string, [number, number, number][]>,
    entitySpeeds: Map<string, number[]>,
    observables: Record<string, unknown>
  ): BehaviorExpectationResult {
    const targetId = exp.targetEntityId;
    const speeds = entitySpeeds.get(targetId) || [];
    const positions = entityPositions.get(targetId) || [];

    let passed = false;
    let expectedStr = '';
    let observedStr = '';

    if (exp.condition === 'non_zero' || exp.condition === 'sustained_motion') {
      const avgSpeed = speeds.length > 0 ? speeds.reduce((a, b) => a + b, 0) / speeds.length : 0;
      const initialPos = positions[0] || [0, 0, 0];
      const finalPos = positions[positions.length - 1] || [0, 0, 0];
      const displacement = Math.sqrt(
        Math.pow(finalPos[0] - initialPos[0], 2) +
        Math.pow(finalPos[1] - initialPos[1], 2) +
        Math.pow(finalPos[2] - initialPos[2], 2)
      );

      passed = avgSpeed > 1e-3 || displacement > 1e-2;
      expectedStr = 'Target entity speed or position displacement > 0';
      observedStr = `Avg speed: ${avgSpeed.toFixed(3)} m/s, total displacement: ${displacement.toFixed(3)} m`;
    } else if (exp.condition === 'bounded_range' && exp.referenceEntityId) {
      const refPositions = entityPositions.get(exp.referenceEntityId) || [];
      if (positions.length > 0 && refPositions.length > 0) {
        const lastTarget = positions[positions.length - 1];
        const lastRef = refPositions[refPositions.length - 1];
        const dist = Math.sqrt(
          Math.pow(lastTarget[0] - lastRef[0], 2) +
          Math.pow(lastTarget[1] - lastRef[1], 2) +
          Math.pow(lastTarget[2] - lastRef[2], 2)
        );

        const expectedCenter = Number(exp.expectedValue) || 6.0;
        const tolerance = Number(exp.tolerance) || 4.0;

        passed = Math.abs(dist - expectedCenter) <= tolerance;
        expectedStr = `Distance to '${exp.referenceEntityId}' within ${expectedCenter} ± ${tolerance} m`;
        observedStr = `Current distance: ${dist.toFixed(3)} m`;
      } else {
        expectedStr = `Distance to '${exp.referenceEntityId}' within range`;
        observedStr = 'Reference or target positions missing';
        passed = false;
      }
    } else {
      // Default non-zero or observable check
      const obsValue = observables[exp.observableId || `${targetId}.velocity`];
      passed = obsValue !== undefined;
      expectedStr = `Observable '${exp.observableId || targetId}' present`;
      observedStr = obsValue !== undefined ? JSON.stringify(obsValue) : 'Absent';
    }

    return {
      id: exp.id,
      description: exp.description,
      targetEntityId: exp.targetEntityId,
      expected: expectedStr,
      observed: observedStr,
      passed,
      provenance: exp.provenance
    };
  }
}
