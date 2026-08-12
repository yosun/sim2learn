// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { GeminiService } from '../core/ai/GeminiService';
import { replaceWorld } from '../core/runtime/WorldRuntime';
import skateboardWorld from '../worlds/skateboard-incline/skateboard.world.json';

describe('P0 End-to-End Integration Trace: "Why can I jump higher on a tiny planet?"', () => {

  it('completes full primary product loop: Prompt → World → Execute → Observe → Modify', async () => {
    const prompt = 'Why can I jump higher on a tiny planet?';
    console.log(`\n======================================================`);
    console.log(`STEP 1: AIPromptBar.submit received prompt: "${prompt}"`);

    // 1. Load initial world runtime (simulating app boot)
    const initialLoad = await replaceWorld(skateboardWorld as any);
    expect(initialLoad.success).toBe(true);
    const initialRuntime = initialLoad.runtime!;
    expect(initialRuntime.document.id).toBe('world.skateboardIncline');
    console.log(`STEP 2: Initial active world: "${initialRuntime.document.name}" (${initialRuntime.document.id})`);

    // 2. Pass prompt to GeminiService.processUserPrompt
    console.log(`STEP 3: Calling GeminiService.processUserPrompt...`);
    const history = [{ role: 'user' as const, content: prompt }];
    const response = await GeminiService.processUserPrompt(history, initialRuntime.document, 'gemini-3.6-flash');

    console.log(`STEP 4: GeminiService returned response type:`, {
      hasText: !!response.text,
      hasWorldDocument: !!response.newWorldDocument,
      hasCommand: !!response.command,
      worldName: response.newWorldDocument?.name
    });

    // 3. Verify World Document was generated
    expect(response.newWorldDocument).toBeDefined();
    const newDoc = response.newWorldDocument!;
    expect(newDoc.schemaVersion).toBe('0.2.0');
    console.log(`STEP 5: Produced Canonical World Document "${newDoc.name}" (${newDoc.id})`);

    // 4. Verify Plan & Resolved Construction Plan
    expect(response.plan).toBeDefined();
    const plan = response.plan!;
    console.log(`STEP 6: Produced WorldPlan with learningGoal: "${plan.learningGoal}"`);
    console.log(`         Plan Entities:`, plan.entities.map((e: any) => `${e.id} (${e.name})`));
    console.log(`         Plan Manipulable Variables:`, plan.manipulableVariables.map((v: any) => `${v.name} (${v.property})`));

    // 5. Verify Concept Parameters exist on metadata
    const manipulableVars = newDoc.metadata?.manipulableVariables as any[];
    expect(manipulableVars).toBeDefined();
    expect(manipulableVars.length).toBeGreaterThan(0);
    const gravityVar = manipulableVars.find((v: any) => v.property === 'gravityScale' || v.id.includes('gravity'));
    expect(gravityVar).toBeDefined();
    expect(gravityVar.name).toBe('Surface Gravity');
    console.log(`STEP 7: Generated concept parameters reach NotebookUI metadata:`, manipulableVars.map(v => v.name));

    // 6. Atomically load candidate world document into WorldRuntime
    console.log(`STEP 8: Atomically loading generated world document via replaceWorld...`);
    const loadResult = await replaceWorld(newDoc);
    expect(loadResult.success).toBe(true);
    const newRuntime = loadResult.runtime!;
    expect(newRuntime).toBeDefined();
    expect(Object.keys(newRuntime.document.entities).length).toBeGreaterThan(0);
    console.log(`STEP 9: WorldRuntime successfully instantiated with ${Object.keys(newRuntime.document.entities).length} active entities.`);

    // 7. Verify Renderer / Projection Parity
    const parity = newRuntime.validateProjectionParity();
    expect(parity.valid).toBe(true);
    console.log(`STEP 10: Renderer projection parity check passed (100% projection valid).`);

    // 8. Execute simulation & observe jump mechanics
    console.log(`STEP 11: Stepping physics for 60 ticks...`);
    newRuntime.start();
    for (let i = 0; i < 60; i++) {
      if (newRuntime.physics) {
        newRuntime.physics.step(1 / 60);
      }
    }

    const jumperState = newRuntime.physics?.getPhysicsState ? newRuntime.physics.getPhysicsState('jumper-1') : undefined;
    const jumperPos = jumperState?.position || [0, 0, 0];
    console.log(`STEP 12: Observed Jumper 3D position after 60 ticks under low gravity (${gravityVar.initialValue} m/s²): Y = ${jumperPos[1].toFixed(2)}m`);
    expect(jumperPos[1]).toBeGreaterThan(0.5); // Jumper trajectory rose significantly under low gravity!

    // 9. Modify Parameter (Concept Slider Drag)
    console.log(`STEP 13: Simulating user dragging Surface Gravity slider from ${gravityVar.initialValue} m/s² to 20.0 m/s² (High Gravity)...`);
    gravityVar.initialValue = 20.0;
    if (newRuntime.document.regimeConfig) {
      (newRuntime.document.regimeConfig as any).gravity = [0, -20.0, 0];
    }
    if (newRuntime.physics && (newRuntime.physics as any).world) {
      (newRuntime.physics as any).world.gravity = { x: 0, y: -20.0, z: 0 };
    }

    // Step physics under high gravity
    newRuntime.physics?.reset();
    newRuntime.physics?.reconcile(newRuntime.document);
    for (let i = 0; i < 60; i++) {
      if (newRuntime.physics) {
        newRuntime.physics.step(1 / 60);
      }
    }

    const highGravJumperState = newRuntime.physics?.getPhysicsState ? newRuntime.physics.getPhysicsState('jumper-1') : undefined;
    const highGravPos = highGravJumperState?.position || [0, 0, 0];
    console.log(`STEP 14: Observed Jumper 3D position under high gravity (20.0 m/s²): Y = ${highGravPos[1].toFixed(2)}m`);

    // Changing the gravity variable visibly alters jump behavior!
    expect(highGravPos[1]).toBeLessThan(jumperPos[1]);
    console.log(`SUCCESS: Primary Worldmatica product loop fully verified! Low gravity jump height (${jumperPos[1].toFixed(2)}m) > High gravity jump height (${highGravPos[1].toFixed(2)}m).`);

    newRuntime.stop();
  });

});
