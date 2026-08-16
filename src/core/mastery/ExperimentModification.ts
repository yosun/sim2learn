import { CanonicalWorldDocument } from '../document/schema';
import { GeminiService } from '../ai/GeminiService';
import { GenerativePipeline } from '../ai/GenerativePipeline';
import { ExperimentDesigner } from '../ai/ExperimentDesigner';
import { WorldRuntime } from '../runtime/WorldRuntime';
import { logger } from '../logging/Logger';
import {
  ActiveExperimentContext,
  ExperimentModificationIntent,
  FollowUpProvenance,
  IntentClassificationResult,
  IntentClassificationResultSchema
} from './modificationSchema';
import {
  ExplanatoryExperiment,
  ExplanatoryExperimentSchema,
  ExplanatoryGenerationContext
} from './schema';
import {
  ModelIntentNormalizationResult,
  normalizeModelModificationIntent
} from './modelIntentNormalization';

export * from './modificationSchema';
export * from './modelIntentNormalization';

const EXPERIMENT_INTENT_MODEL = 'gemini-3.7-flash';

export class ExperimentIntentClassifier {
  /**
   * Primary entry point: infers ExperimentModificationIntent or identifies ambiguity
   * using Gemini Flash in online mode, falling back to structured semantic parsing offline.
   */
  public static async classify(
    prompt: string,
    context: ExplanatoryGenerationContext,
    activeContext: ActiveExperimentContext,
    apiKey?: string
  ): Promise<IntentClassificationResult> {
    let invalidModelResult: Extract<ModelIntentNormalizationResult, { status: 'invalid' }> | undefined;

    if (apiKey) {
      try {
        const result = await this.classifyWithGemini(prompt, context, activeContext, apiKey);
        if (result.status === 'accepted' || result.status === 'normalized') {
          logger.info('ai', result.status === 'accepted' ? 'llm.accepted' : 'llm.normalized', {
            model: EXPERIMENT_INTENT_MODEL,
            prompt,
            intentType: result.classification.intent?.type,
            needsClarification: Boolean(result.classification.needsClarification),
            confidence: result.classification.confidence,
            reasoning: result.classification.reasoning,
            intent: result.classification.intent,
            clarification: result.classification.needsClarification,
            provenance: result.classification.provenance,
            normalizationNotes: result.normalizationNotes
          });
          return result.classification;
        }
        invalidModelResult = result;
        logger.warn('ai', 'llm.invalid', {
          model: EXPERIMENT_INTENT_MODEL,
          prompt,
          invalidReasons: result.invalidReasons,
          normalizationNotes: result.normalizationNotes,
          modelConfidence: result.modelConfidence,
          modelReasoning: result.modelReasoning
        });
      } catch (error) {
        invalidModelResult = {
          status: 'invalid',
          invalidReasons: [error instanceof Error ? error.message : String(error)],
          normalizationNotes: []
        };
        logger.warn('ai', 'llm.invalid', {
          model: EXPERIMENT_INTENT_MODEL,
          prompt,
          invalidReasons: invalidModelResult.invalidReasons,
          normalizationNotes: []
        });
      }
    }

    const fallback = this.classifySemanticFallback(prompt, context, activeContext);
    const fallbackReason = apiKey ? 'llm-invalid' : 'api-key-unavailable';
    const classification = IntentClassificationResultSchema.parse({
      ...fallback,
      provenance: {
        source: 'fallback',
        ...(apiKey ? { model: EXPERIMENT_INTENT_MODEL } : {}),
        disposition: apiKey ? 'invalid' : 'api-unavailable',
        normalizationNotes: invalidModelResult?.normalizationNotes ?? [],
        invalidReasons: invalidModelResult?.invalidReasons ?? [],
        ...(invalidModelResult?.modelConfidence !== undefined
          ? { modelConfidence: invalidModelResult.modelConfidence }
          : {}),
        ...(invalidModelResult?.modelReasoning
          ? { modelReasoning: invalidModelResult.modelReasoning }
          : {})
      }
    });
    logger.info('ai', 'fallback.used', {
      model: apiKey ? EXPERIMENT_INTENT_MODEL : undefined,
      prompt,
      reason: fallbackReason,
      intentType: classification.intent?.type,
      needsClarification: Boolean(classification.needsClarification),
      confidence: classification.confidence,
      invalidReasons: invalidModelResult?.invalidReasons ?? []
    });
    return classification;
  }

  private static async classifyWithGemini(
    prompt: string,
    context: ExplanatoryGenerationContext,
    activeContext: ActiveExperimentContext,
    apiKey: string
  ): Promise<ModelIntentNormalizationResult> {
    const modelName = EXPERIMENT_INTENT_MODEL;
    const variantsDesc = activeContext.variants?.map(v => `${v.name} (${v.id})`).join(', ') ?? 'variants in scene';
    const systemPrompt = `You are the Experiment Modification Intent Classifier for Worldmatica, an interactive physics educational engine.
Your task is to classify learner follow-up requests during experiment exploration into a structured ExperimentModificationIntent, OR detect ambiguity.

ACTIVE EXPERIMENT CONTEXT:
- Learning Objective: ${context.learningObjective}
- Current Explanatory Goal: ${activeContext.explanatoryGoal ?? 'Compare physical behaviors'}
- Active Strategy: ${activeContext.strategy ?? 'controlled_comparison'}
- Independent Variable: ${activeContext.activeIndependentVariable ?? 'not specified'}
- Controlled Variables: ${activeContext.controlledVariables?.join(', ') ?? 'environment'}
- Active Variants: ${variantsDesc}
- Current Presentation Layout: ${activeContext.presentationState.layout}
- Recent Actions: ${activeContext.recentLearnerActions?.join(', ') ?? 'none'}

INTENT SCHEMA:
\`\`\`json
{
  "confidence": 0.0 to 1.0,
  "reasoning": "string",
  "intent": { ... } // One of: parameter_change, presentation_change, contrast_change, comparison_request, explanatory_question
  "needsClarification": {
    "question": "string",
    "options": [
      { "id": "opt-1", "label": "string", "intent": { ... } }
    ],
    "ambiguityReason": "string"
  }
}
\`\`\`
Rules:
1. If the request is contextually ambiguous (e.g. "make them farther apart" without specifying visual spatial layout vs physical initial condition separation), return needsClarification with clear options. Do not guess.
2. Parameter changes (e.g. changing gravity or speed) are "parameter_change".
3. Visual spatial / viewport layout adjustments (e.g. side-by-side or separate observation lanes without changing physics) are "presentation_change".
4. Amplifying the difference between existing comparison variants while preserving controlled variables is "contrast_change".
5. New physics questions, hypotheses, or invariance claims (e.g. "Why does mass not matter?") are "explanatory_question".`;

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`;
    const payload = {
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: `Learner request: "${prompt}"` }] }],
      generationConfig: { temperature: 0.1 }
    };

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      return {
        status: 'invalid',
        invalidReasons: [`Gemini request failed with HTTP ${res.status}`],
        normalizationNotes: []
      };
    }

    const data = await res.json();
    const textResult = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!textResult) {
      return {
        status: 'invalid',
        invalidReasons: ['Gemini response did not contain text content'],
        normalizationNotes: []
      };
    }

    const jsonMatch = textResult.match(/```json\s*([\s\S]*?)```/i) || textResult.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return {
        status: 'invalid',
        invalidReasons: ['Gemini response did not contain a JSON object'],
        normalizationNotes: []
      };
    }

    try {
      const parsed = JSON.parse(typeof jsonMatch[0] === 'string' && jsonMatch[0].startsWith('```') ? jsonMatch[1] : jsonMatch[0]);
      return normalizeModelModificationIntent(parsed, {
        learnerPrompt: prompt,
        activeContext,
        model: modelName
      });
    } catch (error) {
      return {
        status: 'invalid',
        invalidReasons: [`Gemini JSON parse failed: ${error instanceof Error ? error.message : String(error)}`],
        normalizationNotes: []
      };
    }
  }

  /**
   * Deterministic semantic fallback classifier (used when offline or as test baseline).
   */
  public static classifySemanticFallback(
    prompt: string,
    _context: ExplanatoryGenerationContext,
    activeContext: ActiveExperimentContext
  ): IntentClassificationResult {
    const lower = prompt.toLowerCase().trim();

    // 1. Contextual Ambiguity Check: "make them farther apart", "separate them further", etc.
    const isAmbiguousApart = (
      /(?:make|move|put|spread)\s+them\s+(?:farther|further|more)\s+apart/i.test(lower) ||
      /^(?:can\s+you\s+)?separate\s+them(?:\s+more|\s+further)?\??$/i.test(lower) ||
      /^(?:make\s+them\s+farther\s+apart|farther\s+apart|separate\s+them)\??$/i.test(lower)
    );
    const mentionsVisualExplicitly = lower.includes('visual') || lower.includes('screen') || lower.includes('lane') || lower.includes('view') || lower.includes('watch both') || lower.includes('side by side');
    const mentionsPhysicsExplicitly = lower.includes('speed') || lower.includes('velocity') || lower.includes('mass') || lower.includes('height') || lower.includes('initial') || lower.includes('condition');

    if (isAmbiguousApart && !mentionsVisualExplicitly && !mentionsPhysicsExplicitly) {
      return {
        confidence: 0.5,
        reasoning: 'The phrase "farther apart" is contextually ambiguous: it could mean separating visual observation lanes or increasing the parameter difference between variants.',
        needsClarification: {
          question: 'Do you mean move the two experiments farther apart visually, or make their starting conditions more different?',
          options: [
            {
              id: 'visual-presentation',
              label: 'Move them farther apart visually (presentation)',
              intent: {
                type: 'presentation_change',
                layout: 'side_by_side',
                visualSeparationMeters: 4.0
              }
            },
            {
              id: 'physical-contrast',
              label: 'Make their starting conditions more different (contrast)',
              intent: {
                type: 'contrast_change',
                magnitude: 'strong'
              }
            }
          ],
          ambiguityReason: 'Requested separation could apply to spatial rendering or experimental variable spread.'
        }
      };
    }

    // 2. Presentation Change (visual/layout transformation without physics change)
    // Matches: "side by side", "separate these so I can watch both at once", "split view", etc.
    const isSideBySide = lower.includes('side by side') || lower.includes('side-by-side') ||
      lower.includes('watch both at once') || lower.includes('separate these so i can watch') ||
      lower.includes('separate lanes') || lower.includes('split view') ||
      (lower.includes('separate') && mentionsVisualExplicitly);

    if (isSideBySide) {
      return {
        confidence: 0.95,
        reasoning: 'Learner requested a presentation layout change to view variants side by side without altering the physical model.',
        intent: {
          type: 'presentation_change',
          layout: 'side_by_side',
          visualSeparationMeters: 3.5
        }
      };
    }

    // 3. Contrast Change (amplifying independent variable difference while keeping controls)
    // Matches: "make the difference more obvious", "spread the launch velocities apart so it's clearer", "exaggerate the difference", etc.
    const isContrastRequest = lower.includes('difference more obvious') ||
      lower.includes('more obvious') ||
      lower.includes('exaggerate the difference') ||
      lower.includes('more pronounced') ||
      lower.includes('spread the launch velocities apart') ||
      lower.includes('spread the velocities') ||
      lower.includes('wider difference') ||
      (lower.includes('farther apart') && mentionsPhysicsExplicitly);

    if (isContrastRequest) {
      const isExtreme = lower.includes('extreme') || lower.includes('way more') || lower.includes('much more');
      return {
        confidence: 0.92,
        reasoning: 'Learner requested increasing the contrast of the active independent variable to make the physical difference visually evident.',
        intent: {
          type: 'contrast_change',
          target: activeContext.activeIndependentVariable,
          magnitude: isExtreme ? 'extreme' : 'strong'
        }
      };
    }

    // 4. Parameter Change (mutating specific parameters on active world)
    // Matches: "What if gravity were stronger?", "Turn gravity way up", "Make gravity 20", "Reduce speed", etc.
    const isGravity = lower.includes('gravity') || lower.includes('gravitational') || lower.includes('heavier planet');
    const isVelocity = lower.includes('speed') || lower.includes('velocity') || lower.includes('launch faster') || lower.includes('slower');
    const isMass = lower.includes('mass') || lower.includes('weight') || lower.includes('heavier object');

    const isExplanatoryQuestion = lower.startsWith('why') || lower.startsWith('how') ||
      lower.includes('why does') || lower.includes('why do') || lower.includes('why is') ||
      lower.includes('does changing') || lower.includes('not matter') || lower.includes('doesn\'t matter');

    if (isGravity && !isExplanatoryQuestion) {
      const isDecrease = lower.includes('weaker') || lower.includes('way down') || lower.includes('lower') || lower.includes('decrease') || lower.includes('less gravity') || lower.includes('zero gravity');
      const numberMatch = lower.match(/\b(?:to|=)\s*([0-9]+(?:\.[0-9]+)?)\b/);

      return {
        confidence: 0.95,
        reasoning: 'Learner asked to modify the environmental gravity parameter.',
        intent: {
          type: 'parameter_change',
          target: 'gravity',
          operation: numberMatch ? 'set' : isDecrease ? 'decrease' : 'increase',
          value: numberMatch ? Number(numberMatch[1]) : undefined,
          magnitude: lower.includes('way') || lower.includes('extreme') ? 'extreme' : 'moderate'
        }
      };
    }

    if (isVelocity && !isExplanatoryQuestion && !isContrastRequest) {
      const isDecrease = lower.includes('slower') || lower.includes('lower') || lower.includes('decrease');
      return {
        confidence: 0.90,
        reasoning: 'Learner asked to adjust launch velocity parameter.',
        intent: {
          type: 'parameter_change',
          target: 'velocity',
          operation: isDecrease ? 'decrease' : 'increase',
          magnitude: lower.includes('way') ? 'extreme' : 'moderate'
        }
      };
    }

    // 5. Explanatory Question (scientific inquiry / hypothesis -> ExplanatoryNeed)
    // Matches: "Why does mass not matter?", "Does changing the weight change how fast they drop?", "Why do they land at the same time?"
    if (isExplanatoryQuestion || lower.includes('matter') || lower.includes('conserv') || lower.includes('orbit') || lower.includes('chaos')) {
      return {
        confidence: 0.94,
        reasoning: 'Learner posed a scientific question or invariance claim requiring an explanatory investigation.',
        intent: {
          type: 'explanatory_question',
          claimOrQuestion: prompt.trim(),
          targetVariable: isMass ? 'mass' : isGravity ? 'gravity' : undefined
        }
      };
    }

    // General fallback: treat as explanatory inquiry
    return {
      confidence: 0.80,
      reasoning: 'General inquiry directed to the explanatory generation pipeline.',
      intent: {
        type: 'explanatory_question',
        claimOrQuestion: prompt.trim()
      }
    };
  }
}

export class ExperimentModifier {
  /**
   * Deterministically applies an ExperimentModificationIntent against the active experiment and runtime.
   */
  public static async apply(
    intent: ExperimentModificationIntent,
    context: ExplanatoryGenerationContext,
    activeContext: ActiveExperimentContext,
    runtime: WorldRuntime,
    generateWorld: (prompt: string) => Promise<{
      success: boolean;
      document?: CanonicalWorldDocument;
      plan?: any;
      errors?: string[];
      userFacingSummary?: string;
    }> = prompt => GenerativePipeline.generateWorld(prompt, GeminiService.getConfiguredApiKey())
  ): Promise<{
    success: boolean;
    operation: string;
    affectedState: FollowUpProvenance['affectedState'];
    responseText: string;
    replacementDocument?: CanonicalWorldDocument;
    replacementExperiment?: ExplanatoryExperiment;
  }> {
    switch (intent.type) {
      case 'parameter_change':
        return this.applyParameterChange(intent, runtime);

      case 'presentation_change':
        return this.applyPresentationChange(intent, activeContext, runtime);

      case 'contrast_change':
        return this.applyContrastChange(intent, activeContext, runtime);

      case 'explanatory_question':
      case 'comparison_request':
        return this.applyExplanatoryInquiry(intent, context, activeContext, generateWorld);
    }
  }

  private static applyParameterChange(
    intent: Extract<ExperimentModificationIntent, { type: 'parameter_change' }>,
    runtime: WorldRuntime
  ) {
    const doc = structuredClone(runtime.document);
    const normalizedTarget = (intent.target || '').toLowerCase().trim();

    // 1. World-level parameter targets (e.g. gravity)
    if (normalizedTarget === 'gravity' || normalizedTarget === 'world.gravity') {
      const mechanicsConfig = doc.regimeConfig?.type === 'macroscopic.mechanics' ? doc.regimeConfig : undefined;
      const currentGravityY = mechanicsConfig?.gravity?.[1] ?? -9.81;
      let newGravityY: number;

      if (intent.operation === 'set' && intent.value !== undefined) {
        newGravityY = -Math.abs(intent.value);
      } else if (intent.operation === 'scale' && intent.scaleFactor !== undefined) {
        newGravityY = currentGravityY * intent.scaleFactor;
      } else if (intent.operation === 'increase') {
        const factor = intent.magnitude === 'extreme' ? 3.0 : 2.0;
        newGravityY = currentGravityY * factor;
      } else if (intent.operation === 'decrease') {
        const factor = intent.magnitude === 'extreme' ? 0.2 : 0.5;
        newGravityY = currentGravityY * factor;
      } else if (intent.operation === 'invert') {
        newGravityY = -currentGravityY;
      } else {
        newGravityY = -19.62;
      }

      const rounded = Number(newGravityY.toFixed(2));
      if (!doc.regimeConfig || doc.regimeConfig.type !== 'macroscopic.mechanics') {
        doc.regimeConfig = {
          type: 'macroscopic.mechanics',
          gravity: [0, rounded, 0],
          defaultFrictionCoefficient: 0.2,
          airResistanceCoefficient: 0,
          defaultRestitution: 0.15
        };
      } else {
        doc.regimeConfig.gravity = [0, rounded, 0];
      }

      runtime.document.regimeConfig = doc.regimeConfig;
      if (runtime.physics) {
        runtime.physics.reconcile(runtime.document);
      }

      return {
        success: true,
        operation: 'parameter.mutate',
        affectedState: {
          parameters: { 'world.gravity.y': rounded, gravityMagnitude: Math.abs(rounded) },
          worldDocumentId: runtime.document.id
        },
        responseText: `Gravity adjusted to ${Math.abs(rounded)} m/s². The simulation physics will reflect this immediately.`
      };
    }

    const dynamicEntities = Object.values(runtime.document.entities).filter(
      entity => entity.capabilities.some(capability => capability.type === 'physics.rigidBody' && !capability.isStatic)
    );
    const targetEntities = intent.targetEntityId
      ? Object.values(runtime.document.entities).filter(entity => entity.id === intent.targetEntityId)
      : dynamicEntities;

    if (intent.targetEntityId && targetEntities.length === 0) {
      throw new Error(`The requested experiment variant '${intent.targetEntityId}' is not present in the active world.`);
    }

    if (targetEntities.length === 0) {
      throw new Error('The active world has no target entities to modify.');
    }

    const affectedParams: Record<string, unknown> = {};
    let matchedCapabilityAny = false;

    // Check declared metadata manipulable variables
    const manipulableVars = (runtime.document.metadata?.manipulableVariables as Array<{
      id: string;
      name?: string;
      property?: string;
      entityId?: string;
    }>) || [];

    for (const entity of targetEntities) {
      const entityDeclaredBinding = manipulableVars.find(v =>
        (v.entityId === entity.id || !v.entityId) &&
        (v.id.toLowerCase() === normalizedTarget || (v.property && v.property.toLowerCase() === normalizedTarget) || (v.name && v.name.toLowerCase() === normalizedTarget))
      );

      let entityMatched = false;

      const rigidBody = entity.capabilities.find(c => c.type === 'physics.rigidBody') as any;
      const spring = entity.capabilities.find(c => c.type === 'physics.spring') as any;
      const collider = entity.capabilities.find(c => c.type === 'physics.collider') as any;
      const thruster = entity.capabilities.find(c => c.type === 'physics.thruster') as any;

      // Mass target
      if (['mass', 'masskg', 'weight'].includes(normalizedTarget) || entityDeclaredBinding?.property === 'massKg') {
        if (rigidBody) {
          const currentMass = rigidBody.massKg ?? 1;
          const nextMass = intent.operation === 'set' && intent.value !== undefined
            ? intent.value
            : intent.operation === 'scale' && intent.scaleFactor !== undefined
              ? currentMass * intent.scaleFactor
              : intent.operation === 'increase'
                ? currentMass * (intent.magnitude === 'extreme' ? 3 : 1.5)
                : currentMass * (intent.magnitude === 'extreme' ? 0.2 : 0.6);
          if (!Number.isFinite(nextMass) || nextMass <= 0) {
            throw new Error(`Mass change for '${entity.id}' must produce a positive finite value.`);
          }
          rigidBody.massKg = Number(nextMass.toFixed(3));
          affectedParams[`${entity.id}.massKg`] = rigidBody.massKg;
          entityMatched = true;
        }
      }
      // Velocity / Speed target
      else if (['velocity', 'speed', 'initial_velocity', 'linear_velocity', 'vx', 'vy', 'vz'].includes(normalizedTarget) || entityDeclaredBinding?.property === 'linearVelocity') {
        if (rigidBody) {
          const velocity = rigidBody.linearVelocity ?? [0, 0, 0];
          const speed = Math.hypot(velocity[0], velocity[1], velocity[2]);
          let nextVel: [number, number, number];

          if (intent.operation === 'set' && intent.value !== undefined) {
            if (speed > 1e-5) {
              const unit = [velocity[0] / speed, velocity[1] / speed, velocity[2] / speed];
              nextVel = [
                Number((unit[0] * intent.value).toFixed(3)),
                Number((unit[1] * intent.value).toFixed(3)),
                Number((unit[2] * intent.value).toFixed(3))
              ];
            } else {
              nextVel = [Number(intent.value.toFixed(3)), 0, 0];
            }
          } else if (intent.operation === 'scale' && intent.scaleFactor !== undefined) {
            nextVel = [
              Number((velocity[0] * intent.scaleFactor).toFixed(3)),
              Number((velocity[1] * intent.scaleFactor).toFixed(3)),
              Number((velocity[2] * intent.scaleFactor).toFixed(3))
            ];
          } else if (intent.operation === 'increase') {
            const factor = intent.magnitude === 'extreme' ? 2.5 : 1.5;
            nextVel = [
              Number((velocity[0] * factor).toFixed(3)),
              Number((velocity[1] * factor).toFixed(3)),
              Number((velocity[2] * factor).toFixed(3))
            ];
          } else if (intent.operation === 'invert') {
            nextVel = [-velocity[0], -velocity[1], -velocity[2]];
          } else {
            const factor = intent.magnitude === 'extreme' ? 0.3 : 0.6;
            nextVel = [
              Number((velocity[0] * factor).toFixed(3)),
              Number((velocity[1] * factor).toFixed(3)),
              Number((velocity[2] * factor).toFixed(3))
            ];
          }
          rigidBody.linearVelocity = nextVel;
          affectedParams[`${entity.id}.velocity`] = nextVel;
          entityMatched = true;
        }
      }
      // Position / Initial Position target
      else if (['initial_position', 'position', 'x', 'y', 'z', 'height'].includes(normalizedTarget) || entityDeclaredBinding?.property === 'position') {
        const separationMeters = intent.operation === 'set' && intent.value !== undefined
          ? Math.abs(intent.value)
          : intent.operation === 'scale' && intent.scaleFactor !== undefined
            ? Math.max(intent.scaleFactor, 0.1) * 2
            : intent.operation === 'decrease'
              ? 1
              : intent.magnitude === 'extreme' ? 6 : 3;
        const current = entity.transform?.position ?? [0, 0, 0];
        const offset = (targetEntities.indexOf(entity) - (targetEntities.length - 1) / 2) * separationMeters;
        entity.transform = {
          ...entity.transform,
          position: [current[0], current[1], Number(offset.toFixed(3))]
        };
        affectedParams[`${entity.id}.position`] = entity.transform.position;
        entityMatched = true;
      }
      // Spring parameters (stiffness, damping, rest_length, length)
      else if (['stiffness', 'k', 'damping', 'rest_length', 'restlength', 'length'].includes(normalizedTarget) || (spring && Boolean(entityDeclaredBinding?.property && entityDeclaredBinding.property in spring))) {
        if (spring) {
          if (['stiffness', 'k'].includes(normalizedTarget)) {
            const currentK = spring.stiffness ?? 50;
            const nextK = intent.operation === 'set' && intent.value !== undefined
              ? intent.value
              : intent.operation === 'scale' && intent.scaleFactor !== undefined
                ? currentK * intent.scaleFactor
                : intent.operation === 'increase'
                  ? currentK * (intent.magnitude === 'extreme' ? 3.0 : 1.5)
                  : currentK * (intent.magnitude === 'extreme' ? 0.3 : 0.6);
            spring.stiffness = Number(nextK.toFixed(2));
            affectedParams[`${entity.id}.spring.stiffness`] = spring.stiffness;
            entityMatched = true;
          } else if (normalizedTarget === 'damping') {
            const currentD = spring.damping ?? 1;
            const nextD = intent.operation === 'set' && intent.value !== undefined ? intent.value : currentD * 2;
            spring.damping = Number(nextD.toFixed(2));
            affectedParams[`${entity.id}.spring.damping`] = spring.damping;
            entityMatched = true;
          } else if (['rest_length', 'restlength', 'length'].includes(normalizedTarget)) {
            const currentL = spring.restLengthMeters ?? 2;
            const nextL = intent.operation === 'set' && intent.value !== undefined ? intent.value : currentL * 1.5;
            spring.restLengthMeters = Number(nextL.toFixed(2));
            affectedParams[`${entity.id}.spring.restLength`] = spring.restLengthMeters;
            entityMatched = true;
          }
        }
      }
      // Collider parameters (restitution, friction, bounciness)
      else if (['restitution', 'bounciness', 'elasticity', 'friction'].includes(normalizedTarget)) {
        if (collider) {
          if (['restitution', 'bounciness', 'elasticity'].includes(normalizedTarget)) {
            const nextE = intent.operation === 'set' && intent.value !== undefined
              ? intent.value
              : intent.operation === 'increase' ? 1.0 : 0.0;
            collider.restitution = Math.max(0, Math.min(1, Number(nextE.toFixed(2))));
            affectedParams[`${entity.id}.collider.restitution`] = collider.restitution;
            entityMatched = true;
          } else if (normalizedTarget === 'friction') {
            const nextF = intent.operation === 'set' && intent.value !== undefined
              ? intent.value
              : intent.operation === 'increase' ? 0.8 : 0.05;
            collider.friction = Math.max(0, Number(nextF.toFixed(2)));
            affectedParams[`${entity.id}.collider.friction`] = collider.friction;
            entityMatched = true;
          }
        }
      }
      // Thruster parameters (force, thrust)
      else if (['force', 'thrust', 'forcemagnitude', 'forcemagnituden'].includes(normalizedTarget)) {
        if (thruster) {
          const currentF = thruster.forceMagnitudeN ?? 10;
          const nextF = intent.operation === 'set' && intent.value !== undefined
            ? intent.value
            : intent.operation === 'scale' && intent.scaleFactor !== undefined
              ? currentF * intent.scaleFactor
              : intent.operation === 'increase' ? currentF * 2 : currentF * 0.5;
          thruster.forceMagnitudeN = Number(nextF.toFixed(2));
          affectedParams[`${entity.id}.thruster.force`] = thruster.forceMagnitudeN;
          entityMatched = true;
        }
      }
      // Fluid density / custom physics params (Archimedes / ForceField)
      else if (['fluid_density', 'fluiddensity', 'density', 'displaced_volume', 'displacedvolume', 'charge'].includes(normalizedTarget)) {
        const paramKey = normalizedTarget.includes('density')
          ? 'fluidDensity'
          : normalizedTarget.includes('volume')
            ? 'displacedVolume'
            : normalizedTarget;
        const nextVal = intent.operation === 'set' && intent.value !== undefined
          ? intent.value
          : intent.operation === 'scale' && intent.scaleFactor !== undefined
            ? intent.scaleFactor * 1000
            : intent.operation === 'increase' ? 1500 : 700;

        if ((runtime.physics as any)?.setEntityCustomParam) {
          (runtime.physics as any).setEntityCustomParam(entity.id, paramKey, nextVal);
        }
        if (!runtime.document.metadata) runtime.document.metadata = {};
        if (!runtime.document.metadata.customParameters) runtime.document.metadata.customParameters = {};
        (runtime.document.metadata.customParameters as any)[`${entity.id}.${paramKey}`] = nextVal;
        affectedParams[`${entity.id}.${paramKey}`] = nextVal;
        entityMatched = true;
      }

      if (entityMatched) {
        matchedCapabilityAny = true;
      }
    }

    if (!matchedCapabilityAny) {
      const entitySummary = targetEntities.map(e => `${e.id} [${e.capabilities.map(c => c.type).join(', ')}]`).join('; ');
      throw new Error(
        `Cannot apply parameter change: '${intent.target}' does not match any capability or parameter metadata on target entities (${entitySummary}).`
      );
    }

    if (runtime.physics) {
      runtime.physics.reconcile(runtime.document);
    }

    return {
      success: true,
      operation: 'parameter.mutate',
      affectedState: {
        parameters: affectedParams,
        worldDocumentId: runtime.document.id
      },
      responseText: `Updated '${intent.target}' for ${targetEntities.length} ${targetEntities.length === 1 ? 'entity' : 'entities'}.`
    };
  }

  private static applyPresentationChange(
    intent: Extract<ExperimentModificationIntent, { type: 'presentation_change' }>,
    _activeContext: ActiveExperimentContext,
    runtime: WorldRuntime
  ) {
    const sep = intent.visualSeparationMeters ?? 3.5;
    const dynamicEntities = Object.values(runtime.document.entities).filter(
      entity => entity.capabilities.some(capability => capability.type === 'physics.rigidBody' && !capability.isStatic)
    );
    const presentedEntities = intent.targetEntityIds?.length
      ? dynamicEntities.filter(entity => intent.targetEntityIds?.includes(entity.id))
      : dynamicEntities;

    const offsets: Record<string, [number, number, number]> = {};
    presentedEntities.forEach((entity, index) => {
      const zOffset = (index - (presentedEntities.length - 1) / 2) * sep;
      offsets[entity.id] = [0, 0, Number(zOffset.toFixed(2))];
    });

    if (!runtime.document.metadata) {
      runtime.document.metadata = {};
    }
    runtime.document.metadata.presentationLayout = {
      layout: intent.layout,
      offsets
    };

    return {
      success: true,
      operation: 'presentation.reposition',
      affectedState: {
        visualLayout: intent.layout,
        parameters: { visualOffsets: offsets },
        worldDocumentId: runtime.document.id
      },
      responseText: `Arranged entities side-by-side along separate visual lanes (${sep}m separation). Physics coordinates and equations remain strictly invariant.`
    };
  }

  private static applyContrastChange(
    intent: Extract<ExperimentModificationIntent, { type: 'contrast_change' }>,
    activeContext: ActiveExperimentContext,
    runtime: WorldRuntime
  ) {
    const dynamicEntities = Object.values(runtime.document.entities).filter(
      e => e.capabilities.some(c => c.type === 'physics.rigidBody' && !(c as any).isStatic)
    );
    if (dynamicEntities.length === 0) {
      throw new Error('The active world has no dynamic entities to amplify contrast across.');
    }

    const factor = intent.magnitude === 'extreme' ? 3.0 : 2.0;
    const affectedParams: Record<string, unknown> = {};

    const rawTarget = (intent.target || activeContext.activeIndependentVariable || '').toLowerCase().trim();

    // 1. Mass contrast
    if (rawTarget.includes('mass') || rawTarget.includes('weight')) {
      dynamicEntities.forEach((entity, index) => {
        const rb = entity.capabilities.find(c => c.type === 'physics.rigidBody') as any;
        if (rb) {
          const baseMass = rb.massKg ?? 1.0;
          const newMass = index === 0 ? baseMass : baseMass * (1 + (index + 1) * 2.0 * factor);
          rb.massKg = Number(newMass.toFixed(3));
          affectedParams[`${entity.id}.massKg`] = rb.massKg;
        }
      });
    }
    // 2. Velocity / Speed contrast
    else if (rawTarget.includes('speed') || rawTarget.includes('velocity') || rawTarget.includes('horizontal_speed')) {
      dynamicEntities.forEach((entity, index) => {
        const rb = entity.capabilities.find(c => c.type === 'physics.rigidBody') as any;
        if (rb) {
          const currentVel = rb.linearVelocity ?? [2.0, 0, 0];
          const speed = Math.hypot(currentVel[0], currentVel[1], currentVel[2]);
          const baseSpeed = Math.max(speed, 1.0);
          const amplifiedSpeed = index === 0 ? baseSpeed : baseSpeed * (1 + (index + 1) * 1.5 * factor);

          if (speed > 1e-4) {
            const unit = [currentVel[0] / speed, currentVel[1] / speed, currentVel[2] / speed];
            const newVel: [number, number, number] = [
              Number((unit[0] * amplifiedSpeed).toFixed(3)),
              Number((unit[1] * amplifiedSpeed).toFixed(3)),
              Number((unit[2] * amplifiedSpeed).toFixed(3))
            ];
            rb.linearVelocity = newVel;
            affectedParams[`${entity.id}.velocity`] = newVel;
          } else {
            const newVel: [number, number, number] = [Number(amplifiedSpeed.toFixed(3)), 0, 0];
            rb.linearVelocity = newVel;
            affectedParams[`${entity.id}.velocity`] = newVel;
          }
        }
      });
    }
    // 3. Density contrast
    else if (rawTarget.includes('density')) {
      dynamicEntities.forEach((entity, index) => {
        const densityVal = index === 0 ? 400 : 8000;
        if ((runtime.physics as any)?.setEntityCustomParam) {
          (runtime.physics as any).setEntityCustomParam(entity.id, 'fluidDensity', densityVal);
        }
        affectedParams[`${entity.id}.density`] = densityVal;
      });
    }
    // 4. Restitution / Elasticity contrast
    else if (rawTarget.includes('restitution') || rawTarget.includes('elastic') || rawTarget.includes('bounce')) {
      dynamicEntities.forEach((entity, index) => {
        const collider = entity.capabilities.find(c => c.type === 'physics.collider') as any;
        if (collider) {
          collider.restitution = index === 0 ? 1.0 : 0.0;
          affectedParams[`${entity.id}.restitution`] = collider.restitution;
        }
      });
    }
    // 5. Spring / Length contrast
    else if (rawTarget.includes('length') || rawTarget.includes('stiffness') || rawTarget.includes('tension')) {
      dynamicEntities.forEach((entity, index) => {
        const spring = entity.capabilities.find(c => c.type === 'physics.spring') as any;
        if (spring) {
          spring.stiffness = index === 0 ? 20 : 20 * factor * 2;
          affectedParams[`${entity.id}.stiffness`] = spring.stiffness;
        }
      });
    }
    // 6. Generic parameter fallback (modulate based on existing state)
    else {
      let hasVelocities = dynamicEntities.some(e => {
        const rb = e.capabilities.find(c => c.type === 'physics.rigidBody') as any;
        return rb && rb.linearVelocity && (rb.linearVelocity[0] !== 0 || rb.linearVelocity[1] !== 0 || rb.linearVelocity[2] !== 0);
      });
      if (hasVelocities) {
        dynamicEntities.forEach((entity, index) => {
          const rb = entity.capabilities.find(c => c.type === 'physics.rigidBody') as any;
          if (rb) {
            const currentVel = rb.linearVelocity ?? [1, 0, 0];
            const speed = Math.hypot(currentVel[0], currentVel[1], currentVel[2]) || 1.0;
            const amplifiedSpeed = index === 0 ? speed : speed * (1 + (index + 1) * 1.5 * factor);
            const unit = speed > 1e-4 ? [currentVel[0] / speed, currentVel[1] / speed, currentVel[2] / speed] : [1, 0, 0];
            const newVel: [number, number, number] = [
              Number((unit[0] * amplifiedSpeed).toFixed(3)),
              Number((unit[1] * amplifiedSpeed).toFixed(3)),
              Number((unit[2] * amplifiedSpeed).toFixed(3))
            ];
            rb.linearVelocity = newVel;
            affectedParams[`${entity.id}.velocity`] = newVel;
          }
        });
      } else {
        dynamicEntities.forEach((entity, index) => {
          const rb = entity.capabilities.find(c => c.type === 'physics.rigidBody') as any;
          if (rb) {
            const baseMass = rb.massKg ?? 1.0;
            const newMass = index === 0 ? baseMass : baseMass * (1 + (index + 1) * 2.0 * factor);
            rb.massKg = Number(newMass.toFixed(3));
            affectedParams[`${entity.id}.massKg`] = rb.massKg;
          }
        });
      }
    }

    if (runtime.physics) {
      runtime.physics.reconcile(runtime.document);
    }

    return {
      success: true,
      operation: 'contrast.amplify',
      affectedState: {
        independentVariable: activeContext.activeIndependentVariable ?? rawTarget ?? 'independent_variable',
        parameters: affectedParams,
        worldDocumentId: runtime.document.id
      },
      responseText: `Exaggerated the independent variable contrast (${Object.entries(affectedParams).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ')}). Controlled conditions remain strictly invariant.`
    };
  }

  private static async applyExplanatoryInquiry(
    intent: Extract<ExperimentModificationIntent, { type: 'explanatory_question' | 'comparison_request' }>,
    context: ExplanatoryGenerationContext,
    activeContext: ActiveExperimentContext,
    generateWorld: Function
  ) {
    const claimOrQuestion = intent.type === 'explanatory_question'
      ? intent.claimOrQuestion
      : `Compare ${intent.variable}`;

    // Route through ExplanatoryNeed -> ExperimentDesigner to infer appropriate evidenceType and strategy
    const need = ExperimentDesigner.extractExplanatoryNeed(claimOrQuestion);
    const strategy = need.evidenceType === 'conservation'
      ? 'conservation_tracking'
      : need.evidenceType === 'sensitivity_to_initial_conditions'
        ? 'perturbation_comparison'
        : need.evidenceType === 'threshold_transition'
          ? 'threshold_comparison'
          : need.evidenceType === 'frequency_response'
            ? 'parameter_sweep'
            : 'controlled_comparison';

    const generationPrompt = `Create an interactive explanatory physics experiment for this learner inquiry.
Inquiry / Claim: ${claimOrQuestion}
Inferred Explanatory Strategy: ${strategy}
Learning Objective: ${context.learningObjective}
Previous Experiment: ${activeContext.explanatoryGoal}

Design a physically faithful, manipulable 3D simulation that directly tests this claim. Ensure controlled variables are preserved and observable evidence is made explicit.`;

    const response = await generateWorld(generationPrompt);
    if (!response.success || !response.document) {
      throw new Error(response.errors?.join(' · ') || 'Could not generate experiment for this inquiry.');
    }

    const document: CanonicalWorldDocument = {
      ...structuredClone(response.document),
      metadata: {
        ...response.document.metadata,
        masteryProvenance: {
          attemptId: context.attemptId,
          conceptId: context.diagnosis.conceptId,
          inquiry: claimOrQuestion,
          inferredStrategy: strategy
        }
      }
    };

    const experiment: ExplanatoryExperiment = ExplanatoryExperimentSchema.parse({
      id: `experiment.${document.id}.${Date.now().toString(36)}`,
      worldDocumentId: document.id,
      title: `Explore: ${claimOrQuestion}`,
      strategy,
      explanatoryGoal: `Investigate: ${claimOrQuestion}`,
      controlledVariables: ['release height', 'gravity', 'air resistance'],
      independentVariable: intent.type === 'comparison_request' ? intent.variable : (intent.targetVariable || 'learner-selected variable'),
      dependentVariable: 'observable motion',
      interactionPrompt: 'Run the experiment and observe the resulting evidence.',
      expectedEvidence: `Evidence testing: "${claimOrQuestion}"`
    });

    return {
      success: true,
      operation: 'experiment.redesign',
      affectedState: {
        worldDocumentId: document.id,
        independentVariable: experiment.independentVariable
      },
      responseText: `Designed a new experiment around "${claimOrQuestion}" using a ${strategy.replace('_', ' ')} strategy.`,
      replacementDocument: document,
      replacementExperiment: experiment
    };
  }
}
