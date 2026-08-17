import { z } from 'zod';
import {
  CanonicalWorldDocument,
  CausalModelParameter,
  CausalRelationship,
  SimulationCausalModelCapability
} from '../core/document/schema';
import {
  ExperimentClosure,
  ExperimentClosureSchema,
  LearningWorldIntent,
  LearningWorldIntentSchema
} from '../core/ai/intelligenceSchemas';

const LearningWorldMetadataSchema = z.object({
  intent: LearningWorldIntentSchema,
  experimentClosure: ExperimentClosureSchema
});

export type SemanticParameter = Readonly<{
  entityId: string;
  modelId: string;
  parameter: CausalModelParameter;
  concept: string;
  action: string;
  priority: number;
}>;

export type SemanticObservable = Readonly<{
  id: string;
  concept: string;
  encoding: string;
  importance: 'primary' | 'secondary';
  unit?: string;
  stateId?: string;
  entityId?: string;
  modelId?: string;
}>;

export type SemanticPath = Readonly<{
  cause: string;
  effect: string;
  target: string;
  relationship: string;
}>;

export type SemanticComposition = Readonly<{
  intent?: LearningWorldIntent;
  closure: ExperimentClosure;
  learningGoal: string;
  thesis: string;
  representationLabel: string;
  parameters: readonly SemanticParameter[];
  observables: readonly SemanticObservable[];
  primaryPath: SemanticPath;
  directManipulationInstruction?: string;
  hasCausalGraph: boolean;
}>;

type CausalProjection = Readonly<{
  entityId: string;
  model: SimulationCausalModelCapability;
}>;

const textMetadata = (document: CanonicalWorldDocument, key: string): string | undefined => {
  const value = document.metadata?.[key];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
};

const normalize = (value: string): string[] => value
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ')
  .trim()
  .split(/\s+/)
  .filter(token => token.length > 2);

const semanticSimilarity = (left: string, right: string): number => {
  const leftTokens = new Set(normalize(left));
  const rightTokens = new Set(normalize(right));
  let score = 0;
  for (const token of leftTokens) {
    if (rightTokens.has(token)) score++;
  }
  return score;
};

const relationshipInputs = (relationship: CausalRelationship): readonly string[] => {
  switch (relationship.type) {
    case 'linear':
    case 'inverse-square':
    case 'first-order-response':
      return [relationship.inputId];
    case 'logistic-growth':
      return relationship.environmentInputId ? [relationship.environmentInputId] : [];
    case 'selection':
      return [relationship.environmentInputId];
    case 'harmonic-sum':
      return [relationship.frequencyInputId];
    default:
      return assertNever(relationship);
  }
};

const relationshipLabel = (relationship: CausalRelationship): string => {
  switch (relationship.type) {
    case 'linear': return 'changes proportionally with';
    case 'inverse-square': return 'falls with the square of';
    case 'first-order-response': return 'responds over time to';
    case 'logistic-growth': return 'approaches a limit as';
    case 'selection': return 'is selected by';
    case 'harmonic-sum': return 'is composed from harmonics of';
    default: return assertNever(relationship);
  }
};

const assertNever = (value: never): never => {
  throw new Error(`Unhandled causal relationship: ${JSON.stringify(value)}`);
};

const firstDirectManipulation = (document: CanonicalWorldDocument): Readonly<{
  entityName: string;
  instruction: string;
}> | undefined => {
  for (const entity of Object.values(document.entities)) {
    for (const affordance of entity.affordances ?? []) {
      if ('feedback' in affordance && affordance.feedback?.instruction) {
        return { entityName: entity.name, instruction: affordance.feedback.instruction };
      }
      if (affordance.type === 'paint-property') {
        return { entityName: entity.name, instruction: `Paint directly on ${entity.name} to change its surface.` };
      }
    }
  }
  return undefined;
};

const findTargetName = (document: CanonicalWorldDocument): string => {
  const explicitTarget = Object.values(document.entities).find(entity =>
    /(^|[\s_-])(target|goal|output|result)([\s_-]|$)/i.test(`${entity.id} ${entity.name}`)
  );
  return explicitTarget?.name ?? textMetadata(document, 'learningObjective') ?? 'the outcome';
};

export function composeSemanticExperience(document: CanonicalWorldDocument): SemanticComposition {
  const learningMetadata = LearningWorldMetadataSchema.safeParse(document.metadata?.learningWorld);
  const intent = learningMetadata.success ? learningMetadata.data.intent : undefined;
  const directManipulation = firstDirectManipulation(document);
  const projections: CausalProjection[] = Object.values(document.entities).flatMap(entity =>
    entity.capabilities.flatMap(capability => capability.type === 'simulation.causalModel'
      ? [{ entityId: entity.id, model: capability }]
      : [])
  );

  const firstProjection = projections[0];
  const firstRelationship = firstProjection?.model.relationships[0];
  const firstRelationshipInput = firstRelationship ? relationshipInputs(firstRelationship)[0] : undefined;
  const firstRelationshipState = firstRelationship
    ? firstProjection.model.states.find(state => state.id === firstRelationship.outputStateId)
    : undefined;

  const parameters = projections.flatMap(({ entityId, model }) => model.parameters.map(parameter => {
    const matchedManipulable = intent?.manipulables
      .map(manipulable => ({
        manipulable,
        score: semanticSimilarity(`${parameter.id} ${parameter.label}`, `${manipulable.concept} ${manipulable.action}`)
      }))
      .sort((left, right) => right.score - left.score)[0];
    const participatesInPrimaryRelationship = firstRelationshipInput === parameter.id;
    return {
      entityId,
      modelId: model.id,
      parameter,
      concept: matchedManipulable?.score ? matchedManipulable.manipulable.concept : parameter.label,
      action: matchedManipulable?.score ? matchedManipulable.manipulable.action : `Change ${parameter.label}`,
      priority: participatesInPrimaryRelationship ? 0 : matchedManipulable?.score ? 1 : 2
    } satisfies SemanticParameter;
  })).sort((left, right) => left.priority - right.priority || left.parameter.label.localeCompare(right.parameter.label));

  const stateCandidates = projections.flatMap(({ entityId, model }) => model.states.map(state => ({ entityId, model, state })));
  const intentObservables: SemanticObservable[] = (intent?.observables ?? []).map((observable, index) => {
    const matchingState = stateCandidates
      .map(candidate => ({
        candidate,
        score: semanticSimilarity(`${candidate.state.id} ${candidate.state.label}`, `${observable.concept} ${observable.visualEncoding}`)
      }))
      .sort((left, right) => right.score - left.score)[0];
    const state = matchingState?.score ? matchingState.candidate : undefined;
    return {
      id: state ? `${state.entityId}:${state.model.id}:${state.state.id}` : `semantic-observable-${index}`,
      concept: observable.concept,
      encoding: observable.visualEncoding,
      importance: observable.importance,
      unit: state?.state.unit,
      stateId: state?.state.id,
      entityId: state?.entityId,
      modelId: state?.model.id
    };
  });
  const fallbackObservables: SemanticObservable[] = stateCandidates.length > 0
    ? stateCandidates.map(({ entityId, model, state }, index) => ({
        id: `${entityId}:${model.id}:${state.id}`,
        concept: state.label,
        encoding: `Live ${state.label.toLowerCase()} reading`,
        importance: index === 0 ? 'primary' : 'secondary',
        unit: state.unit,
        stateId: state.id,
        entityId,
        modelId: model.id
      }))
    : (document.observables ?? []).map((observable, index) => ({
        id: observable.id,
        concept: observable.id.split('.').at(-1)?.replaceAll('-', ' ') ?? observable.id,
        encoding: `Live ${observable.id.replaceAll('.', ' · ')} reading`,
        importance: index === 0 ? 'primary' : 'secondary',
        unit: observable.unit
      }));
  const observables = (intentObservables.length > 0 ? intentObservables : fallbackObservables)
    .sort((left, right) => Number(left.importance === 'secondary') - Number(right.importance === 'secondary'));

  const primaryCausalIntent = intent?.causalStructure[0];
  const cause = primaryCausalIntent?.variable
    ?? parameters[0]?.concept
    ?? directManipulation?.entityName
    ?? 'your action';
  const effect = observables.find(observable => observable.importance === 'primary')?.concept
    ?? firstRelationshipState?.label
    ?? 'what changes';
  const target = intent?.learningGoal
    ?? primaryCausalIntent?.affects[0]
    ?? findTargetName(document);
  const relationship = primaryCausalIntent?.relationship
    ?? (firstRelationship ? relationshipLabel(firstRelationship) : 'causes a visible change in');

  const closure: ExperimentClosure = learningMetadata.success
    ? learningMetadata.data.experimentClosure
    : {
        predictionPrompt: `Before you ${directManipulation?.instruction.toLowerCase() ?? 'run the experiment'}, what do you expect to happen—and why?`,
        learnerManipulation: directManipulation?.instruction ?? 'Run the experiment and change one available variable.',
        observableEvidence: observables[0]?.encoding ?? 'Watch the world for a change you can describe.',
        masteryEvidence: `Explain how ${cause} changed ${effect}, then apply the idea to a new case.`
      };

  const primaryMode = intent?.representation.primaryMode;
  const representationLabel = primaryMode
    ? `${primaryMode.replace('-', ' ')} experiment`
    : projections.length > 0 ? 'causal experiment' : 'interactive experiment';

  return {
    intent,
    closure,
    learningGoal: intent?.learningGoal
      ?? textMetadata(document, 'learningObjective')
      ?? textMetadata(document, 'description')
      ?? document.name,
    thesis: intent?.experientialThesis
      ?? textMetadata(document, 'description')
      ?? 'Change one thing, watch what follows, and explain the relationship.',
    representationLabel,
    parameters,
    observables,
    primaryPath: { cause, effect, target, relationship },
    directManipulationInstruction: directManipulation?.instruction,
    hasCausalGraph: projections.some(({ model, entityId }) => {
      const entity = document.entities[entityId];
      return entity?.capabilities.some(capability => capability.type === 'visual.graph'
        && capability.series.some(series => model.states.some(state => state.id === series.stateId)));
    })
  };
}
