import {
  ClarificationNeeded,
  ExplanatoryGenerationContext,
  ExperimentEvidence,
  ExplanatoryExperiment,
  ExplorationFollowUp,
  FollowUpClassificationTrace,
  LearnerExplanationRequest,
  MasteryAssessment,
  MasteryEvent,
  MasteryQuestion,
  MasterySession,
  MasterySessionSchema
} from './schema';
import {
  CurriculumRegistry,
  MasteryCurriculumItem,
  projectileMotionCurriculum
} from './curriculum';

export const UNCERTAIN_DIAGNOSTIC_OPTION_ID = 'uncertain';

// Default / baseline exports for backward compatibility
export const diagnosticQuestion = projectileMotionCurriculum.diagnosticQuestion;
export const transferQuestion = projectileMotionCurriculum.transferQuestion;
export const misconceptionHypotheses = projectileMotionCurriculum.misconceptionHypotheses;

function resolveCurriculum(
  sessionOrQuestionId?: MasterySession | string,
  explicitCurriculum?: MasteryCurriculumItem
): MasteryCurriculumItem {
  if (explicitCurriculum) return explicitCurriculum;
  if (!sessionOrQuestionId) return projectileMotionCurriculum;

  const questionId = typeof sessionOrQuestionId === 'string'
    ? sessionOrQuestionId
    : sessionOrQuestionId.entryQuestionId;

  return CurriculumRegistry.getByQuestionId(questionId)
    ?? CurriculumRegistry.getById(questionId)
    ?? projectileMotionCurriculum;
}

function iso(now: Date | string): string {
  return typeof now === 'string' ? now : now.toISOString();
}

function eventId(attemptId: string, sequence: number): string {
  return `${attemptId}.event-${sequence}`;
}

function event<T extends MasteryEvent['type']>(
  state: Pick<MasterySession, 'attemptId' | 'events'>,
  type: T,
  data: Extract<MasteryEvent, { type: T }>['data'],
  now: Date | string
): Extract<MasteryEvent, { type: T }> {
  return {
    id: eventId(state.attemptId, state.events.length + 1),
    attemptId: state.attemptId,
    occurredAt: iso(now),
    type,
    data
  } as Extract<MasteryEvent, { type: T }>;
}

export function createMasterySession(
  param1?: string | MasteryCurriculumItem,
  param2?: Date | string | MasteryCurriculumItem,
  param3?: Date | string
): MasterySession {
  let curriculum: MasteryCurriculumItem = projectileMotionCurriculum;
  let attemptId: string = `mastery-${globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)}`;
  let now: Date | string = new Date();

  if (typeof param1 === 'object' && param1 !== null && 'diagnosticQuestion' in param1) {
    curriculum = param1;
    if (typeof param2 === 'string') attemptId = param2;
    if (param3 !== undefined) now = param3;
  } else {
    if (typeof param1 === 'string') attemptId = param1;
    if (param2 !== undefined) {
      if (typeof param2 === 'object' && 'diagnosticQuestion' in param2) {
        curriculum = param2;
        if (param3 !== undefined) now = param3;
      } else {
        now = param2;
      }
    }
  }

  const base = {
    schemaVersion: '1.0.0' as const,
    attemptId,
    stage: 'diagnostic' as const,
    entryQuestionId: curriculum.diagnosticQuestion.id,
    transferQuestionId: curriculum.transferQuestion.id,
    experimentRuns: 0,
    events: [] as MasteryEvent[]
  };
  return MasterySessionSchema.parse({
    ...base,
    events: [event(base, 'mastery.session.started', { entryQuestionId: curriculum.diagnosticQuestion.id }, now)]
  });
}

function questionOption(question: MasteryQuestion, optionId: string) {
  const option = question.options.find(candidate => candidate.id === optionId);
  if (!option) throw new Error(`Unknown answer option '${optionId}' for question '${question.id}'`);
  return option;
}

export function buildExplanatoryGenerationContext(
  session: MasterySession,
  learnerRequest: LearnerExplanationRequest,
  curriculum?: MasteryCurriculumItem
): ExplanatoryGenerationContext {
  if (session.stage !== 'diagnosed' || !session.diagnosticResponse || !session.diagnosis) {
    throw new Error(`Cannot request an explanation during '${session.stage}'`);
  }

  const activeCurriculum = resolveCurriculum(session, curriculum);
  const activeDiagnostic = activeCurriculum.diagnosticQuestion;
  const activeHypotheses = activeCurriculum.misconceptionHypotheses;

  const selectedHypothesisIsKnown = !learnerRequest.selectedHypothesisId
    || activeHypotheses.some(hypothesis => hypothesis.id === learnerRequest.selectedHypothesisId);
  if (!selectedHypothesisIsKnown) {
    throw new Error(`Unknown misconception hypothesis '${learnerRequest.selectedHypothesisId}'`);
  }

  const answeredOption = activeDiagnostic.options.find(option => option.id === session.diagnosticResponse?.optionId);
  const label = session.diagnosticResponse.uncertain
    ? 'I am not sure yet.'
    : answeredOption?.label;
  if (!label) throw new Error(`Unknown diagnostic response '${session.diagnosticResponse.optionId}'`);

  return {
    attemptId: session.attemptId,
    learningObjective: activeDiagnostic.objective,
    originalQuestion: {
      id: activeDiagnostic.id,
      stem: activeDiagnostic.stem,
      prompt: activeDiagnostic.prompt
    },
    learnerAnswer: {
      optionId: session.diagnosticResponse.optionId,
      label,
      correct: session.diagnosticResponse.correct,
      uncertain: session.diagnosticResponse.uncertain ?? false
    },
    diagnosis: session.diagnosis,
    misconceptionHypotheses: activeHypotheses,
    learnerRequest
  };
}

export function submitDiagnosticAnswer(
  session: MasterySession,
  optionId: string,
  now: Date | string = new Date(),
  curriculum?: MasteryCurriculumItem
): MasterySession {
  if (session.stage !== 'diagnostic') throw new Error(`Cannot submit diagnostic answer during '${session.stage}'`);
  const activeCurriculum = resolveCurriculum(session, curriculum);
  const activeDiagnostic = activeCurriculum.diagnosticQuestion;

  const isUncertain = optionId === UNCERTAIN_DIAGNOSTIC_OPTION_ID;
  const option = isUncertain ? undefined : questionOption(activeDiagnostic, optionId);
  const response = {
    questionId: activeDiagnostic.id,
    optionId,
    correct: !isUncertain && optionId === activeDiagnostic.correctOptionId,
    ...(isUncertain ? { uncertain: true } : {})
  };
  const fallbackUncertain = activeCurriculum.uncertainInterpretation ?? {
    kind: 'uncertain' as const,
    conceptId: activeCurriculum.conceptId,
    title: 'Uncertain prediction',
    explanation: 'You have not committed to a causal explanation yet.'
  };
  const interpretation = option?.interpretation ?? fallbackUncertain;
  const submitted = event(session, 'mastery.diagnostic.submitted', response, now);
  const withSubmitted = { ...session, events: [...session.events, submitted] };
  const diagnosed = event(withSubmitted, 'mastery.diagnosis.identified', { interpretation }, now);

  return MasterySessionSchema.parse({
    ...session,
    stage: 'diagnosed',
    diagnosticResponse: response,
    diagnosis: interpretation,
    events: [...withSubmitted.events, diagnosed]
  });
}

export function requestExplanation(
  session: MasterySession,
  learnerRequest: LearnerExplanationRequest,
  now: Date | string = new Date(),
  curriculum?: MasteryCurriculumItem
): MasterySession {
  const context = buildExplanatoryGenerationContext(session, learnerRequest, curriculum);
  return MasterySessionSchema.parse({
    ...session,
    explanationContext: context,
    events: [...session.events, event(session, 'mastery.explanation.requested', { context }, now)]
  });
}

export function markExperimentGenerated(
  session: MasterySession,
  experiment: ExplanatoryExperiment,
  now: Date | string = new Date()
): MasterySession {
  if (session.stage !== 'diagnosed') throw new Error(`Cannot generate experiment during '${session.stage}'`);
  return MasterySessionSchema.parse({
    ...session,
    stage: 'experiment-ready',
    experiment,
    events: [...session.events, event(session, 'mastery.experiment.generated', { experiment }, now)]
  });
}

export function markExperimentRun(
  session: MasterySession,
  now: Date | string = new Date()
): MasterySession {
  if (session.stage !== 'experiment-ready') throw new Error(`Cannot run experiment during '${session.stage}'`);
  const runNumber = session.experimentRuns + 1;
  return MasterySessionSchema.parse({
    ...session,
    stage: 'experiment-running',
    experimentRuns: runNumber,
    events: [...session.events, event(session, 'mastery.experiment.interacted', { action: 'run', runNumber }, now)]
  });
}

export function markExperimentReset(
  session: MasterySession,
  now: Date | string = new Date()
): MasterySession {
  if (session.stage !== 'experiment-running') throw new Error(`Cannot reset experiment during '${session.stage}'`);
  return MasterySessionSchema.parse({
    ...session,
    stage: 'experiment-ready',
    events: [
      ...session.events,
      event(session, 'mastery.experiment.interacted', {
        action: 'reset',
        runNumber: Math.max(1, session.experimentRuns)
      }, now)
    ]
  });
}

export function markExperimentObserved(
  session: MasterySession,
  evidence: ExperimentEvidence,
  now: Date | string = new Date()
): MasterySession {
  if (session.stage !== 'experiment-running' || !session.experiment) {
    throw new Error(`Cannot record experiment evidence during '${session.stage}'`);
  }
  return MasterySessionSchema.parse({
    ...session,
    stage: 'transfer',
    evidence,
    events: [
      ...session.events,
      event(session, 'mastery.experiment.observed', { experimentId: session.experiment.id, evidence }, now)
    ]
  });
}

export function recordClarificationRequested(
  session: MasterySession,
  prompt: string,
  clarification: ClarificationNeeded,
  now: Date | string = new Date(),
  classification?: FollowUpClassificationTrace
): MasterySession {
  if (!['experiment-ready', 'transfer'].includes(session.stage)) {
    throw new Error(`Cannot request clarification during '${session.stage}'`);
  }
  return MasterySessionSchema.parse({
    ...session,
    events: [...session.events, event(session, 'mastery.exploration.clarification.requested', {
      prompt,
      clarification,
      ...(classification ? { classification } : {})
    }, now)]
  });
}

export function recordExplorationFollowUp(
  session: MasterySession,
  followUp: ExplorationFollowUp,
  replacementExperiment?: ExplanatoryExperiment,
  now: Date | string = new Date()
): MasterySession {
  if (!['experiment-ready', 'transfer'].includes(session.stage) || !session.experiment) {
    throw new Error(`Cannot apply an exploration follow-up during '${session.stage}'`);
  }
  return MasterySessionSchema.parse({
    ...session,
    ...(replacementExperiment ? { experiment: replacementExperiment } : {}),
    events: [...session.events, event(session, 'mastery.exploration.followup.applied', followUp, now)]
  });
}

function assess(preCorrect: boolean, postCorrect: boolean): MasteryAssessment {
  const preScore = preCorrect ? 1 : 0;
  const postScore = postCorrect ? 1 : 0;
  const delta = postScore - preScore;
  if (!preCorrect && postCorrect) {
    return {
      preScore,
      postScore,
      delta,
      status: 'improved',
      summary: 'Evidence of improvement: the initial misconception was not repeated in a novel context.'
    };
  }
  if (preCorrect && postCorrect) {
    return {
      preScore,
      postScore,
      delta,
      status: 'retained',
      summary: 'Understanding was retained across a novel context; this loop did not measure additional gain.'
    };
  }
  return {
    preScore,
    postScore,
    delta,
    status: 'needs-support',
    summary: preCorrect
      ? 'The transfer answer did not preserve the initially correct idea; another contrasting case is recommended.'
      : 'The misconception persisted on transfer; another explanation and a delayed retry are recommended.'
  };
}

export function submitTransferAnswer(
  session: MasterySession,
  optionId: string,
  now: Date | string = new Date(),
  curriculum?: MasteryCurriculumItem
): MasterySession {
  if (session.stage !== 'transfer' || !session.diagnosticResponse) {
    throw new Error(`Cannot submit transfer answer during '${session.stage}'`);
  }
  const activeCurriculum = resolveCurriculum(session, curriculum);
  const activeTransfer = activeCurriculum.transferQuestion;

  questionOption(activeTransfer, optionId);
  const response = {
    questionId: activeTransfer.id,
    optionId,
    correct: optionId === activeTransfer.correctOptionId
  };
  const submitted = event(session, 'mastery.transfer.submitted', response, now);
  const withSubmitted = { ...session, events: [...session.events, submitted] };
  const assessment = assess(session.diagnosticResponse.correct, response.correct);

  return MasterySessionSchema.parse({
    ...session,
    stage: 'complete',
    transferResponse: response,
    assessment,
    events: [
      ...withSubmitted.events,
      event(withSubmitted, 'mastery.assessment.completed', assessment, now)
    ]
  });
}
