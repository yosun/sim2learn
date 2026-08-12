import { describe, expect, it } from 'vitest';
import {
  createMasterySession,
  diagnosticQuestion,
  explanatoryExperimentFor,
  markExperimentGenerated,
  markExperimentObserved,
  markExperimentRun,
  submitDiagnosticAnswer,
  submitTransferAnswer
} from './firstLoop';
import { loadMasterySessions, persistMasterySession } from './persistence';
import { MasterySessionSchema } from './schema';

const t0 = '2026-08-12T10:00:00.000Z';
const t1 = '2026-08-12T10:00:01.000Z';
const t2 = '2026-08-12T10:00:02.000Z';
const t3 = '2026-08-12T10:00:03.000Z';
const t4 = '2026-08-12T10:00:04.000Z';

function reachTransfer(entryOptionId: string) {
  let session = createMasterySession('attempt-test', t0);
  session = submitDiagnosticAnswer(session, entryOptionId, t1);
  session = markExperimentGenerated(session, explanatoryExperimentFor(session.diagnosis!), t2);
  session = markExperimentRun(session, t3);
  return markExperimentObserved(session, {
    verticalSeparationMeters: 0.001,
    fastHorizontalTravelMeters: 6.8,
    slowHorizontalTravelMeters: 3.4
  }, t4);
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
    const experiment = explanatoryExperimentFor(session.diagnosis!);
    session = markExperimentGenerated(session, experiment, t2);
    expect(session.stage).toBe('experiment-ready');
    expect(() => submitTransferAnswer(session, 'same-time', t3)).toThrow(/Cannot submit transfer/);

    session = markExperimentRun(session, t3);
    expect(session.stage).toBe('experiment-running');
    session = markExperimentObserved(session, {
      verticalSeparationMeters: 0,
      fastHorizontalTravelMeters: 6.8,
      slowHorizontalTravelMeters: 3.4
    }, t4);
    expect(session.stage).toBe('transfer');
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
    expect(restored[0].events).toHaveLength(8);
  });
});
