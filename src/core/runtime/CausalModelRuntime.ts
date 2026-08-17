import {
  CanonicalWorldDocument,
  CausalRelationship,
  SimulationCausalModelCapability
} from '../document/schema';

export type CausalModelSample = Readonly<{
  timeSeconds: number;
  values: Readonly<Record<string, number>>;
}>;

type ModelInstance = {
  entityId: string;
  capability: SimulationCausalModelCapability;
  parameterValues: Map<string, number>;
  stateValues: Map<string, number>;
  accumulatorSeconds: number;
  elapsedSeconds: number;
  history: CausalModelSample[];
};

function assertNever(value: never): never {
  throw new Error(`Unhandled causal relationship: ${JSON.stringify(value)}`);
}

function clamp(value: number, minimum?: number, maximum?: number): number {
  return Math.min(maximum ?? Infinity, Math.max(minimum ?? -Infinity, value));
}

/**
 * Non-authoritative numerical projection of simulation.causalModel documents.
 * The document owns parameters, initial values, and relationship semantics;
 * this adapter owns only ephemeral integration state and history.
 */
export class CausalModelRuntime {
  private instances = new Map<string, ModelInstance>();

  public reconcile(document: CanonicalWorldDocument): void {
    const nextKeys = new Set<string>();
    for (const entity of Object.values(document.entities)) {
      for (const capability of entity.capabilities) {
        if (capability.type !== 'simulation.causalModel') continue;
        const key = this.key(entity.id, capability.id);
        nextKeys.add(key);
        const existing = this.instances.get(key);
        if (existing) {
          existing.capability = capability;
          for (const parameter of capability.parameters) {
            existing.parameterValues.set(parameter.id, parameter.value);
          }
          continue;
        }
        this.instances.set(key, this.createInstance(entity.id, capability));
      }
    }

    for (const key of this.instances.keys()) {
      if (!nextKeys.has(key)) this.instances.delete(key);
    }
  }

  public reset(): void {
    for (const [key, instance] of this.instances) {
      this.instances.set(key, this.createInstance(instance.entityId, instance.capability));
    }
  }

  public step(deltaSeconds: number): void {
    if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return;
    for (const instance of this.instances.values()) {
      instance.accumulatorSeconds += Math.min(deltaSeconds, 0.25);
      while (instance.accumulatorSeconds >= instance.capability.integrationStepSeconds) {
        this.integrate(instance, instance.capability.integrationStepSeconds);
        instance.accumulatorSeconds -= instance.capability.integrationStepSeconds;
      }
    }
  }

  public hasProjection(entityId: string, capabilityId: string): boolean {
    return this.instances.has(this.key(entityId, capabilityId));
  }

  public getValues(entityId: string, capabilityId: string): Readonly<Record<string, number>> {
    const instance = this.instances.get(this.key(entityId, capabilityId));
    if (!instance) return {};
    return Object.freeze(Object.fromEntries([
      ...instance.parameterValues.entries(),
      ...instance.stateValues.entries()
    ]));
  }

  public getHistory(entityId: string, capabilityId: string): readonly CausalModelSample[] {
    return this.instances.get(this.key(entityId, capabilityId))?.history ?? [];
  }

  private createInstance(entityId: string, capability: SimulationCausalModelCapability): ModelInstance {
    return {
      entityId,
      capability,
      parameterValues: new Map(capability.parameters.map(parameter => [parameter.id, parameter.value])),
      stateValues: new Map(capability.states.map(state => [state.id, state.initialValue])),
      accumulatorSeconds: 0,
      elapsedSeconds: 0,
      history: [{
        timeSeconds: 0,
        values: Object.freeze(Object.fromEntries(capability.states.map(state => [state.id, state.initialValue])))
      }]
    };
  }

  private integrate(instance: ModelInstance, dt: number): void {
    instance.elapsedSeconds += dt;
    const inputs = new Map<string, number>([
      ...instance.parameterValues.entries(),
      ...instance.stateValues.entries()
    ]);
    const next = new Map(instance.stateValues);

    for (const relationship of instance.capability.relationships) {
      const output = this.evaluateRelationship(relationship, inputs, instance.elapsedSeconds, dt);
      if (Number.isFinite(output)) next.set(relationship.outputStateId, output);
    }

    for (const state of instance.capability.states) {
      next.set(state.id, clamp(next.get(state.id) ?? state.initialValue, state.minimum, state.maximum));
    }
    instance.stateValues = next;

    const newest = instance.history.at(-1);
    if (!newest || instance.elapsedSeconds - newest.timeSeconds >= 1 / 30) {
      instance.history.push({
        timeSeconds: instance.elapsedSeconds,
        values: Object.freeze(Object.fromEntries(instance.stateValues))
      });
      const historyWindowSeconds = 120;
      while (instance.history[0] && instance.elapsedSeconds - instance.history[0].timeSeconds > historyWindowSeconds) {
        instance.history.shift();
      }
    }
  }

  private evaluateRelationship(
    relationship: CausalRelationship,
    values: ReadonlyMap<string, number>,
    timeSeconds: number,
    dt: number
  ): number {
    const read = (id: string) => values.get(id) ?? 0;
    switch (relationship.type) {
      case 'linear':
        return relationship.offset + relationship.gain * read(relationship.inputId);
      case 'inverse-square': {
        const input = Math.max(Math.abs(read(relationship.inputId)), relationship.epsilon);
        return relationship.offset + relationship.coefficient / (input * input);
      }
      case 'first-order-response': {
        const current = read(relationship.outputStateId);
        const target = relationship.baseline + relationship.gain * read(relationship.inputId);
        return current + ((target - current) / relationship.timeConstantSeconds) * dt;
      }
      case 'logistic-growth': {
        const current = read(relationship.outputStateId);
        const environmentMultiplier = relationship.environmentInputId
          ? 1 + read(relationship.environmentInputId) * (relationship.environmentGain ?? 0)
          : 1;
        return current + relationship.growthRatePerSecond * environmentMultiplier
          * current * (1 - current / relationship.carryingCapacity) * dt;
      }
      case 'selection': {
        const frequency = clamp(read(relationship.outputStateId), 0, 1);
        const environment = clamp(read(relationship.environmentInputId), 0, 1);
        const selectedFitness = relationship.mismatchedFitness
          + (relationship.matchedFitness - relationship.mismatchedFitness) * environment;
        const otherFitness = relationship.matchedFitness
          - (relationship.matchedFitness - relationship.mismatchedFitness) * environment;
        const denominator = frequency * selectedFitness + (1 - frequency) * otherFitness;
        const nextGeneration = denominator > 0 ? (frequency * selectedFitness) / denominator : frequency;
        return frequency + (nextGeneration - frequency) * Math.min(1, relationship.generationsPerSecond * dt);
      }
      case 'harmonic-sum': {
        const frequency = Math.max(0, read(relationship.frequencyInputId));
        return relationship.harmonics.reduce(
          (sum, harmonic) => sum + harmonic.amplitude * Math.sin(
            2 * Math.PI * harmonic.multiple * frequency * timeSeconds + harmonic.phaseRadians
          ),
          0
        );
      }
      default:
        return assertNever(relationship);
    }
  }

  private key(entityId: string, capabilityId: string): string {
    return `${entityId}:${capabilityId}`;
  }
}
