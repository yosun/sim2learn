import { expect, test } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

const LIVE_BENCHMARKS = [
  'Why does an orbiting satellite not need continuous thrust?',
  "Why doesn't an electron simply fall into the nucleus?",
  'Make Fourier transforms intuitive using sound.',
  'Show me how camouflage can emerge through natural selection.',
  'Help me understand how interest rates can affect inflation.',
  'Why can resonance destroy a bridge?'
] as const;

test('golden world supports Play, Reset, Install, Uninstall, Undo, and Redo without console errors', async ({ page }, testInfo) => {
  const consoleErrors: string[] = [];
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', error => consoleErrors.push(error.message));

  await page.goto('/');
  const canvas = page.locator('canvas');
  await expect(canvas).toBeVisible();
  await expect.poll(() => canvas.evaluate(element => (element as HTMLCanvasElement).clientWidth)).toBeGreaterThan(1_000);
  await expect.poll(() => canvas.evaluate(element => (element as HTMLCanvasElement).clientHeight)).toBeGreaterThan(600);
  await expect(page.getByTestId('learner-experience')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Modules', exact: true })).toBeHidden();
  await expect(page.getByLabel('AI Prompt Input')).toBeHidden();
  await page.getByLabel('Learner prediction').fill('A larger pull should launch the bird faster because the spring stores more energy.');
  await page.getByRole('button', { name: /Lock prediction/ }).click();
  await expect(page.getByTitle('Play Physics')).toBeVisible();
  const pixels = await canvas.screenshot({ path: testInfo.outputPath('golden-world.png') });
  expect(pixels.byteLength).toBeGreaterThan(1_000);

  await page.getByTitle('Play Physics').click();
  await expect(page.getByTitle('Pause Physics')).toBeVisible();
  await page.getByTitle('Pause Physics').click();
  await page.getByLabel('Reset lab to initial conditions').click();
  await expect(canvas).toBeVisible();

  await page.getByRole('button', { name: 'Studio' }).click();
  await page.getByRole('button', { name: 'Modules', exact: true }).click();
  await page.getByRole('button', { name: /All Available Catalog/ }).click();
  const install = page.getByLabel('Install lens.velocityVector');
  await expect(install).toBeVisible();
  await install.check();
  await expect(page.getByLabel('Uninstall lens.velocityVector')).toBeChecked();

  await page.getByTitle('Undo Transaction').click();
  await expect(page.getByLabel('Install lens.velocityVector')).not.toBeChecked();
  await page.getByTitle('Redo Transaction').click();
  await expect(page.getByLabel('Uninstall lens.velocityVector')).toBeChecked();
  await page.getByLabel('Uninstall lens.velocityVector').uncheck();
  await expect(page.getByLabel('Install lens.velocityVector')).not.toBeChecked();

  await page.getByRole('button', { name: 'Diagnostics', exact: true }).click();
  await expect(page.getByText(/Projection parity/i)).toBeVisible();
  expect(consoleErrors).toEqual([]);
});

test('live generated world sends actual viewport pixels to the multimodal critic', async ({ page }, testInfo) => {
  test.skip(!process.env.GEMINI_API_KEY, 'Live screenshot critique requires the server-only GEMINI_API_KEY');
  test.setTimeout(6 * 60_000);
  const consoleErrors: string[] = [];
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', error => consoleErrors.push(error.message));
  const startedAt = Date.now();
  await page.goto('/');
  await page.getByRole('button', { name: 'Studio' }).click();
  const input = page.getByLabel('AI Prompt Input');
  await input.fill('Make Fourier transforms intuitive using sound.');
  await page.getByLabel('Submit Prompt to Gemini AI').click();
  await expect(page.getByTestId('prediction-experiment-loop')).toBeVisible({ timeout: 140_000 });
  await expect.poll(async () => page.evaluate(() => {
    const read = (window as typeof window & { __worldmaticaDiagnostics?: () => any }).__worldmaticaDiagnostics;
    return Boolean(read?.()?.intelligenceTrace?.visualCorrectionDecisions?.length);
  }), { timeout: 240_000 }).toBe(true);

  const generatedPixels = await page.locator('canvas').screenshot({ path: testInfo.outputPath('generated-fourier-world.png') });
  expect(generatedPixels.byteLength).toBeGreaterThan(1_000);

  await expect.poll(async () => page.evaluate(async ({ since }) => {
    const events = await fetch('/__api/logs').then(response => response.json());
    return events.some((event: { timestamp: string; event: string; data?: { screenshotBytes?: unknown }; screenshotBytes?: unknown }) =>
      Date.parse(event.timestamp) >= since
      && (event.event === 'visualCritic.completed' || event.event === 'visualCritic.converged')
      && Number(event.data?.screenshotBytes ?? event.screenshotBytes) > 8_000
    );
  }, { since: startedAt }), { timeout: 140_000 }).toBe(true);
  const multimodalEvidence = await page.evaluate(async ({ since }) => {
    const events = await fetch('/__api/logs').then(response => response.json());
    return events.findLast((event: { timestamp: string; event: string; data?: { screenshotBytes?: unknown; screenshotMimeType?: unknown }; screenshotBytes?: unknown }) =>
      Date.parse(event.timestamp) >= since
      && (event.event === 'visualCritic.completed' || event.event === 'visualCritic.converged')
      && Number(event.data?.screenshotBytes ?? event.screenshotBytes) > 8_000
    );
  }, { since: startedAt });
  expect(Number(multimodalEvidence?.data?.screenshotBytes ?? multimodalEvidence?.screenshotBytes)).toBeGreaterThan(8_000);
  expect(multimodalEvidence?.data?.screenshotMimeType).toBe('image/jpeg');
  const diagnostics = await page.evaluate(() => {
    const read = (window as typeof window & { __worldmaticaDiagnostics?: () => any }).__worldmaticaDiagnostics;
    return read?.();
  });
  expect(diagnostics.latestVisualCritic.scores.visualLegibility).toBeGreaterThan(0);
  expect(diagnostics.intelligenceTrace.visualCorrectionDecisions.at(-1)).toMatchObject({
    critiqueShouldRevise: expect.any(Boolean),
    correctionApplied: expect.any(Boolean)
  });
  expect(consoleErrors).toEqual([]);
});

test('six live Gemini benchmark worlds are diverse, multimodally critiqued, and evidence-adaptable', async ({ page }, testInfo) => {
  test.skip(!process.env.GEMINI_API_KEY, 'Live benchmarks require the server-only GEMINI_API_KEY');
  test.setTimeout(22 * 60_000);
  const report: Array<Record<string, unknown>> = [];
  const reportPath = testInfo.outputPath('live-benchmark-report.json');
  const startIndex = Math.max(0, Number(process.env.LIVE_BENCHMARK_START_INDEX ?? 0));
  const endIndex = Math.min(LIVE_BENCHMARKS.length, Number(process.env.LIVE_BENCHMARK_END_INDEX ?? LIVE_BENCHMARKS.length));
  const selectedBenchmarks = LIVE_BENCHMARKS.slice(startIndex, endIndex);
  const fingerprints = new Set<string>();
  const representationSignatures = new Set<string>();
  const representedModes = new Set<string>();
  let primarySpatialWorlds = 0;
  let successfulAdaptations = 0;
  const consoleErrors: string[] = [];
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', error => consoleErrors.push(error.message));

  await page.addInitScript(() => localStorage.clear());

  for (const [offset, prompt] of selectedBenchmarks.entries()) {
    const index = startIndex + offset;
    console.log(`[benchmark ${index + 1}/6] starting: ${prompt}`);
    await page.goto('/');
    await page.getByRole('button', { name: 'Studio' }).click();
    const input = page.getByLabel('AI Prompt Input');
    await input.fill(prompt);
    await page.getByLabel('Submit Prompt to Gemini AI').click();
    await expect(page.getByTestId('prediction-experiment-loop')).toBeVisible({ timeout: 240_000 });
    await expect.poll(async () => page.evaluate(() => {
      const read = (window as typeof window & { __worldmaticaDiagnostics?: () => any }).__worldmaticaDiagnostics;
      const diagnostics = read?.();
      return Boolean(
        diagnostics?.latestVisualCritic
        && diagnostics?.intelligenceTrace?.visualCorrectionDecisions?.length
      );
    }), { timeout: 240_000 }).toBe(true);

    const pixels = await page.locator('canvas').screenshot({
      path: testInfo.outputPath(`benchmark-${index + 1}.png`)
    });
    expect(pixels.byteLength).toBeGreaterThan(1_000);

    const diagnostics = await page.evaluate(() => {
      const read = (window as typeof window & { __worldmaticaDiagnostics?: () => any }).__worldmaticaDiagnostics;
      return read?.();
    });
    const trace = diagnostics.intelligenceTrace;
    const designerStage = trace.stages.find((stage: any) => stage.operation === 'designLearningWorld');
    const compilerStages = trace.stages.filter((stage: any) => stage.operation === 'compileLearningWorld');
    const compilerStage = compilerStages.at(-1);
    const criticStages = trace.stages.filter((stage: any) => stage.operation === 'critiqueRenderedWorld');
    expect(criticStages.length).toBeGreaterThan(0);
    for (const criticStage of criticStages) {
      expect(criticStage.imageInput).toMatchObject({ present: true, mimeType: 'image/jpeg' });
      expect(criticStage.imageInput.encodedBytes).toBeGreaterThan(8_000);
    }
    const intent = designerStage?.output;
    const compilation = compilerStage?.output;
    const successfulStages = trace.stages.filter((stage: any) => stage.status === 'success');
    const roleCallCount = (role: string) => successfulStages.filter((stage: any) => stage.role === role).length;
    const capabilityPlan = compilation?.compiledCapabilities ?? [];
    const primaryMode = intent?.representation?.primaryMode;
    const supportingModes = intent?.representation?.supportingModes ?? [];
    representedModes.add(primaryMode);
    for (const mode of supportingModes) representedModes.add(mode);
    if (primaryMode === 'spatial-3d') primarySpatialWorlds++;
    representationSignatures.add(JSON.stringify({ primaryMode, supportingModes: [...supportingModes].sort() }));
    const compiledCapabilities = Object.values(compilation?.document?.entities ?? {}).flatMap((entity: any) => entity.capabilities ?? []);
    const structuralFingerprint = {
      capabilities: compiledCapabilities.map((capability: any) => capability.type).sort(),
      causalRelationships: compiledCapabilities.flatMap((capability: any) =>
        capability.type === 'simulation.causalModel'
          ? capability.relationships.map((relationship: any) => relationship.type)
          : []
      ).sort(),
      meshShapes: compiledCapabilities.flatMap((capability: any) =>
        capability.type === 'visual.mesh' ? [capability.shape?.type] : []
      ).sort(),
      graphSeriesCounts: compiledCapabilities.flatMap((capability: any) =>
        capability.type === 'visual.graph' ? [capability.series?.length ?? 0] : []
      ).sort(),
      audioHarmonicCounts: compiledCapabilities.flatMap((capability: any) =>
        capability.type === 'audio.oscillatorBank' ? [capability.harmonics?.length ?? 0] : []
      ).sort()
    };
    fingerprints.add(JSON.stringify(structuralFingerprint));

    const benchmarkResult: Record<string, unknown> = {
      prompt,
      experientialThesis: intent?.experientialThesis,
      primaryLearnerManipulables: intent?.manipulables,
      keyObservables: intent?.observables,
      capabilityPlan,
      representation: intent?.representation,
      structuralFingerprint,
      validation: {
        finalStatus: trace.finalStatus,
        failures: trace.validationFailures
      },
      visualCritic: diagnostics.latestVisualCritic,
      visualCorrectionDecision: trace.visualCorrectionDecisions?.at(-1),
      multimodalEvidence: criticStages.map((stage: any) => ({
        role: stage.role,
        requestType: stage.requestType,
        imageInput: stage.imageInput,
        responseReceived: stage.responseReceived,
        latencyMs: stage.latencyMs,
        usage: stage.usage
      })),
      predictionExperimentLoop: compilation?.experimentClosure,
      learnerModelEvidenceAvailable: Object.keys(diagnostics.learnerEpisode ?? {}),
      adaptationCanAlterExperiment: Boolean(intent && compilation?.experimentClosure),
      economics: {
        roleCalls: {
          worldDesigner: roleCallCount('world-designer'),
          compiler: roleCallCount('compiler-assistant'),
          validationRevision: roleCallCount('validation-reviser'),
          visualCritic: roleCallCount('visual-critic'),
          learnerModeler: roleCallCount('learner-modeler'),
          experimentDirector: roleCallCount('experiment-director')
        },
        calls: successfulStages.length,
        latencyMs: trace.stages.reduce((sum: number, stage: any) => sum + (stage.latencyMs ?? 0), 0),
        inputTokens: trace.stages.reduce((sum: number, stage: any) => sum + (stage.usage?.promptTokens ?? 0), 0),
        outputTokens: trace.stages.reduce((sum: number, stage: any) => sum + (stage.usage?.outputTokens ?? 0), 0),
        estimatedCostUsd: trace.stages.reduce((sum: number, stage: any) => sum + (stage.usage?.estimatedCostUsd ?? 0), 0)
      },
      milestones: trace.milestones
    };
    report.push(benchmarkResult);
    await writeFile(reportPath, JSON.stringify(report, null, 2));
    console.log(`[benchmark ${index + 1}/6] generated and critiqued`);

    if (index === 2 || index === 3) {
      const originalTraceId = trace.traceId;
      const prediction = page.getByLabel('Learner prediction');
      await expect(prediction).toBeVisible({ timeout: 15_000 });
      const panelsDoNotOverlap = await page.evaluate(() => {
        const experiment = document.querySelector('[data-testid="prediction-experiment-loop"]')?.getBoundingClientRect();
        const promptDock = document.querySelector('.ai-prompt-bar-container')?.getBoundingClientRect();
        return Boolean(experiment && !promptDock && experiment.bottom <= window.innerHeight - 12);
      });
      expect(panelsDoNotOverlap, 'Authoring chat leaked into or obscured Learn mode').toBe(true);
      await prediction.fill(index === 2
        ? 'Changing frequency only changes loudness; the waveform shape should stay the same.'
        : 'Each organism changes colour because it needs to hide.');
      await page.getByRole('button', { name: 'Lock prediction' }).click({ timeout: 15_000 });
      console.log(`[benchmark ${index + 1}/6] prediction locked`);
      const slider = page.locator('input[type="range"]').first();
      if (await slider.isVisible().catch(() => false)) {
        await slider.evaluate((element: HTMLInputElement) => {
          const next = Number(element.value) + Number(element.step || 1);
          element.value = String(Math.min(Number(element.max), next));
          element.dispatchEvent(new Event('input', { bubbles: true }));
          element.dispatchEvent(new Event('change', { bubbles: true }));
        });
      }
      const pause = page.getByTitle('Pause Physics');
      if (await pause.isVisible().catch(() => false)) await pause.click({ timeout: 15_000 });
      const play = page.getByTitle('Play Physics');
      if (await play.isVisible().catch(() => false)) await play.click({ timeout: 15_000 });
      await page.getByRole('button', { name: /I have evidence|I changed it/ }).click({ timeout: 15_000 });
      const evidence = page.getByLabel('Learner evidence explanation');
      await expect(evidence).toBeVisible({ timeout: 15_000 });
      await evidence.fill(index === 2
        ? 'I heard and saw extra frequency components, but I still think frequency controls only loudness.'
        : 'Survival changed across generations, but I still think each individual intentionally changed its own camouflage.');
      const saveEvidence = page.getByRole('button', { name: 'Save evidence' });
      await expect(saveEvidence).toBeEnabled({ timeout: 15_000 });
      await saveEvidence.click({ timeout: 15_000 });
      const useEvidence = page.getByRole('button', { name: 'Build my next challenge' });
      await expect(useEvidence).toBeEnabled({ timeout: 15_000 });
      await useEvidence.click({ timeout: 15_000 });
      console.log(`[benchmark ${index + 1}/6] evidence submitted`);

      await expect.poll(async () => page.evaluate(() => {
        const events = (window as any).__logger?.getRecentEvents?.() ?? [];
        return events.findLast((event: any) => event.event === 'experimentDirector.decision')?.data;
      }), { timeout: 180_000 }).toMatchObject({ hasRevisedIntent: true });
      const adaptationDecision = await page.evaluate(() => {
        const events = (window as any).__logger?.getRecentEvents?.() ?? [];
        return events.findLast((event: any) => event.event === 'experimentDirector.decision')?.data;
      });
      expect(adaptationDecision.action).not.toBe('none');
      await expect.poll(async () => page.evaluate(({ previousTraceId }) => {
        const read = (window as typeof window & { __worldmaticaDiagnostics?: () => any }).__worldmaticaDiagnostics;
        return read?.().intelligenceTrace?.traceId !== previousTraceId;
      }, { previousTraceId: originalTraceId }), { timeout: 180_000 }).toBe(true);
      successfulAdaptations++;
      benchmarkResult.adaptation = {
        decision: adaptationDecision,
        experimentRegeneratedThroughAtomicPipeline: true
      };
      await writeFile(reportPath, JSON.stringify(report, null, 2));
      console.log(`[benchmark ${index + 1}/6] evidence-driven adaptation completed`);
    }
  }

  if (startIndex === 0 && endIndex === LIVE_BENCHMARKS.length) {
    expect(fingerprints.size, 'Live worlds collapsed into repeated structures').toBeGreaterThanOrEqual(5);
    expect(representationSignatures.size, 'Gemini repeated the same semantic representation mix').toBeGreaterThanOrEqual(5);
    expect(representedModes.size, 'The suite did not exercise a broad representation vocabulary').toBeGreaterThanOrEqual(5);
    expect([...representedModes].filter(mode => mode !== 'spatial-3d').length).toBeGreaterThanOrEqual(4);
    expect(primarySpatialWorlds, 'Spatial 3D was overused as the primary mode').toBeLessThanOrEqual(2);
  }
  const expectedAdaptations = [2, 3].filter(index => index >= startIndex && index < endIndex).length;
  expect(successfulAdaptations).toBe(expectedAdaptations);
  expect(consoleErrors).toEqual([]);
  await writeFile(reportPath, JSON.stringify(report, null, 2));
});
