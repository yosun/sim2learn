import {
  AnswerInterpretation,
  ExplanatoryGenerationContext,
  ExperimentEvidence,
  ExplanatoryExperiment,
  ExplorationFollowUp,
  LearnerExplanationRequest,
  MasteryAssessment,
  MasteryEvent,
  MasteryQuestion,
  MasteryQuestionSchema,
  MasterySession,
  MasterySessionSchema
} from './schema';

const CONCEPT_ID = 'projectile-motion.independent-components';
export const UNCERTAIN_DIAGNOSTIC_OPTION_ID = 'uncertain';

const conceptInterpretation: AnswerInterpretation = {
  kind: 'concept',
  conceptId: CONCEPT_ID,
  title: 'Independent motion components',
  explanation: 'You treated vertical fall time as independent of horizontal speed when air resistance is ignored.'
};

const coupledSpeedMisconception: AnswerInterpretation = {
  kind: 'misconception',
  conceptId: CONCEPT_ID,
  misconceptionId: 'projectile-motion.horizontal-speed-changes-fall-time',
  title: 'Horizontal speed changes fall time',
  explanation: 'Your answer couples horizontal speed to vertical acceleration. Gravity changes the vertical velocity equally for both balls.'
};

const distanceCompletionMisconception: AnswerInterpretation = {
  kind: 'misconception',
  conceptId: CONCEPT_ID,
  misconceptionId: 'projectile-motion.must-complete-horizontal-distance',
  title: 'A projectile must finish its horizontal trip',
  explanation: 'Your answer treats landing like completing a path. Landing occurs when vertical position reaches the ground, regardless of horizontal distance.'
};

const insufficientDataMisconception: AnswerInterpretation = {
  kind: 'misconception',
  conceptId: CONCEPT_ID,
  misconceptionId: 'projectile-motion.requires-extra-properties',
  title: 'Extra properties determine fall time',
  explanation: 'For equal release height and zero initial vertical velocity, gravity fixes the fall time; mass and horizontal speed are not needed.'
};

const uncertainInterpretation: AnswerInterpretation = {
  kind: 'uncertain',
  conceptId: CONCEPT_ID,
  title: 'Uncertain prediction',
  explanation: 'You have not committed to a causal explanation yet. Choose a possibility below or describe what feels unclear.'
};

export const diagnosticQuestion: MasteryQuestion = MasteryQuestionSchema.parse({
  id: 'gre.projectile.horizontal-speed.01',
  kind: 'diagnostic',
  source: 'Worldmatica GRE Physics prototype',
  stem: 'Two identical balls leave the edge of the same cliff at the same instant. Ball A is launched horizontally at speed v; Ball B is launched horizontally at speed 2v. Air resistance is negligible.',
  prompt: 'Which ball reaches the ground first?',
  objective: 'Predict vertical motion independently from horizontal motion.',
  correctOptionId: 'same-time',
  options: [
    { id: 'ball-b', label: 'Ball B, because it is moving faster.', interpretation: coupledSpeedMisconception },
    { id: 'ball-a', label: 'Ball A, because it travels a shorter horizontal distance.', interpretation: distanceCompletionMisconception },
    { id: 'same-time', label: 'They reach the ground at the same time.', interpretation: conceptInterpretation },
    { id: 'need-more-data', label: 'There is not enough information without their masses.', interpretation: insufficientDataMisconception }
  ]
});

export const transferQuestion: MasteryQuestion = MasteryQuestionSchema.parse({
  id: 'gre.projectile.aircraft-transfer.01',
  kind: 'transfer',
  source: 'Worldmatica GRE Physics prototype',
  stem: 'At the same instant, one package is released from an airplane moving horizontally and an identical package is released from a hovering aircraft at the same altitude. Both have zero initial vertical velocity, and air resistance is negligible.',
  prompt: 'Compared with the package from the hovering aircraft, when does the airplane package reach the ground?',
  objective: 'Transfer component independence to a novel projectile context.',
  correctOptionId: 'same-time',
  options: [
    { id: 'earlier', label: 'Earlier, because its total speed is greater.', interpretation: coupledSpeedMisconception },
    { id: 'later', label: 'Later, because it follows a longer path.', interpretation: distanceCompletionMisconception },
    { id: 'same-time', label: 'At the same time.', interpretation: conceptInterpretation },
    { id: 'need-mass', label: 'It depends on the package masses.', interpretation: insufficientDataMisconception }
  ]
});

export const misconceptionHypotheses = diagnosticQuestion.options.flatMap(option => {
  if (option.interpretation.kind !== 'misconception') return [];
  return [{
    id: option.interpretation.misconceptionId,
    title: option.interpretation.title,
    explanation: option.interpretation.explanation
  }];
});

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
  attemptId = `mastery-${globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)}`,
  now: Date | string = new Date()
): MasterySession {
  const base = {
    schemaVersion: '1.0.0' as const,
    attemptId,
    stage: 'diagnostic' as const,
    entryQuestionId: diagnosticQuestion.id,
    transferQuestionId: transferQuestion.id,
    experimentRuns: 0,
    events: [] as MasteryEvent[]
  };
  return MasterySessionSchema.parse({
    ...base,
    events: [event(base, 'mastery.session.started', { entryQuestionId: diagnosticQuestion.id }, now)]
  });
}

function questionOption(question: MasteryQuestion, optionId: string) {
  const option = question.options.find(candidate => candidate.id === optionId);
  if (!option) throw new Error(`Unknown answer option '${optionId}' for question '${question.id}'`);
  return option;
}

export function buildExplanatoryGenerationContext(
  session: MasterySession,
  learnerRequest: LearnerExplanationRequest
): ExplanatoryGenerationContext {
  if (session.stage !== 'diagnosed' || !session.diagnosticResponse || !session.diagnosis) {
    throw new Error(`Cannot request an explanation during '${session.stage}'`);
  }
  const selectedHypothesisIsKnown = !learnerRequest.selectedHypothesisId
    || misconceptionHypotheses.some(hypothesis => hypothesis.id === learnerRequest.selectedHypothesisId);
  if (!selectedHypothesisIsKnown) {
    throw new Error(`Unknown misconception hypothesis '${learnerRequest.selectedHypothesisId}'`);
  }

  const answeredOption = diagnosticQuestion.options.find(option => option.id === session.diagnosticResponse?.optionId);
  const label = session.diagnosticResponse.uncertain
    ? 'I am not sure yet.'
    : answeredOption?.label;
  if (!label) throw new Error(`Unknown diagnostic response '${session.diagnosticResponse.optionId}'`);

  return {
    attemptId: session.attemptId,
    learningObjective: diagnosticQuestion.objective,
    originalQuestion: {
      id: diagnosticQuestion.id,
      stem: diagnosticQuestion.stem,
      prompt: diagnosticQuestion.prompt
    },
    learnerAnswer: {
      optionId: session.diagnosticResponse.optionId,
      label,
      correct: session.diagnosticResponse.correct,
      uncertain: session.diagnosticResponse.uncertain ?? false
    },
    diagnosis: session.diagnosis,
    misconceptionHypotheses,
    learnerRequest
  };
}

export function submitDiagnosticAnswer(
  session: MasterySession,
  optionId: string,
  now: Date | string = new Date()
): MasterySession {
  if (session.stage !== 'diagnostic') throw new Error(`Cannot submit diagnostic answer during '${session.stage}'`);
  const isUncertain = optionId === UNCERTAIN_DIAGNOSTIC_OPTION_ID;
  const option = isUncertain ? undefined : questionOption(diagnosticQuestion, optionId);
  const response = {
    questionId: diagnosticQuestion.id,
    optionId,
    correct: !isUncertain && optionId === diagnosticQuestion.correctOptionId,
    ...(isUncertain ? { uncertain: true } : {})
  };
  const interpretation = option?.interpretation ?? uncertainInterpretation;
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
  now: Date | string = new Date()
): MasterySession {
  const context = buildExplanatoryGenerationContext(session, learnerRequest);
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
  now: Date | string = new Date()
): MasterySession {
  if (session.stage !== 'transfer' || !session.diagnosticResponse) {
    throw new Error(`Cannot submit transfer answer during '${session.stage}'`);
  }
  questionOption(transferQuestion, optionId);
  const response = {
    questionId: transferQuestion.id,
    optionId,
    correct: optionId === transferQuestion.correctOptionId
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
