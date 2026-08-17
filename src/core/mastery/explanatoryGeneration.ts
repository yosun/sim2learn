import { CanonicalWorldDocument } from '../document/schema';
import { GeminiResponse, GeminiService } from '../ai/GeminiService';
import { GenerativePipeline } from '../ai/GenerativePipeline';
import { WorldPlan } from '../ai/types';
import {
  ExplanatoryExperiment,
  ExplanatoryExperimentSchema,
  ExplanatoryGenerationContext
} from './schema';

type PromptProcessor = (
  history: Array<{ role: 'user' | 'model'; content: string }>,
  document: CanonicalWorldDocument
) => Promise<GeminiResponse>;

type WorldGenerator = (prompt: string) => Promise<{
  success: boolean;
  document?: CanonicalWorldDocument;
  plan?: WorldPlan;
  errors?: string[];
  userFacingSummary?: string;
}>;

export type GeneratedExplanation = {
  document: CanonicalWorldDocument;
  experiment: ExplanatoryExperiment;
  responseText: string;
};

function learnerFocus(context: ExplanatoryGenerationContext): string {
  const selected = context.misconceptionHypotheses.find(
    hypothesis => hypothesis.id === context.learnerRequest.selectedHypothesisId
  );
  const focus = [
    selected ? `Selected possible confusion: ${selected.title} — ${selected.explanation}` : undefined,
    context.learnerRequest.confusionText
      ? `Learner's own words: ${context.learnerRequest.confusionText}`
      : undefined
  ].filter(Boolean);
  return focus.length > 0 ? focus.join('\n') : 'Learner request: Show me with an interactive experiment.';
}

function learnerFacingFocus(context: ExplanatoryGenerationContext): string {
  return context.misconceptionHypotheses.find(
    hypothesis => hypothesis.id === context.learnerRequest.selectedHypothesisId
  )?.title ?? context.diagnosis.title;
}

function learnerFacingTitle(context: ExplanatoryGenerationContext): string {
  return `Explore: ${learnerFacingFocus(context)}`;
}

export function buildExplanatoryWorldPrompt(context: ExplanatoryGenerationContext): string {
  const hypotheses = context.misconceptionHypotheses
    .map(hypothesis => `- ${hypothesis.id}: ${hypothesis.title} — ${hypothesis.explanation}`)
    .join('\n');

  return `Create an interactive explanatory experiment world for this learner. Choose the experiment design dynamically from the full context; do not select a pre-authored world by diagnosis ID.

CURRICULUM CONSTRAINTS
Learning objective: ${context.learningObjective}
Original question: ${context.originalQuestion.stem} ${context.originalQuestion.prompt}
Learner answer: ${context.learnerAnswer.label}
Answer state: ${context.learnerAnswer.uncertain ? 'uncertain' : context.learnerAnswer.correct ? 'correct' : 'incorrect'}
Current diagnostic hypothesis: ${context.diagnosis.title} — ${context.diagnosis.explanation}
All misconception hypotheses:
${hypotheses}

LEARNER DIRECTION
${learnerFocus(context)}

DESIGN GOAL
Generate a manipulable physics experiment that makes evidence relevant to the learning objective visible. Treat the curriculum as constraints and a goal, not as a fixed scene prescription. Select an explanatory strategy, comparison, variables, measurements, and visual emphasis that respond to the learner's concern. Preserve physically meaningful units and controlled variables. Keep the sandbox open for further learner-driven changes. Do not include or reveal the transfer assessment question.`;
}

function joinedOrFallback(values: string[] | undefined, fallback: string): string {
  return values && values.length > 0 ? values.join(', ') : fallback;
}

function experimentFromResponse(
  context: ExplanatoryGenerationContext,
  document: CanonicalWorldDocument,
  plan: WorldPlan | undefined,
  generationPrompt: string
): ExplanatoryExperiment {
  const design = plan?.experimentDesign;
  const variants = design?.variants?.map(variant => ({
    id: variant.id,
    name: variant.name,
    ...(variant.color ? { color: variant.color } : {})
  }));
  const expectedEvidence = design?.successCriteria?.map(criterion => criterion.description)
    .filter(Boolean)
    .join(' ') || plan?.expectedBehaviors?.map(behavior => behavior.description).join(' ')
    || `Observable evidence that addresses: ${context.learningObjective}`;
  const rawControlled = design?.controlledVariables ?? plan?.constraints ?? [];
  const controlledVariables = Array.isArray(rawControlled) && rawControlled.length > 0
    ? rawControlled.map((v: any) => typeof v === 'string' ? v : (v?.name || v?.id || v?.description || JSON.stringify(v)))
    : ['conditions not selected as the independent variable'];
  const plannedGoal = design?.explanatoryGoal ?? plan?.learningGoal;
  const explanatoryGoal = plannedGoal && plannedGoal.length <= 240 && !plannedGoal.includes('CURRICULUM CONSTRAINTS')
    ? plannedGoal
    : `Test “${learnerFacingFocus(context)}” with evidence while working toward: ${context.learningObjective}`;

  return ExplanatoryExperimentSchema.parse({
    id: `experiment.${document.id}.${context.attemptId}`,
    worldDocumentId: document.id,
    title: learnerFacingTitle(context),
    strategy: design?.strategy ?? 'direct_observation',
    explanatoryGoal,
    controlledVariables,
    independentVariable: joinedOrFallback(
      design?.independentVariables,
      joinedOrFallback(plan?.manipulableVariables?.map(variable => variable.name), 'learner-selected intervention')
    ),
    dependentVariable: joinedOrFallback(
      design?.dependentVariables,
      joinedOrFallback(plan?.measurableObservables?.map(observable => observable.name ?? observable.id), 'observable motion')
    ),
    interactionPrompt: 'Run the world, manipulate its controls, or ask for a change. Use the resulting motion and measurements as evidence.',
    expectedEvidence,
    ...(variants && variants.length > 0 ? { variants } : {}),
    generationPrompt
  });
}

function attachMasteryProvenance(
  document: CanonicalWorldDocument,
  context: ExplanatoryGenerationContext,
  experimentId: string
): CanonicalWorldDocument {
  return {
    ...structuredClone(document),
    name: learnerFacingTitle(context),
    metadata: {
      ...document.metadata,
      masteryProvenance: {
        attemptId: context.attemptId,
        conceptId: context.diagnosis.conceptId,
        generationContext: context,
        generatedExperimentId: experimentId
      }
    }
  };
}

export async function generateExplanatoryWorld(
  context: ExplanatoryGenerationContext,
  generateWorld: WorldGenerator = prompt => GenerativePipeline.generateWorld(prompt)
): Promise<GeneratedExplanation> {
  const prompt = buildExplanatoryWorldPrompt(context);
  const response = await generateWorld(prompt);
  if (!response.success || !response.document) {
    throw new Error(response.errors?.join(' · ')
      || 'Worldmatica did not return an executable experiment world. The current world was left unchanged.');
  }

  const draftExperiment = experimentFromResponse(context, response.document, response.plan, prompt);
  const document = attachMasteryProvenance(response.document, context, draftExperiment.id);
  const experiment = { ...draftExperiment, worldDocumentId: document.id };
  return { document, experiment, responseText: response.userFacingSummary ?? '' };
}

export function buildExplorationFollowUpPrompt(
  context: ExplanatoryGenerationContext,
  experiment: ExplanatoryExperiment,
  currentDocument: CanonicalWorldDocument,
  learnerPrompt: string
): string {
  const entities = Object.values(currentDocument.entities).map(entity => `${entity.id} (${entity.name})`).join(', ');
  return `Apply this learner-directed change to the current explanatory experiment through the normal Worldmatica command or world-generation system.

Learner follow-up: ${learnerPrompt.trim()}
Learning objective constraint: ${context.learningObjective}
Current explanatory goal: ${experiment.explanatoryGoal}
Original learner concern: ${learnerFocus(context)}
Current world: ${currentDocument.name} (${currentDocument.id})
Current entities: ${entities}

Prefer an executable incremental command when the existing semantic world can express the change. Return a replacement world document when the requested comparison or explanation needs a structural redesign. Keep the experiment manipulable and do not reveal the controlled transfer question.`;
}

import {
  ActiveExperimentContext,
  ExperimentIntentClassifier,
  ExperimentModifier,
  IntentClassificationResult
} from './ExperimentModification';
import { WorldRuntime } from '../runtime/WorldRuntime';

export function buildActiveExperimentContext(
  experiment: ExplanatoryExperiment,
  document: CanonicalWorldDocument,
  recentLearnerActions: string[] = []
): ActiveExperimentContext {
  const dynamicEntities = Object.values(document.entities).filter(
    e => e.capabilities.some(c => c.type === 'physics.rigidBody' && !(c as any).isStatic)
  );

  const variants = experiment.variants?.map(v => ({
    id: v.id,
    name: v.name,
    color: v.color,
    entityId: dynamicEntities.find(e => e.name.toLowerCase().includes(v.name.toLowerCase()) || e.id.includes(v.id))?.id
  })) ?? dynamicEntities.map((e, index) => ({
    id: `variant-${index + 1}`,
    name: e.name,
    entityId: e.id,
    color: (e.capabilities.find(c => c.type === 'visual.mesh') as any)?.color
  }));

  const presentationLayout = (document.metadata?.presentationLayout as any) ?? { layout: 'default' };

  return {
    variants,
    activeIndependentVariable: experiment.independentVariable,
    controlledVariables: experiment.controlledVariables,
    presentationState: {
      layout: presentationLayout.layout || 'default',
      visualOffsets: presentationLayout.offsets
    },
    recentLearnerActions,
    explanatoryGoal: experiment.explanatoryGoal,
    strategy: experiment.strategy
  };
}

export async function requestExplorationFollowUp(
  context: ExplanatoryGenerationContext,
  experiment: ExplanatoryExperiment,
  currentDocument: CanonicalWorldDocument,
  learnerPrompt: string,
  processPrompt: PromptProcessor = (history, document) => GeminiService.processUserPrompt(history, document)
): Promise<{ prompt: string; response: GeminiResponse }> {
  const prompt = buildExplorationFollowUpPrompt(context, experiment, currentDocument, learnerPrompt);
  const response = await processPrompt([{ role: 'user', content: prompt }], currentDocument);
  return { prompt, response };
}

export async function requestExplorationFollowUpStructured(
  context: ExplanatoryGenerationContext,
  experiment: ExplanatoryExperiment,
  currentDocument: CanonicalWorldDocument,
  runtime: WorldRuntime,
  learnerPrompt: string,
  generateWorld: WorldGenerator = prompt => GenerativePipeline.generateWorld(prompt)
): Promise<{
  prompt: string;
  classification: IntentClassificationResult;
  modification?: Awaited<ReturnType<typeof ExperimentModifier.apply>>;
}> {
  const activeContext = buildActiveExperimentContext(experiment, currentDocument);
  const classification = await ExperimentIntentClassifier.classify(
    learnerPrompt,
    context,
    activeContext
  );

  if (classification.needsClarification || !classification.intent) {
    return { prompt: learnerPrompt, classification };
  }

  const modification = await ExperimentModifier.apply(
    classification.intent,
    context,
    activeContext,
    runtime,
    generateWorld
  );

  return {
    prompt: learnerPrompt,
    classification,
    modification
  };
}

export function deriveExperimentAfterRegeneration(
  context: ExplanatoryGenerationContext,
  document: CanonicalWorldDocument,
  response: GeminiResponse,
  generationPrompt: string
): { document: CanonicalWorldDocument; experiment: ExplanatoryExperiment } {
  const draftExperiment = experimentFromResponse(context, document, response.plan as WorldPlan | undefined, generationPrompt);
  return {
    document: attachMasteryProvenance(document, context, draftExperiment.id),
    experiment: draftExperiment
  };
}
