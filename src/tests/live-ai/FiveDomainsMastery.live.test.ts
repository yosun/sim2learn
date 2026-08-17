// @vitest-environment jsdom
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ALL_CURRICULUM_FIXTURES } from '../../core/mastery/curriculum';
import {
  createMasterySession,
  markExperimentGenerated,
  markExperimentObserved,
  markExperimentRun,
  recordExplorationFollowUp,
  requestExplanation,
  submitDiagnosticAnswer,
  submitTransferAnswer
} from '../../core/mastery/firstLoop';
import {
  generateExplanatoryWorld,
  requestExplorationFollowUpStructured
} from '../../core/mastery/explanatoryGeneration';
import {
  captureExperimentEvidence,
  captureExperimentStart,
  sampleTelemetry,
  TelemetryWindow
} from '../../core/mastery/evidence';
import { replaceWorld } from '../../core/runtime/WorldRuntime';
import { runLiveAiCheck, startLiveAiBackend } from './liveAiHarness';

let stopBackend: (() => Promise<void>) | undefined;

beforeAll(async () => {
  stopBackend = await startLiveAiBackend();
});

afterAll(async () => {
  await stopBackend?.();
});

describe('Live 5-Domain GRE Physics Mastery Loop Verification', () => {
  for (const curriculum of ALL_CURRICULUM_FIXTURES) {
    it(`executes end-to-end mastery loop for [${curriculum.title}]`, () => runLiveAiCheck(curriculum.title, async () => {
      // 1. Session start & diagnostic from fixture
      let session = createMasterySession(curriculum);
      expect(session.entryQuestionId).toBe(curriculum.diagnosticQuestion.id);

      // 2. Submit misconception
      const misconceptionOption = curriculum.diagnosticQuestion.options.find(
        o => o.id !== curriculum.diagnosticQuestion.correctOptionId
      )!;
      session = submitDiagnosticAnswer(session, misconceptionOption.id, undefined, curriculum);
      expect(session.stage).toBe('diagnosed');
      expect(session.diagnosis?.kind).toBe('misconception');

      // 3. Request explanation
      session = requestExplanation(session, {
        selectedHypothesisId: curriculum.misconceptionHypotheses[0]?.id,
        confusionText: 'I want to see why this happens in an experiment.'
      }, undefined, curriculum);
      expect(session.explanationContext).toBeDefined();

      // 4. Generate Explanatory World (exercises GenerativePipeline with gemini-3.6-flash)
      const generated = await generateExplanatoryWorld(session.explanationContext!);
      expect(generated.document).toBeDefined();
      expect(generated.experiment).toBeDefined();

      // Verify no projectile-specific fallback when domain is not projectile
      if (!curriculum.id.includes('projectile')) {
        expect(generated.document.id).not.toBe('world.projectile-speed-comparison');
      }

      // 5. Load world into runtime
      const loadResult = await replaceWorld(generated.document);
      expect(loadResult.success).toBe(true);
      const runtime = loadResult.runtime!;

      session = markExperimentGenerated(session, generated.experiment);
      expect(session.stage).toBe('experiment-ready');

      // 6. Test conversational parameter change on domain variable
      const initialPositions = captureExperimentStart(runtime);
      // Conversational follow-up prompt tailored to domain
      const promptMap: Record<string, string> = {
        'curriculum.gre.pendulum-period.01': 'Make the bob 5 times heavier.',
        'curriculum.gre.kinetic-energy-velocity.01': 'Increase the cart speed to 30 m/s.',
        'curriculum.gre.buoyancy-density.01': 'Increase the liquid density to 1500 kg/m3.',
        'curriculum.gre.momentum-conservation.01': 'Double the mass of the first glider.',
        'curriculum.gre.orbital-escape-velocity.01': 'Increase the probe speed to 12000 m/s.',
        'curriculum.gre.projectile-motion.01': 'Make the launch speed 3 times faster.'
      };
      const learnerPrompt = promptMap[curriculum.id] || 'Increase the speed.';

      const followUpResult = await requestExplorationFollowUpStructured(
        session.explanationContext,
        session.experiment,
        runtime.document,
        runtime,
        learnerPrompt,
        async p => generateExplanatoryWorld({
          ...session.explanationContext!,
          learnerRequest: { confusionText: p }
        })
      );

      expect(followUpResult.classification.intent).toBeDefined();
      expect(followUpResult.classification.confidence).toBeGreaterThan(0.7);

      // Apply follow-up to session
      session = recordExplorationFollowUp(session, {
        prompt: learnerPrompt,
        outcome: 'parameter-mutated',
        responseText: followUpResult.modification?.responseText || 'Parameter updated.',
        intent: followUpResult.classification.intent
      }, followUpResult.modification?.replacementExperiment);

      // 7. Run simulation & capture windowed telemetry
      session = markExperimentRun(session);
      runtime.start();

      const telemetry: TelemetryWindow = [];
      const dt = 1 / 60;
      for (let tick = 0; tick < 60; tick++) {
        runtime.physics?.step(dt);
        telemetry.push(sampleTelemetry(runtime, tick * dt));
      }
      runtime.stop();

      // 8. Capture measured runtime evidence
      const evidence = captureExperimentEvidence(runtime, initialPositions, telemetry, session.experiment);
      expect(evidence.observations.length).toBeGreaterThan(0);

      console.log(`\n============================================================`);
      console.log(`DOMAIN EMPIRICAL VERIFICATION: [${curriculum.title}]`);
      console.log(`Learning Goal: ${curriculum.learningObjective}`);
      console.log(`Experiment Strategy: ${generated.experiment.strategy}`);
      console.log(`Independent Variable: ${generated.experiment.independentVariable}`);
      console.log(`Dependent Variable: ${generated.experiment.dependentVariable}`);
      console.log(`Follow-up Learner Prompt: "${learnerPrompt}"`);
      console.log(`Model Intent Classification: ${followUpResult.classification.intent?.type} (${followUpResult.classification.intent?.target ?? 'n/a'})`);
      console.log(`Observed Evidence Findings:`);
      for (const obs of evidence.observations) {
        console.log(`  - ${obs}`);
      }
      if (evidence.windowedMeasurements) {
        console.log(`Windowed Dynamic Telemetry:`, JSON.stringify(evidence.windowedMeasurements, null, 2));
      }
      console.log(`============================================================\n`);

      session = markExperimentObserved(session, evidence);
      expect(session.stage).toBe('transfer');

      // 9. Submit transfer answer
      session = submitTransferAnswer(session, curriculum.transferQuestion.correctOptionId, undefined, curriculum);
      expect(session.stage).toBe('complete');
      expect(session.assessment?.status).toBe('improved');
      expect(session.assessment?.postScore).toBe(1);
    }));
  }
});
