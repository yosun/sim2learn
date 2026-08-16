import { describe, expect, it } from 'vitest';
import {
  createMasterySession,
  diagnosticQuestion,
  markExperimentGenerated,
  markExperimentObserved,
  markExperimentRun,
  recordExplorationFollowUp,
  requestExplanation,
  submitDiagnosticAnswer,
  submitTransferAnswer
} from './firstLoop';
import { ALL_CURRICULUM_FIXTURES } from './curriculum';
import { loadMasterySessions, persistMasterySession } from './persistence';
import { ExplanatoryExperimentSchema, MasterySessionSchema } from './schema';

const t0 = '2026-08-12T10:00:00.000Z';
const t1 = '2026-08-12T10:00:01.000Z';
const t2 = '2026-08-12T10:00:02.000Z';
const t3 = '2026-08-12T10:00:03.000Z';
const t4 = '2026-08-12T10:00:04.000Z';

const generatedExperiment = ExplanatoryExperimentSchema.parse({
  id: 'experiment.generated.attempt-test',
  worldDocumentId: 'world.generated-explanation',
  title: 'Generated explanation',
  strategy: 'direct_observation',
  explanatoryGoal: 'Make the relevant causal relationship observable.',
  controlledVariables: ['all unselected conditions'],
  independentVariable: 'learner-selected intervention',
  dependentVariable: 'observable motion',
  interactionPrompt: 'Run and manipulate the world.',
  expectedEvidence: 'Motion relevant to the objective is visible.'
});

const learnerRequest = {
  selectedHypothesisId: 'projectile-motion.horizontal-speed-changes-fall-time',
  confusionText: 'I do not see why the sideways speed can be ignored.'
};

const dynamicEvidence = {
  summary: 'Captured live motion evidence from 2 dynamic entities.',
  observations: [
    {
      entityId: 'object-a',
      label: 'Object A',
      initialPositionMeters: [0, 4, 0] as [number, number, number],
      currentPositionMeters: [3, 1, 0] as [number, number, number],
      displacementMeters: 4.243
    },
    {
      entityId: 'object-b',
      label: 'Object B',
      initialPositionMeters: [0, 4, 0] as [number, number, number],
      currentPositionMeters: [6, 1, 0] as [number, number, number],
      displacementMeters: 6.708
    }
  ],
  comparisons: [{
    firstEntityId: 'object-a',
    secondEntityId: 'object-b',
    verticalSeparationMeters: 0,
    horizontalSeparationMeters: 3
  }]
};

function reachTransfer(entryOptionId: string) {
  let session = createMasterySession('attempt-test', t0);
  session = submitDiagnosticAnswer(session, entryOptionId, t1);
  session = requestExplanation(session, learnerRequest, t2);
  session = markExperimentGenerated(session, generatedExperiment, t2);
  session = markExperimentRun(session, t3);
  return markExperimentObserved(session, dynamicEvidence, t4);
}

describe('first native mastery loop', () => {
  it('maps every diagnostic answer to an explicit concept or misconception', () => {
    for (const option of diagnosticQuestion.options) {
      const session = submitDiagnosticAnswer(createMasterySession(`attempt-${option.id}`, t0), option.id, t1);
      expect(session.stage).toBe('diagnosed');
      expect(session.diagnosis).toEqual(option.interpretation);
      expect(session.diagnosticResponse?.correct).toBe(option.id === diagnosticQuestion.correctOptionId);
      expect(session.events.map(event => event.type)).toEqual([
        'mastery.session.started',
        'mastery.diagnostic.submitted',
        'mastery.diagnosis.identified'
      ]);
    }
  });

  it('requires an experiment interaction before exposing transfer', () => {
    let session = createMasterySession('attempt-gated', t0);
    session = submitDiagnosticAnswer(session, 'ball-b', t1);
    session = requestExplanation(session, learnerRequest, t2);
    session = markExperimentGenerated(session, generatedExperiment, t2);
    expect(session.stage).toBe('experiment-ready');
    expect(() => submitTransferAnswer(session, 'same-time', t3)).toThrow(/Cannot submit transfer/);

    session = markExperimentRun(session, t3);
    expect(session.stage).toBe('experiment-running');
    session = markExperimentObserved(session, dynamicEvidence, t4);
    expect(session.stage).toBe('transfer');
  });

  it('records uncertainty and the learner-selected explanation context before generation', () => {
    let session = createMasterySession('attempt-uncertain', t0);
    session = submitDiagnosticAnswer(session, 'uncertain', t1);
    expect(session.diagnosis?.kind).toBe('uncertain');
    expect(session.diagnosticResponse).toMatchObject({ correct: false, uncertain: true });

    session = requestExplanation(session, learnerRequest, t2);
    expect(session.explanationContext).toMatchObject({
      learningObjective: diagnosticQuestion.objective,
      originalQuestion: { id: diagnosticQuestion.id },
      learnerAnswer: { label: 'I am not sure yet.', uncertain: true },
      learnerRequest
    });
    expect(session.explanationContext?.misconceptionHypotheses).toHaveLength(3);
    expect(session.events.at(-1)?.type).toBe('mastery.explanation.requested');
  });

  it('keeps open-ended follow-ups in provenance without advancing the controlled assessment', () => {
    let session = createMasterySession('attempt-followup', t0);
    session = submitDiagnosticAnswer(session, 'ball-b', t1);
    session = requestExplanation(session, learnerRequest, t2);
    session = markExperimentGenerated(session, generatedExperiment, t2);
    session = recordExplorationFollowUp(session, {
      prompt: 'What if gravity were stronger?',
      outcome: 'command',
      commandType: 'world.setGravity',
      responseText: 'Gravity increased.'
    }, undefined, t3);

    expect(session.stage).toBe('experiment-ready');
    expect(session.events.at(-1)).toMatchObject({
      type: 'mastery.exploration.followup.applied',
      data: { prompt: 'What if gravity were stronger?', outcome: 'command' }
    });
  });

  it('reports improvement only when an initial miss becomes a correct transfer answer', () => {
    const completed = submitTransferAnswer(reachTransfer('ball-b'), 'same-time', '2026-08-12T10:00:05.000Z');
    expect(completed.stage).toBe('complete');
    expect(completed.assessment).toMatchObject({
      preScore: 0,
      postScore: 1,
      delta: 1,
      status: 'improved'
    });
    expect(completed.events.at(-1)?.type).toBe('mastery.assessment.completed');
    expect(MasterySessionSchema.parse(completed)).toEqual(completed);
  });

  it('distinguishes retained understanding from measured improvement', () => {
    const completed = submitTransferAnswer(reachTransfer('same-time'), 'same-time', '2026-08-12T10:00:05.000Z');
    expect(completed.assessment).toMatchObject({ preScore: 1, postScore: 1, delta: 0, status: 'retained' });
  });

  it('persists a validated, append-only provenance trail', () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => { data.set(key, value); }
    };
    const completed = submitTransferAnswer(reachTransfer('need-more-data'), 'same-time', '2026-08-12T10:00:05.000Z');
    persistMasterySession(completed, storage);

    const restored = loadMasterySessions(storage);
    expect(restored).toHaveLength(1);
    expect(restored[0]).toEqual(completed);
    expect(restored[0].events).toHaveLength(9);
  });

  it('runs all 5 GRE Physics curriculum items through the generic mastery loop without concept-specific branching', () => {
    expect(ALL_CURRICULUM_FIXTURES).toHaveLength(6);

    for (const curriculum of ALL_CURRICULUM_FIXTURES) {
      // 1. Session start with curriculum
      let session = createMasterySession(curriculum, `attempt-${curriculum.id}`, t0);
      expect(session.entryQuestionId).toBe(curriculum.diagnosticQuestion.id);
      expect(session.transferQuestionId).toBe(curriculum.transferQuestion.id);

      // 2. Submit wrong answer / misconception
      const wrongOption = curriculum.diagnosticQuestion.options.find(
        (opt: any) => opt.id !== curriculum.diagnosticQuestion.correctOptionId
      )!;
      session = submitDiagnosticAnswer(session, wrongOption.id, t1, curriculum);
      expect(session.stage).toBe('diagnosed');
      expect(session.diagnosis).toEqual(wrongOption.interpretation);

      // 3. Request explanation
      const req = {
        selectedHypothesisId: curriculum.misconceptionHypotheses[0]?.id,
        confusionText: 'Testing generic explanation generation'
      };
      session = requestExplanation(session, req, t2, curriculum);
      expect(session.explanationContext?.learningObjective).toBe(curriculum.diagnosticQuestion.objective);

      // 4. Generate & Run experiment
      session = markExperimentGenerated(session, generatedExperiment, t2);
      session = markExperimentRun(session, t3);
      session = markExperimentObserved(session, dynamicEvidence, t4);
      expect(session.stage).toBe('transfer');

      // 5. Submit correct transfer answer
      session = submitTransferAnswer(session, curriculum.transferQuestion.correctOptionId, '2026-08-12T10:00:05.000Z', curriculum);
      expect(session.stage).toBe('complete');
      expect(session.assessment?.status).toBe('improved');
    }
  });
});

