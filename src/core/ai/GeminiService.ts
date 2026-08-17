import { WorldCommand } from '../commands/schema';
import { CanonicalWorldDocument } from '../document/schema';
import {
  migrateWorldDocument,
  validateWorldDocument,
  validateSemanticCompatibility,
  normalizeWorldDocument
} from '../document/pipeline';
import skateboardWorld from '../../worlds/skateboard-incline/skateboard.world.json';
import { formatConnectivityError, FormattedConnectivityError } from './connectivityErrors';
import { logger } from '../logging/Logger';

import {
  GenerativePipeline,
  type GenerativePipelineOptions,
  type GenerativePipelineProgress
} from './GenerativePipeline';
import { WorldIntelligence } from './WorldIntelligence';
import { WorldIntelligenceGatewayError } from './WorldIntelligenceGatewayClient';
import type { LearnerEpisode, LearningWorldIntent, WorldIntelligenceTrace } from './intelligenceSchemas';
import type { InspectionEvidence, WorldPlan } from './types';

export interface ChatMessage {
  role: 'user' | 'model';
  content: string;
}

export interface GeminiResponse {
  text: string;
  command?: WorldCommand;
  newWorldDocument?: CanonicalWorldDocument;
  reasoning?: string;
  suggestedAuthor?: string;
  connectivityError?: FormattedConnectivityError;
  usedFallback?: boolean;
  plan?: WorldPlan;
  evidence?: InspectionEvidence;
  worldIntent?: LearningWorldIntent;
  intelligenceTrace?: WorldIntelligenceTrace;
  requiresWorldGeneration?: boolean;
}

/** An end-to-end user-facing budget; individual provider operations retain their own shorter limits. */
export const WORLD_GENERATION_DEADLINE_MS = 360_000;

export type GeminiRequestOptions = GenerativePipelineOptions;

export type GenerationDeadline = Readonly<{
  signal: AbortSignal;
  cancel: () => void;
}>;

export function createGenerationDeadline(
  timeoutMs: number = WORLD_GENERATION_DEADLINE_MS
): GenerationDeadline {
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort(new Error('World generation deadline exceeded before an executable world was ready'));
  }, timeoutMs);
  return {
    signal: controller.signal,
    cancel: () => clearTimeout(timeout)
  };
}

/**
 * Calculates a dynamic reading duration (in milliseconds) based on word count.
 * Base duration is 4000ms + 350ms per word, capped between 5000ms and 25000ms.
 */
export function calculateReadingDurationMs(text: string): number {
  if (!text || !text.trim()) return 5000;
  const clean = stripCodeBlocks(text);
  const wordCount = (clean || text).trim().split(/\s+/).length;
  const calculated = 4000 + wordCount * 350;
  return Math.max(5000, Math.min(25000, calculated));
}

/**
 * Strips raw code blocks (e.g. ```json ... ```) from text to leave clean conversational text.
 */
export function stripCodeBlocks(text: string): string {
  if (!text) return '';
  return text.replace(/```[\s\S]*?```/g, '').trim();
}

/**
 * World creation is an executable request, so a prose-only response cannot
 * satisfy it. This classifies the requested operation without encoding any
 * concept-specific simulation names.
 */
export function isExplicitWorldCreationRequest(prompt: string): boolean {
  const normalized = prompt.trim().toLowerCase().replace(/\s+/g, ' ');
  const creationVerb = '(?:create|build|generate|design|construct|make|start|set up)';
  const worldNoun = '(?:world|simulation|experiment|lab|scene)';
  const createsNamedWorld = new RegExp(`\\b${creationVerb}\\b.{0,100}\\b${worldNoun}\\b`, 'i').test(normalized)
    || new RegExp(`\\b${worldNoun}\\b.{0,60}\\b${creationVerb}\\b`, 'i').test(normalized);

  // "Create an umbrella" is an executable creation request, not an incremental
  // modification. Route it directly to semantic design so it cannot first hit
  // the World Author's discriminated-union response contract.
  const createsObject = new RegExp(
    `^(?:please\\s+)?(?:can you\\s+)?${creationVerb}\\s+(?:me\\s+)?(?:a|an|the|some)\\s+[a-z0-9][a-z0-9 ,'’-]{0,100}[.!?]?$`,
    'i'
  ).test(normalized);

  return createsNamedWorld || createsObject;
}

/**
 * The AI Creator is an experiment generator, so direct conceptual-learning
 * prompts should enter semantic design without spending a model call asking
 * whether the learner wanted prose. Incremental edits still go through the
 * World Author against the current canonical document.
 */
export function isExplanatoryWorldRequest(prompt: string): boolean {
  const normalized = prompt.trim().toLowerCase().replace(/\s+/g, ' ');
  return /^(?:why|how)\b/.test(normalized)
    || /^(?:help me understand|show me how|teach me|make .+ intuitive)\b/.test(normalized);
}

/**
 * Calculates a surface-aligned placement transform (position & quaternion rotation)
 * so that spawned dynamic entities rest cleanly ON TOP of the primary surface/ramp plane,
 * perfectly parallel to the incline, with zero protrusion into the surface geometry.
 */
export function getSurfaceAlignedPlacement(
  document: CanonicalWorldDocument,
  objectSizeMeters: [number, number, number],
  preferredDistanceOnRamp: number = 1.0
): {
  position: [number, number, number];
  rotation: { type: "quaternion"; value: [number, number, number, number] };
} {
  const entities = Array.isArray(document.entities)
    ? (document.entities as any[])
    : Object.values(document.entities || {});

  const surfaceEntity = entities.find((e: any) =>
    e.id?.includes("ramp") ||
    e.name?.toLowerCase().includes("ramp") ||
    e.capabilities?.some((c: any) => c.type === "hasSurface" || c.type === "surface.frictionMap")
  ) || entities.find((e: any) => e.capabilities?.some((c: any) => c.type === "physics.collider" && c.shape?.type === "box"));

  if (!surfaceEntity || !surfaceEntity.transform) {
    return {
      position: [0, objectSizeMeters[1] / 2, 0],
      rotation: { type: "quaternion", value: [0, 0, 0, 1] }
    };
  }

  const surfPos = surfaceEntity.transform.position || [0, 0, 0];
  const surfRot = surfaceEntity.transform.rotation;
  
  let rotQuat: [number, number, number, number] = [0, 0, 0, 1];
  if (surfRot && surfRot.type === "quaternion") {
    rotQuat = surfRot.value;
  }

  const surfCollider = surfaceEntity.capabilities?.find((c: any) => c.type === "physics.collider" || c.type === "visual.mesh");
  const surfHalfHeight = surfCollider?.shape?.sizeMeters ? surfCollider.shape.sizeMeters[1] / 2 : 0.25;
  const objHalfHeight = objectSizeMeters[1] / 2;
  const normalOffset = surfHalfHeight + objHalfHeight + 0.02; // 2cm clearance to prevent initial collision overlap

  const [qx, qy, qz, qw] = rotQuat;
  
  // Rotate local unit tangent [1, 0, 0] by quaternion
  const tangentX = 1 - 2 * (qy * qy + qz * qz);
  const tangentY = 2 * (qx * qy + qz * qw);
  const tangentZ = 2 * (qx * qz - qy * qw);

  // Rotate local unit normal [0, 1, 0] by quaternion
  const normalX = 2 * (qx * qy - qz * qw);
  const normalY = 1 - 2 * (qx * qx + qz * qz);
  const normalZ = 2 * (qy * qz + qx * qw);

  const posX = surfPos[0] + preferredDistanceOnRamp * tangentX + normalOffset * normalX;
  const posY = surfPos[1] + preferredDistanceOnRamp * tangentY + normalOffset * normalY;
  const posZ = surfPos[2] + preferredDistanceOnRamp * tangentZ + normalOffset * normalZ;

  return {
    position: [
      Number(posX.toFixed(3)),
      Number(posY.toFixed(3)),
      Number(posZ.toFixed(3))
    ],
    rotation: {
      type: "quaternion",
      value: rotQuat
    }
  };
}

/**
 * Calculates a transform positioned directly ON TOP of a target entity (e.g., skateboard or platform),
 * oriented with the target entity's rotation.
 */
export function getTargetRelativePlacement(
  document: CanonicalWorldDocument,
  targetEntityId: string,
  objectSizeMeters: [number, number, number]
): {
  position: [number, number, number];
  rotation: { type: "quaternion"; value: [number, number, number, number] };
} {
  const entities = Array.isArray(document.entities)
    ? (document.entities as any[])
    : Object.values(document.entities || {});

  const targetEntity = entities.find((e: any) => e.id === targetEntityId || e.id?.toLowerCase().includes(targetEntityId.toLowerCase()) || e.name?.toLowerCase().includes(targetEntityId.toLowerCase()));

  if (!targetEntity || !targetEntity.transform) {
    return getSurfaceAlignedPlacement(document, objectSizeMeters, 0.0);
  }

  const targetPos = targetEntity.transform.position || [0, 0, 0];
  const targetRot = targetEntity.transform.rotation;

  let rotQuat: [number, number, number, number] = [0, 0, 0, 1];
  if (targetRot && targetRot.type === "quaternion") {
    rotQuat = targetRot.value;
  }

  const targetCollider = targetEntity.capabilities?.find((c: any) => c.type === "physics.collider" || c.type === "visual.mesh");
  const targetHalfHeight = targetCollider?.shape?.sizeMeters ? targetCollider.shape.sizeMeters[1] / 2 : 0.2;
  const objHalfHeight = objectSizeMeters[1] / 2;
  const normalOffset = targetHalfHeight + objHalfHeight + 0.02;

  const [qx, qy, qz, qw] = rotQuat;
  const normalX = 2 * (qx * qy - qz * qw);
  const normalY = 1 - 2 * (qx * qx + qz * qz);
  const normalZ = 2 * (qy * qz + qx * qw);

  return {
    position: [
      Number((targetPos[0] + normalOffset * normalX).toFixed(3)),
      Number((targetPos[1] + normalOffset * normalY).toFixed(3)),
      Number((targetPos[2] + normalOffset * normalZ).toFixed(3))
    ],
    rotation: {
      type: "quaternion",
      value: rotQuat
    }
  };
}

export class GeminiService {
  public static async isBackendConfigured(signal?: AbortSignal): Promise<boolean> {
    try {
      return await WorldIntelligence.isBackendConfigured(signal);
    } catch {
      return false;
    }
  }

  public static async processUserPrompt(
    history: ChatMessage[],
    document: CanonicalWorldDocument,
    modelName: string = "gemini-3.6-flash",
    cognitionContext?: Readonly<{
      learnerEpisode?: LearnerEpisode;
      recentInteractionHistory?: readonly string[];
      currentLearningObjective?: string;
    }>,
    requestOptions: GeminiRequestOptions = {}
  ): Promise<GeminiResponse> {
    if (!history || history.length === 0) {
      throw new TypeError("Cannot read properties of undefined (reading 'content')");
    }
    const rawPrompt = history[history.length - 1]?.content;
    if (rawPrompt === undefined) {
      throw new TypeError("Cannot read properties of undefined (reading 'toLowerCase')");
    }
    const prompt = typeof rawPrompt === 'string' ? rawPrompt : '';
    const reportProgress = (progress: GenerativePipelineProgress) => {
      requestOptions.onProgress?.(progress);
      logger.info('ai', 'ai.generation.progress', {
        traceId: requestOptions.traceId,
        stage: progress.stage,
        message: progress.message
      });
    };
    logger.debug('ai', 'ai.service.processStart', {
      promptText: prompt,
      promptLength: prompt.length,
      model: modelName,
      traceId: requestOptions.traceId
    });

    const isWorldCreationRequest = isExplicitWorldCreationRequest(prompt)
      || isExplanatoryWorldRequest(prompt);

    let connError: FormattedConnectivityError | undefined;
    let backendRequestId: string | undefined;

    try {
      reportProgress({
        stage: 'routing',
        message: isWorldCreationRequest
          ? 'Preparing an executable learning world.'
          : 'Interpreting your requested change.'
      });
      const response: GeminiResponse | null = isWorldCreationRequest
        ? {
            text: 'Designing an interactive experiment for this learning request.',
            reasoning: 'Deterministic AI Creator routing selected the semantic learning-world pipeline.',
            requiresWorldGeneration: true,
            usedFallback: false
          }
        : await this.callGeminiAPI(
            history,
            document,
            modelName,
            cognitionContext?.recentInteractionHistory,
            requestOptions
          );
      if (response) {
        response.usedFallback = false;
        logger.info('ai', isWorldCreationRequest ? 'ai.service.generationRouted' : 'ai.service.apiSuccess', {
          model: modelName,
          traceId: requestOptions.traceId,
          hasCommand: !!response.command,
          hasWorldDocument: !!response.newWorldDocument,
        });
        if (response.requiresWorldGeneration || isWorldCreationRequest) {
          const generated = await GenerativePipeline.generateWorld(prompt, 'server', modelName, {
            currentWorld: document,
            learnerEpisode: cognitionContext?.learnerEpisode,
            recentInteractionHistory: cognitionContext?.recentInteractionHistory,
            currentLearningObjective: cognitionContext?.currentLearningObjective
          }, requestOptions);
          if (!generated.success || !generated.document) {
            throw new Error(generated.errors?.join(' · ') || 'Gemini could not compile a valid learning world.');
          }
          reportProgress({ stage: 'ready', message: 'Executable world validated and ready to load.' });
          return {
            text: generated.userFacingSummary || response.text,
            newWorldDocument: generated.document,
            reasoning: 'Gemini semantic design compiled through deterministic Worldmatica capabilities.',
            suggestedAuthor: `WorldIntelligence (${modelName})`,
            plan: generated.plan,
            evidence: generated.evidence,
            worldIntent: generated.worldIntent,
            intelligenceTrace: generated.intelligenceTrace,
            usedFallback: false
          };
        }
        return response;
      }
    } catch (err) {
      backendRequestId = err instanceof WorldIntelligenceGatewayError ? err.requestId : undefined;
      connError = formatConnectivityError(err);
      logger.warn('ai', 'ai.service.apiFallback', {
        model: modelName,
        traceId: requestOptions.traceId,
        backendRequestId,
        errorMessage: connError.message,
        technicalDetails: connError.technicalDetails,
      });
    }

    const isExplicitFixtureMode = import.meta.env.MODE === 'test'
      || import.meta.env.VITE_ENABLE_DETERMINISTIC_AI_FIXTURE === 'true';
    if (!isExplicitFixtureMode) {
      const error = new Error(connError?.message || 'Gemini API key is required. The current world was left unchanged.');
      Object.assign(error, { requestId: backendRequestId });
      throw error;
    }

    // Explicit deterministic fixture for unit tests and opt-in offline development.
    const result = await this.parseIntentFallbackAsync(
      prompt,
      document,
      modelName,
      // Creation recovery must be deterministic. Reusing the same live model
      // here could repeat the missing-document response that triggered recovery.
      undefined
    );
    result.usedFallback = true;
    if (connError) {
      result.connectivityError = connError;
    }
    logger.info('ai', 'ai.service.fallbackResolved', {
      traceId: requestOptions.traceId,
      hasCommand: !!result.command,
      hasWorldDocument: !!result.newWorldDocument,
      hasConnectivityError: !!connError,
    });
    return result;
  }

  private static validateAndNormalizeDocument(rawDoc: unknown): CanonicalWorldDocument {
    const migrated = migrateWorldDocument(rawDoc as any);
    const validated = validateWorldDocument(migrated);
    validateSemanticCompatibility(validated);
    const normalized = normalizeWorldDocument(validated);
    return normalized.document;
  }

  private static async callGeminiAPI(
    history: ChatMessage[],
    document: CanonicalWorldDocument,
    modelName: string = "gemini-3.6-flash",
    recentInteractionHistory?: readonly string[],
    requestOptions: GeminiRequestOptions = {}
  ): Promise<GeminiResponse | null> {
    const response = await WorldIntelligence.respondToWorldRequest({ history, document, recentInteractionHistory }, {
      model: modelName,
      traceId: requestOptions.traceId,
      signal: requestOptions.signal,
      onTrace: stage => {
        logger.info('ai', 'ai.gateway.trace', {
          traceId: requestOptions.traceId,
          backendRequestId: stage.requestId,
          operation: stage.operation,
          attempt: stage.attempt,
          status: stage.status,
          latencyMs: stage.latencyMs
        });
      }
    });
    if (response.kind === 'command') {
      return {
        text: response.text,
        command: response.command,
        reasoning: response.reasoning,
        suggestedAuthor: `WorldIntelligence (${modelName})`
      };
    }
    if (response.kind === 'world-request') {
      return {
        text: response.text,
        reasoning: response.reasoning,
        suggestedAuthor: `WorldIntelligence (${modelName})`,
        requiresWorldGeneration: true
      };
    }
    return {
      text: response.text,
      reasoning: response.reasoning,
      suggestedAuthor: `WorldIntelligence (${modelName})`
    };
  }

  public static async parseIntentFallbackAsync(
    prompt: string,
    document: CanonicalWorldDocument,
    modelName: string = "gemini-3.6-flash",
    _providerMode?: 'server'
  ): Promise<GeminiResponse> {
    const lower = prompt.toLowerCase();
    const fallbackRes = this.parseIntentFallback(prompt, document, modelName);

    // 1. Direct Legacy Test Fixture Prompts
    const isGenerativePrompt = lower.includes('world') || lower.includes('pendulum') || lower.includes('chaos') || lower.includes('orbit') || lower.includes('gravity') || lower.includes('planet') || lower.includes('wave') || lower.includes('rope') || lower.includes('underwater') || lower.includes('liquid') || lower.includes('submerged') || lower.includes('float') || lower.includes('heavy') || lower.includes('jump');

    const isCanonicalFixturePrompt = lower.includes('rocket world')
      || lower.includes('build a rocket')
      || lower.includes('rocket launch')
      || lower.includes('lunar lander')
      || lower.includes('moon lander')
      || lower.includes('skateboard world');

    if (isCanonicalFixturePrompt && fallbackRes.newWorldDocument) {
      return fallbackRes;
    }

    if (!isGenerativePrompt) {
      if (fallbackRes.command || fallbackRes.newWorldDocument || lower.startsWith('hello') || lower.startsWith('hi') ||
          lower.includes('uninstall') || lower.includes('remove') || lower.includes('<script>') ||
          (fallbackRes.text && fallbackRes.text.startsWith('No active user modules'))) {
        return fallbackRes;
      }
    }

    // 2. Open-ended World Creation via GenerativePipeline (All physical queries & prompt intents)
    try {
      const genResult = await GenerativePipeline.generateWorld(prompt, undefined, modelName);
      if (genResult.success && genResult.document) {
        return {
          text: genResult.userFacingSummary || `Created 3D simulation for: "${prompt}"`,
          newWorldDocument: genResult.document,
          reasoning: `Plan generated & verified (${genResult.evidence?.expectations.filter(e => e.passed).length || 0} expectations passed). Structural repairs: ${genResult.structuralRepairAttempts}, Behavioral repairs: ${genResult.behavioralRepairAttempts}`,
          suggestedAuthor: `GenerativePipeline (${modelName})`,
          plan: genResult.plan,
          evidence: genResult.evidence,
          usedFallback: true
        };
      }
    } catch (e) {
      logger.warn('ai', 'ai.service.pipelineFallbackError', { error: String(e) });
    }

    return fallbackRes;
  }

  private static parseIntentFallback(
    prompt: string,
    document: CanonicalWorldDocument,
    modelName: string = "gemini-3.6-flash"
  ): GeminiResponse {
    const lower = prompt.toLowerCase();

    // 1. World Creation Prompts
    if (lower.includes("rocket world") || lower.includes("build a rocket") || lower.includes("rocket thruster world") || lower.includes("rocket launch")) {
      const rawRocketWorld = {
        schemaVersion: "0.2.0",
        id: "world.rocketLaunch",
        name: "Rocket Launch Simulation",
        version: 1,
        metadata: {
          description: "3D Rocket launch simulation with launch pad and thruster rocket."
        },
        entities: {
          "launch-pad": {
            id: "launch-pad",
            name: "Launch Pad",
            transform: {
              position: [0, -0.2, 0],
              rotation: { type: "quaternion", value: [0, 0, 0, 1] }
            },
            capabilities: [
              { id: "pad-surface", type: "hasSurface" },
              { id: "pad-rb", type: "physics.rigidBody", isStatic: true },
              { id: "pad-collider", type: "physics.collider", shape: { type: "box", sizeMeters: [8, 0.4, 8] }, friction: 0.5 },
              { id: "pad-visual", type: "visual.mesh", shape: { type: "box", sizeMeters: [8, 0.4, 8] }, color: "#444444" }
            ]
          },
          "rocket-1": {
            id: "rocket-1",
            name: "Rocket Thruster",
            transform: {
              position: [0, 1.7, 0],
              rotation: { type: "quaternion", value: [0, 0, 0, 1] }
            },
            capabilities: [
              { id: "r-mass", type: "hasMass" },
              { id: "r-velocity", type: "hasVelocity" },
              { id: "r-position", type: "hasPosition" },
              { id: "r-movable", type: "movable" },
              { id: "r-rb", type: "physics.rigidBody", isStatic: false, massKg: 10.0 },
              { id: "r-collider", type: "physics.collider", shape: { type: "cylinder", sizeMeters: [1, 3, 1] }, friction: 0.1 },
              { id: "r-visual", type: "visual.mesh", shape: { type: "cylinder", sizeMeters: [1, 3, 1] }, color: "#ef4444" }
            ]
          }
        },
        observables: [
          { id: "rocket-1.position", valueType: "vector3", dimension: "length", unit: "m", authority: "physics" },
          { id: "rocket-1.velocity", valueType: "vector3", dimension: "velocity", unit: "m/s", authority: "physics" }
        ],
        installedModules: [
          {
            installationId: "inst-gravity",
            moduleId: "core.gravity",
            moduleVersion: "1.0.0",
            bindings: {},
            configuration: {},
            installedAtRevision: 0,
            owns: { observables: [], presentations: [], interactions: [], challenges: [] }
          },
          {
            installationId: "inst-rocket-vector",
            moduleId: "lens.velocityVector",
            moduleVersion: "1.0.0",
            bindings: { target: "rocket-1" },
            configuration: {},
            installedAtRevision: 0,
            owns: { observables: [], presentations: [], interactions: [], challenges: [] }
          }
        ]
      };

      const newWorldDocument = this.validateAndNormalizeDocument(rawRocketWorld);
      return {
        text: "Created a new rocket launch simulation world with launch pad and thruster rocket.",
        newWorldDocument,
        reasoning: "Generated Rocket Launch World.",
        suggestedAuthor: "Gemini AI"
      };
    }

    if (lower.includes("lunar lander") || lower.includes("lunar lander world") || lower.includes("moon lander")) {
      const rawLanderWorld = {
        schemaVersion: "0.2.0",
        id: "world.lunarLander",
        name: "Lunar Lander Physics",
        version: 1,
        metadata: {
          description: "Lunar lander module simulation on low gravity moon surface."
        },
        entities: {
          "lunar-surface": {
            id: "lunar-surface",
            name: "Lunar Surface",
            transform: {
              position: [0, -0.25, 0],
              rotation: { type: "quaternion", value: [0, 0, 0, 1] }
            },
            capabilities: [
              { id: "moon-surface", type: "hasSurface" },
              { id: "moon-rb", type: "physics.rigidBody", isStatic: true },
              { id: "moon-collider", type: "physics.collider", shape: { type: "box", sizeMeters: [20, 0.5, 20] }, friction: 0.8 },
              { id: "moon-visual", type: "visual.mesh", shape: { type: "box", sizeMeters: [20, 0.5, 20] }, color: "#777777" }
            ]
          },
          "lander-1": {
            id: "lander-1",
            name: "Lunar Lander",
            transform: {
              position: [0, 5.0, 0],
              rotation: { type: "quaternion", value: [0, 0, 0, 1] }
            },
            capabilities: [
              { id: "l-mass", type: "hasMass" },
              { id: "l-velocity", "type": "hasVelocity" },
              { id: "l-position", type: "hasPosition" },
              { id: "l-movable", type: "movable" },
              { id: "l-rb", type: "physics.rigidBody", isStatic: false, massKg: 5.0 },
              { id: "l-collider", type: "physics.collider", shape: { type: "box", sizeMeters: [2, 1.5, 2] }, friction: 0.2 },
              { id: "l-visual", type: "visual.mesh", shape: { type: "box", sizeMeters: [2, 1.5, 2] }, color: "#fbbf24" }
            ]
          }
        },
        observables: [
          { id: "lander-1.position", valueType: "vector3", dimension: "length", unit: "m", authority: "physics" },
          { id: "lander-1.velocity", valueType: "vector3", dimension: "velocity", unit: "m/s", authority: "physics" }
        ],
        installedModules: [
          {
            installationId: "inst-gravity",
            moduleId: "core.gravity",
            moduleVersion: "1.0.0",
            bindings: {},
            configuration: {},
            installedAtRevision: 0,
            owns: { observables: [], presentations: [], interactions: [], challenges: [] }
          },
          {
            installationId: "inst-lander-challenge",
            moduleId: "lens.challenge",
            moduleVersion: "1.0.0",
            bindings: {},
            configuration: {},
            installedAtRevision: 0,
            owns: { observables: [], presentations: [], interactions: [], challenges: [] }
          }
        ]
      };

      const newWorldDocument = this.validateAndNormalizeDocument(rawLanderWorld);
      return {
        text: "Created a new lunar lander physics world.",
        newWorldDocument,
        reasoning: "Generated Lunar Lander World.",
        suggestedAuthor: "Gemini AI"
      };
    }

    if (lower.includes("reset to skateboard") || lower.includes("create skateboard world") || lower.includes("skateboard incline world") || lower.includes("skateboard world")) {
      const newWorldDocument = this.validateAndNormalizeDocument(structuredClone(skateboardWorld));
      return {
        text: "Reset simulation to the canonical skateboard incline world.",
        newWorldDocument,
        reasoning: "Loaded canonical Skateboard Incline World.",
        suggestedAuthor: "Gemini AI"
      };
    }

    // 2. Entity Creation Prompts
    if (lower.includes("thruster cart") || lower.includes("add a rocket cart") || lower.includes("add rocket cart")) {
      const command: WorldCommand = {
        type: "entity.create",
        entity: {
          id: "thruster-cart-1",
          name: "Thruster Cart",
          transform: {
            position: [0, 2, 0],
            rotation: { type: "quaternion", value: [0, 0, 0, 1] }
          },
          capabilities: [
            { id: "tc-mass", type: "hasMass" },
            { id: "tc-velocity", type: "hasVelocity" },
            { id: "tc-movable", type: "movable" },
            { id: "tc-rb", type: "physics.rigidBody", isStatic: false, massKg: 3.0 },
            { id: "tc-collider", type: "physics.collider", shape: { type: "box", sizeMeters: [1.2, 0.4, 0.6] }, friction: 0.05 },
            { id: "tc-visual", type: "visual.mesh", shape: { type: "box", sizeMeters: [1.2, 0.4, 0.6] }, color: "#3b82f6" }
          ]
        }
      };

      return {
        text: "Added a new Thruster Cart entity to the world.",
        command,
        reasoning: "Dispatched entity.create command for Thruster Cart."
      };
    }

    if (lower.includes("target landing pad") || lower.includes("add platform") || lower.includes("landing pad")) {
      const command: WorldCommand = {
        type: "entity.create",
        entity: {
          id: "landing-pad-1",
          name: "Target Landing Pad",
          transform: {
            position: [0, 0, 0],
            rotation: { type: "quaternion", value: [0, 0, 0, 1] }
          },
          capabilities: [
            { id: "lp-surface", type: "hasSurface" },
            { id: "lp-rb", type: "physics.rigidBody", isStatic: true },
            { id: "lp-collider", type: "physics.collider", shape: { type: "box", sizeMeters: [4, 0.2, 4] }, friction: 0.5 },
            { id: "lp-visual", type: "visual.mesh", shape: { type: "box", sizeMeters: [4, 0.2, 4] }, color: "#10b981" }
          ]
        }
      };

      return {
        text: "Added a static Target Landing Pad platform to the world.",
        command,
        reasoning: "Dispatched entity.create command for Landing Pad platform."
      };
    }

    if (/\b(?:tree|plant|foliage|wood)\b/i.test(lower) && !lower.includes('planet')) {
      const treeId = `tree-${Date.now().toString(36).slice(-4)}`;
      const command: WorldCommand = {
        type: "entity.create",
        entity: {
          id: treeId,
          name: "Tree",
          transform: {
            position: [2, 1.5, -1],
            rotation: { type: "quaternion", value: [0, 0, 0, 1] }
          },
          capabilities: [
            { id: `${treeId}-rb`, type: "physics.rigidBody", isStatic: true },
            { id: `${treeId}-collider`, type: "physics.collider", shape: { type: "cylinder", sizeMeters: [0.8, 3.0, 0.8] }, friction: 0.8 },
            { id: `${treeId}-visual`, type: "visual.mesh", shape: { type: "cylinder", sizeMeters: [0.8, 3.0, 0.8] }, color: "#166534" }
          ]
        }
      };

      return {
        text: `Added a static Tree entity (${treeId}) to the 3D world.`,
        command,
        reasoning: "Dispatched entity.create command for Tree."
      };
    }

    // Pulley & Pull / Lift Interaction Prompt
    const isPullingAction = /\b(?:pull|pulls|pulled|pulling|lift|lifts|lifted|lifting|hoist|hoists|hoisted|hoisting|raise|raises|raised|raising)\b/i.test(lower);
    if ((lower.includes("pulley") || lower.includes("cable") || lower.includes("spring")) && isPullingAction) {
      const pullTargetMatch = lower.match(/(?:pull|pulls|pulled|pulling|lift|lifts|lifted|lifting|hoist|hoists|hoisted|hoisting|raise|raises|raised|raising)\s+(?:up\s+)?(?:(?:a|an|the)\s+)?([a-z0-9_-]+)/i);
      let targetNoun = pullTargetMatch ? pullTargetMatch[1].trim() : '';
      if (['up', 'a', 'an', 'the', 'pulley', 'cable', 'spring', 'winch'].includes(targetNoun)) {
        targetNoun = '';
      }

      const entityList = Array.isArray(document.entities)
        ? (document.entities as any[])
        : Object.values(document.entities || {});

      let targetEntity = targetNoun
        ? entityList.find((e: any) => e.id?.toLowerCase().includes(targetNoun) || e.name?.toLowerCase().includes(targetNoun))
        : entityList.find((e: any) => e.id?.toLowerCase().includes("bear") || e.name?.toLowerCase().includes("bear"));

      if (!targetEntity && !targetNoun) {
        targetEntity = entityList.find((e: any) => 
          !e.id?.includes("ramp") && !e.id?.includes("pulley") &&
          !e.name?.toLowerCase().includes("ramp") && !e.name?.toLowerCase().includes("pulley")
        );
      }

      let targetEntityId = targetEntity?.id;
      let targetEntityName = targetEntity?.name || (targetNoun ? targetNoun.charAt(0).toUpperCase() + targetNoun.slice(1) : "Bear");

      if (!targetEntityId) {
        targetNoun = targetNoun || "bear";
        targetEntityId = `${targetNoun.replace(/\s+/g, '-')}-1`;
      }

      const targetExists = entityList.some((e: any) => e.id === targetEntityId);

      let pulleyEntity = entityList.find((e: any) => e.id?.includes("pulley") || e.name?.toLowerCase().includes("pulley"));
      let pulleyEntityId = pulleyEntity?.id || "pulley-1";
      const pulleyExists = Boolean(pulleyEntity);

      if (!targetExists) {
        const isSphere = targetNoun.includes("ball") || targetNoun.includes("sphere");
        const shapeType = isSphere ? "sphere" : "box";
        const sizeMeters: [number, number, number] = [1.2, 1.2, 1.2];
        const alignedTransform = getSurfaceAlignedPlacement(document, sizeMeters, 0.0);

        const targetPayloadEntity = {
          id: targetEntityId,
          name: targetEntityName,
          transform: alignedTransform,
          capabilities: [
            { id: `${targetEntityId}-mass`, type: "hasMass" },
            { id: `${targetEntityId}-velocity`, type: "hasVelocity" },
            { id: `${targetEntityId}-movable`, type: "movable" },
            { id: `${targetEntityId}-rb`, type: "physics.rigidBody", isStatic: false, massKg: 5.0 },
            { id: `${targetEntityId}-collider`, type: "physics.collider", shape: { type: shapeType, sizeMeters }, friction: 0.6 },
            { id: `${targetEntityId}-visual`, type: "visual.mesh", shape: { type: shapeType, sizeMeters }, color: "#78350f" }
          ]
        };

        const pulleyTransformPosition: [number, number, number] = [
          alignedTransform.position[0],
          alignedTransform.position[1] + 4.0,
          alignedTransform.position[2]
        ];

        const pulleyAssemblyEntity = {
          id: pulleyEntityId,
          name: "Pulley Assembly",
          transform: { position: pulleyTransformPosition, rotation: { type: "quaternion" as const, value: [0, 0, 0, 1] as [number, number, number, number] } },
          capabilities: [
            { id: `${pulleyEntityId}-rb`, type: "physics.rigidBody", isStatic: true },
            { id: `${pulleyEntityId}-collider`, type: "physics.collider", shape: { type: "cylinder", sizeMeters: [1.2, 0.4, 1.2] }, friction: 0.4 },
            { id: `${pulleyEntityId}-visual`, type: "visual.mesh", shape: { type: "cylinder", sizeMeters: [1.2, 0.4, 1.2] }, color: "#0284c7" },
            {
              id: `${pulleyEntityId}-cable`,
              type: "physics.spring",
              targetEntityId: targetEntityId,
              stiffness: 500,
              damping: 45,
              restLengthMeters: 0.5
            },
            {
              id: `${pulleyEntityId}-winch`,
              type: "physics.thruster",
              forceMagnitudeN: 350,
              direction: [0, 1, 0],
              mode: "continuous",
              active: true
            }
          ]
        };

        const currentEntities = Array.isArray(document.entities)
          ? document.entities.reduce((acc: any, item: any) => ({ ...acc, [item.id]: item }), {})
          : { ...document.entities };

        const updatedDocument = this.validateAndNormalizeDocument({
          ...document,
          entities: {
            ...currentEntities,
            [targetEntityId]: targetPayloadEntity,
            [pulleyEntityId]: pulleyAssemblyEntity
          }
        });

        return {
          text: `Created ${targetEntityName} payload (${targetEntityId}) and attached overhead Pulley Assembly (${pulleyEntityId}) with tension cable and 350 N winch engine.`,
          newWorldDocument: updatedDocument,
          reasoning: `Atomically created ${targetEntityId} (${targetEntityName}) and tethered ${pulleyEntityId} in a single turn.`
        };
      }

      if (!pulleyExists) {
        const command: WorldCommand = {
          type: "entity.create",
          entity: {
            id: pulleyEntityId,
            name: "Pulley Assembly",
            transform: { position: [0, 5, 0], rotation: { type: "quaternion", value: [0, 0, 0, 1] } },
            capabilities: [
              { id: `${pulleyEntityId}-rb`, type: "physics.rigidBody", isStatic: true },
              { id: `${pulleyEntityId}-collider`, type: "physics.collider", shape: { type: "cylinder", sizeMeters: [1.2, 0.4, 1.2] }, friction: 0.4 },
              { id: `${pulleyEntityId}-visual`, type: "visual.mesh", shape: { type: "cylinder", sizeMeters: [1.2, 0.4, 1.2] }, color: "#0284c7" },
              {
                id: `${pulleyEntityId}-cable`,
                type: "physics.spring",
                targetEntityId: targetEntityId,
                stiffness: 500,
                damping: 45,
                restLengthMeters: 0.5
              },
              {
                id: `${pulleyEntityId}-winch`,
                type: "physics.thruster",
                forceMagnitudeN: 350,
                direction: [0, 1, 0],
                mode: "continuous",
                active: true
              }
            ]
          }
        };
        return {
          text: `Created elevated ${pulleyEntityId} connected to ${targetEntityId} (${targetEntityName}) with tension cable and engaged 350 N winch thruster.`,
          command,
          reasoning: `Dispatched entity.create command for ${pulleyEntityId} tethered to ${targetEntityId}.`
        };
      }

      const command: WorldCommand = {
        type: "entity.update",
        entityId: pulleyEntityId,
        patch: {
          capabilities: [
            { id: `${pulleyEntityId}-rb`, type: "physics.rigidBody", isStatic: true },
            { id: `${pulleyEntityId}-collider`, type: "physics.collider", shape: { type: "cylinder", sizeMeters: [1.2, 0.4, 1.2] }, friction: 0.4 },
            { id: `${pulleyEntityId}-visual`, type: "visual.mesh", shape: { type: "cylinder", sizeMeters: [1.2, 0.4, 1.2] }, color: "#0284c7" },
            {
              id: `${pulleyEntityId}-cable`,
              type: "physics.spring",
              targetEntityId: targetEntityId,
              stiffness: 500,
              damping: 45,
              restLengthMeters: 0.5
            },
            {
              id: `${pulleyEntityId}-winch`,
              type: "physics.thruster",
              forceMagnitudeN: 350,
              direction: [0, 1, 0],
              mode: "continuous",
              active: true
            }
          ]
        }
      };

      return {
        text: `Connected ${pulleyEntityId} to ${targetEntityId} (${targetEntityName}) with a tension cable (spring stiffness: 500 N/m, damping: 45) and engaged the 350 N upward winch thruster to pull up ${targetEntityName.toLowerCase()}.`,
        command,
        reasoning: `Dispatched entity.update command attaching pulley to ${targetEntityId} with physics.spring cable and upward physics.thruster winch.`
      };
    }

    // Archetype 1: Locomotion / Vehicles (e.g. Car, Train, Cart, Rover)
    if (lower.includes("car") || lower.includes("automobile") || lower.includes("sports car")) {
      const carId = `car-${Date.now().toString(36).slice(-4)}`;
      const sizeMeters: [number, number, number] = [2.4, 0.8, 1.2];
      const alignedTransform = getSurfaceAlignedPlacement(document, sizeMeters, 1.5);

      const command: WorldCommand = {
        type: "entity.create",
        entity: {
          id: carId,
          name: "Car",
          transform: alignedTransform,
          capabilities: [
            { id: `${carId}-mass`, type: "hasMass" },
            { id: `${carId}-velocity`, type: "hasVelocity" },
            { id: `${carId}-movable`, type: "movable" },
            { id: `${carId}-rb`, type: "physics.rigidBody", isStatic: false, massKg: 150.0 },
            { id: `${carId}-collider`, type: "physics.collider", shape: { type: "box", sizeMeters }, friction: 0.05 },
            { id: `${carId}-visual`, type: "visual.mesh", shape: { type: "box", sizeMeters }, color: "#dc2626" },
            {
              id: `${carId}-engine`,
              type: "physics.thruster",
              forceMagnitudeN: 300,
              direction: [-1, 0, 0],
              mode: "continuous",
              active: false
            }
          ]
        }
      };

      return {
        text: `Added a 150.0 kg Red Sports Car (${carId}) surface-aligned to the incline plane at [${alignedTransform.position.join(', ')}].`,
        command,
        reasoning: "Dispatched entity.create command for Car with inclined surface alignment."
      };
    }

    if (lower.includes("train") || lower.includes("locomotive") || lower.includes("trolley") || lower.includes("vehicle") || lower.includes("rover")) {
      const trainId = `train-${Date.now().toString(36).slice(-4)}`;
      const sizeMeters: [number, number, number] = [3.0, 1.2, 1.2];
      const alignedTransform = getSurfaceAlignedPlacement(document, sizeMeters, -1.0);

      const command: WorldCommand = {
        type: "entity.create",
        entity: {
          id: trainId,
          name: "Train Engine",
          transform: alignedTransform,
          capabilities: [
            { id: `${trainId}-mass`, type: "hasMass" },
            { id: `${trainId}-velocity`, type: "hasVelocity" },
            { id: `${trainId}-movable`, type: "movable" },
            { id: `${trainId}-rb`, type: "physics.rigidBody", isStatic: false, massKg: 50.0 },
            { id: `${trainId}-collider`, type: "physics.collider", shape: { type: "box", sizeMeters }, friction: 0.1 },
            { id: `${trainId}-visual`, type: "visual.mesh", shape: { type: "box", sizeMeters }, color: "#2563eb" },
            {
              id: `${trainId}-engine`,
              type: "physics.thruster",
              forceMagnitudeN: 400,
              direction: [1, 0, 0],
              mode: "continuous",
              active: true
            }
          ]
        }
      };

      return {
        text: `Added a 50.0 kg Train Engine (${trainId}) surface-aligned to the incline plane at [${alignedTransform.position.join(', ')}].`,
        command,
        reasoning: "Dispatched entity.create command for Train Engine with inclined surface alignment."
      };
    }

    // Archetype 2: simple spring oscillator mutation. Serial articulated
    // assemblies are handled by the generic generative pipeline above.
    if (lower.includes("oscillator")) {
      const oscillatorId = `oscillator-${Date.now().toString(36).slice(-4)}`;
      const command: WorldCommand = {
        type: "entity.create",
        entity: {
          id: oscillatorId,
          name: "Spring Oscillator Mass",
          transform: {
            position: [1, 2, 0],
            rotation: { type: "quaternion", value: [0, 0, 0, 1] }
          },
          capabilities: [
            { id: `${oscillatorId}-mass`, type: "hasMass" },
            { id: `${oscillatorId}-velocity`, type: "hasVelocity" },
            { id: `${oscillatorId}-movable`, type: "movable" },
            { id: `${oscillatorId}-rb`, type: "physics.rigidBody", isStatic: false, massKg: 2.0 },
            { id: `${oscillatorId}-collider`, type: "physics.collider", shape: { type: "sphere", sizeMeters: [0.8, 0.8, 0.8] }, friction: 0.2 },
            { id: `${oscillatorId}-visual`, type: "visual.mesh", shape: { type: "sphere", sizeMeters: [0.8, 0.8, 0.8] }, color: "#eab308" },
            {
              id: `${oscillatorId}-spring`,
              type: "physics.spring",
              targetPoint: [0, 5, 0],
              stiffness: 600,
              damping: 2,
              restLengthMeters: 3.0
            }
          ]
        }
      };

      return {
        text: `Added a 2.0 kg spring oscillator (${oscillatorId}) tethered to [0, 5, 0] (stiffness: 600 N/m).`,
        command,
        reasoning: "Dispatched entity.create command for a spring oscillator mass."
      };
    }

    // Archetype 3: Winches / Connectors (e.g. Pulley, Winch, Crane, Hoist)
    if (lower.includes("pulley") || lower.includes("winch") || lower.includes("hoist")) {
      const pulleyId = `pulley-${Date.now().toString(36).slice(-4)}`;
      const command: WorldCommand = {
        type: "entity.create",
        entity: {
          id: pulleyId,
          name: "Pulley Assembly",
          transform: {
            position: [0, 5, 0],
            rotation: { type: "quaternion", value: [0, 0, 0, 1] }
          },
          capabilities: [
            { id: `${pulleyId}-rb`, type: "physics.rigidBody", isStatic: true },
            { id: `${pulleyId}-collider`, type: "physics.collider", shape: { type: "cylinder", sizeMeters: [1.2, 0.4, 1.2] }, friction: 0.4 },
            { id: `${pulleyId}-visual`, type: "visual.mesh", shape: { type: "cylinder", sizeMeters: [1.2, 0.4, 1.2] }, color: "#0284c7" },
            {
              id: `${pulleyId}-winch`,
              type: "physics.thruster",
              forceMagnitudeN: 300,
              direction: [0, 1, 0],
              mode: "continuous",
              active: true
            }
          ]
        }
      };

      return {
        text: `Added an elevated Pulley Assembly (${pulleyId}) at [0, 5, 0] with sky-blue metallic visual mesh and active upward winch engine.`,
        command,
        reasoning: "Dispatched entity.create command for Pulley Assembly."
      };
    }

    // Archetype 4: Dynamic Payload / Mass Loads (e.g. Bear, Weight, Crate, Box, Load)
    if (lower.includes("bear") || lower.includes("teddy") || lower.includes("animal") || lower.includes("weight") || lower.includes("cargo")) {
      const bearId = `bear-${Date.now().toString(36).slice(-4)}`;
      const sizeMeters: [number, number, number] = [1.2, 1.2, 1.2];
      const alignedTransform = getSurfaceAlignedPlacement(document, sizeMeters, 0.0);

      const command: WorldCommand = {
        type: "entity.create",
        entity: {
          id: bearId,
          name: "Bear",
          transform: alignedTransform,
          capabilities: [
            { id: `${bearId}-mass`, type: "hasMass" },
            { id: `${bearId}-velocity`, type: "hasVelocity" },
            { id: `${bearId}-movable`, type: "movable" },
            { id: `${bearId}-rb`, type: "physics.rigidBody", isStatic: false, massKg: 5.0 },
            { id: `${bearId}-collider`, type: "physics.collider", shape: { type: "box", sizeMeters }, friction: 0.6 },
            { id: `${bearId}-visual`, type: "visual.mesh", shape: { type: "box", sizeMeters }, color: "#78350f" }
          ]
        }
      };

      return {
        text: `Added a 5.0 kg Bear entity (${bearId}) surface-aligned to the incline plane at [${alignedTransform.position.join(', ')}].`,
        command,
        reasoning: "Dispatched entity.create command for Bear."
      };
    }

    // Thruster & Rocket Launch Intent Handler
    if (lower.includes("thruster") || lower.includes("launch rocket") || lower.includes("fire thruster") || lower.includes("engine force")) {
      const targetEntityId = Object.keys(document.entities).find(id => id.includes("rocket")) || 
                             Object.keys(document.entities).find(id => id.includes("cart")) ||
                             Object.keys(document.entities).find(id => id.includes("skateboard")) ||
                             Object.keys(document.entities).find(id => (document.entities[id] as any).capabilities?.some((c: any) => c.type === 'physics.rigidBody' && !c.isStatic)) ||
                             "rocket-1";

      const targetEntity = document.entities[targetEntityId];
      const existingCaps = targetEntity?.capabilities || [];
      const thrusterCap = {
        id: `${targetEntityId}-thruster`,
        type: "physics.thruster" as const,
        forceMagnitudeN: 300,
        direction: [0, 1, 0] as [number, number, number],
        mode: "continuous" as const,
        active: true
      };

      const updatedCaps = [...existingCaps.filter((c: any) => c.type !== 'physics.thruster'), thrusterCap];

      const command: WorldCommand = {
        type: "entity.update",
        entityId: targetEntityId,
        patch: {
          capabilities: updatedCaps
        }
      };

      return {
        text: `Attached a 300 N upward Rocket Thruster engine (physics.thruster) to ${targetEntityId} [direction: 0, 1, 0].`,
        command,
        reasoning: `Dispatched entity.update command attaching active physics.thruster capability to ${targetEntityId}.`
      };
    }

    // Helicopter Intent Handler
    if (lower.includes("helicopter") || lower.includes("copter") || lower.includes("chopper")) {
      const entityId = `helicopter-${Date.now().toString(36).slice(-4)}`;
      const sizeMeters: [number, number, number] = [2.0, 1.2, 4.0];
      const alignedTransform = getSurfaceAlignedPlacement(document, sizeMeters, 0);

      const command: WorldCommand = {
        type: "entity.create",
        entity: {
          id: entityId,
          name: "Helicopter",
          transform: alignedTransform,
          capabilities: [
            { id: `${entityId}-mass`, type: "hasMass" },
            { id: `${entityId}-velocity`, type: "hasVelocity" },
            { id: `${entityId}-movable`, type: "movable" },
            { id: `${entityId}-rb`, type: "physics.rigidBody", isStatic: false, massKg: 500.0 },
            { id: `${entityId}-collider`, type: "physics.collider", shape: { type: "box", sizeMeters }, friction: 0.4 },
            { id: `${entityId}-visual`, type: "visual.mesh", shape: { type: "box", sizeMeters }, color: "#0284c7" },
            { id: `${entityId}-rotor-thruster`, type: "physics.thruster", forceMagnitudeN: 6000, direction: [0, 1, 0], mode: "continuous", active: true }
          ]
        }
      };

      return {
        text: `Created 3D Helicopter (${entityId}) with active 6,000 N main rotor lift thruster [physics.thruster].`,
        command,
        reasoning: `Dispatched entity.create command for Helicopter with 500kg rigidBody and 6000N upward rotor lift thruster.`
      };
    }

    // Rider / Person / Object Composition Intent Handler (e.g., "add a person to our skateboard", "add a rider to the car")
    if (lower.includes("person") || lower.includes("rider") || lower.includes("skater") || lower.includes("driver") || lower.includes("character") || lower.includes("human")) {
      const compositionMatch = lower.match(/(?:add|create|spawn|place)?\s*(?:a|an|the)?\s*([a-z0-9_-]+)\s+(?:to|on|onto|on top of)\s+(?:a|an|the|our)?\s*([a-z0-9_-]+)/i);
      const targetNoun = compositionMatch ? compositionMatch[2].trim() : 'skateboard';
      const entityList = Array.isArray(document.entities)
        ? (document.entities as any[])
        : Object.values(document.entities || {});

      const targetEntity = entityList.find((e: any) =>
        e.id?.toLowerCase().includes(targetNoun) || e.name?.toLowerCase().includes(targetNoun)
      ) || entityList.find((e: any) => e.id?.includes("skateboard") || e.id?.includes("cart") || e.id?.includes("car")) || entityList[0];

      const targetEntityId = targetEntity?.id || "skateboard-1";
      const targetEntityName = targetEntity?.name || "Skateboard";

      const personId = `person-${Date.now().toString(36).slice(-4)}`;
      const personSize: [number, number, number] = [0.6, 1.7, 0.6];
      const targetPlacement = getTargetRelativePlacement(document, targetEntityId, personSize);

      const command: WorldCommand = {
        type: "entity.create",
        entity: {
          id: personId,
          name: "Person (Rider)",
          transform: targetPlacement,
          capabilities: [
            { id: `${personId}-mass`, type: "hasMass" },
            { id: `${personId}-velocity`, type: "hasVelocity" },
            { id: `${personId}-movable`, type: "movable" },
            { id: `${personId}-rb`, type: "physics.rigidBody", isStatic: false, massKg: 70.0 },
            { id: `${personId}-collider`, type: "physics.collider", shape: { type: "cylinder", sizeMeters: personSize }, friction: 0.8 },
            { id: `${personId}-visual`, type: "visual.mesh", shape: { type: "cylinder", sizeMeters: personSize }, color: "#e11d48" },
            {
              id: `${personId}-joint`,
              type: "physics.joint",
              jointType: "fixed",
              targetEntityId: targetEntityId
            }
          ]
        }
      };

      return {
        text: `Created 70.0 kg Person Rider (${personId}) positioned on top of ${targetEntityName} (${targetEntityId}) and bonded via fixed physics.joint constraint.`,
        command,
        reasoning: `Dispatched entity.create for ${personId} attached to ${targetEntityId} with physics.joint.`
      };
    }

    const isEntityCreateIntent = lower.includes("add") || lower.includes("create") || lower.includes("spawn") || lower.includes("place") || lower.includes("soccer") || lower.includes("ball") || lower.includes("car") || lower.includes("bear") || lower.includes("pulley") || lower.includes("box") || lower.includes("cube") || lower.includes("sphere") || lower.includes("wheel") || lower.includes("cylinder") || lower.includes("helicopter");

    const addMatch = lower.match(/(?:add|create|spawn|place)?\s*(?:a|an|the)?\s*([a-z0-9\s_-]+)/i);
    if (isEntityCreateIntent && addMatch && !lower.includes("world") && !lower.includes("module") && !lower.includes("tracking") && !lower.includes("vector") && !lower.includes("friction") && !lower.includes("challenge") && !lower.includes("kinetic") && !lower.includes("potential") && !lower.includes("thruster") && !lower.includes("launch")) {
      const rawName = addMatch[1].trim();
      const itemName = rawName.replace(/^(?:add|create|spawn|place)\s+(?:a|an|the)?\s*/i, '').trim() || rawName;
      const entityId = `${itemName.replace(/\s+/g, '-')}-${Date.now().toString(36).slice(-4)}`;
      
      const isSphere = itemName.includes("soccer") || itemName.includes("ball") || itemName.includes("sphere") || itemName.includes("orb") || itemName.includes("basketball") || itemName.includes("marble");
      const isCylinder = itemName.includes("wheel") || itemName.includes("cylinder") || itemName.includes("column") || itemName.includes("pipe") || itemName.includes("pulley");
      const shapeType: "box" | "sphere" | "cylinder" = isSphere ? "sphere" : (isCylinder ? "cylinder" : "box");
      const sizeMeters: [number, number, number] = isSphere ? [0.8, 0.8, 0.8] : (isCylinder ? [1.0, 0.5, 1.0] : [1.2, 1.2, 1.2]);

      const colors = ["#10b981", "#ec4899", "#8b5cf6", "#f59e0b", "#06b6d4", "#ef4444", "#ffffff"];
      const colorIndex = Math.abs(itemName.split("").reduce((acc, c) => acc + c.charCodeAt(0), 0)) % colors.length;
      const color = isSphere && itemName.includes("soccer") ? "#ffffff" : colors[colorIndex];

      const entityCount = Array.isArray(document.entities) ? document.entities.length : Object.keys(document.entities || {}).length;
      const offsetDist = ((entityCount % 4) - 1.5) * 1.5;
      const alignedTransform = getSurfaceAlignedPlacement(document, sizeMeters, offsetDist);

      const command: WorldCommand = {
        type: "entity.create",
        entity: {
          id: entityId,
          name: itemName.charAt(0).toUpperCase() + itemName.slice(1),
          transform: alignedTransform,
          capabilities: [
            { id: `${entityId}-mass`, type: "hasMass" },
            { id: `${entityId}-velocity`, type: "hasVelocity" },
            { id: `${entityId}-movable`, type: "movable" },
            { id: `${entityId}-rb`, type: "physics.rigidBody", isStatic: false, massKg: isSphere ? 0.45 : 5.0 },
            { id: `${entityId}-collider`, type: "physics.collider", shape: { type: shapeType, sizeMeters }, friction: 0.4 },
            { id: `${entityId}-visual`, type: "visual.mesh", shape: { type: shapeType, sizeMeters }, color }
          ]
        }
      };

      return {
        text: `Created 3D ${itemName} (${entityId}) surface-aligned on the incline at [${alignedTransform.position.join(', ')}].`,
        command,
        reasoning: `Dispatched entity.create command for ${itemName} with surface alignment.`
      };
    }

    // 3. Entity Update Prompts
    if ((lower.includes("heavy skateboard") || lower.includes("make skateboard heavier") || lower.includes("mass of skateboard to 5kg")) && !lower.includes("planet")) {
      const targetEntityId = Object.keys(document.entities).find(id => id.includes("skateboard")) || Object.keys(document.entities)[0] || "skateboard-1";
      const command: WorldCommand = {
        type: "entity.update",
        entityId: targetEntityId,
        patch: {
          massKg: 5.0
        }
      };

      return {
        text: `Updated mass of ${targetEntityId} to 5.0 kg.`,
        command,
        reasoning: `Dispatched entity.update command modifying massKg of ${targetEntityId}.`
      };
    }

    if (lower.includes("change ramp color to blue") || lower.includes("blue ramp")) {
      const targetEntityId = Object.keys(document.entities).find(id => id.includes("ramp")) || "ramp-1";
      const command: WorldCommand = {
        type: "entity.update",
        entityId: targetEntityId,
        patch: {
          color: "#3b82f6"
        }
      };

      return {
        text: `Updated color of ${targetEntityId} to blue.`,
        command,
        reasoning: `Dispatched entity.update command modifying visual mesh color of ${targetEntityId}.`
      };
    }

    // 4. Module Uninstall Prompts
    if (lower.includes("remove") || lower.includes("uninstall") || lower.includes("turn off") || lower.includes("disable")) {
      const installed = document.installedModules || [];
      const match = installed.find(m => 
        (lower.includes("friction") && m.moduleId === "interaction.frictionPainting") ||
        (lower.includes("kinetic") && m.moduleId === "physics.energy.kinetic") ||
        ((lower.includes("velocity") || lower.includes("vector")) && m.moduleId === "lens.velocityVector") ||
        (lower.includes("potential") && m.moduleId === "physics.energy.potential") ||
        (lower.includes("challenge") && m.moduleId === "lens.challenge")
      ) || installed[installed.length - 1];

      if (match) {
        return {
          text: `I've prepared a command to turn off ${match.moduleId}.`,
          command: {
            type: "module.uninstall",
            installationId: match.installationId
          },
          reasoning: `Uninstalls module ${match.moduleId} (${match.installationId}) cleanly from runtime.`
        };
      } else {
        return { text: "No active user modules match that request to turn off." };
      }
    }

    // 5. Module Install Prompts
    if (lower.includes("kinetic") || lower.includes("energy")) {
      const target = Object.keys(document.entities).find(id => id.includes("skateboard")) || Object.keys(document.entities)[0] || "skateboard-1";
      return {
        text: "I've prepared a command to install Kinetic Energy tracking.",
        command: {
          type: "module.install",
          moduleId: "physics.energy.kinetic",
          moduleVersion: "1.0.0",
          bindings: { target },
          bindingMode: "explicit",
          contribution: { author: `Gemini (${modelName})`, message: prompt }
        },
        reasoning: "Calculates and visualizes real-time kinetic energy based on mass and velocity."
      };
    } else if (lower.includes("friction") || lower.includes("paint") || lower.includes("surface") || lower.includes("brush")) {
      const target = Object.keys(document.entities).find(id => id.includes("ramp")) || "ramp-1";
      return {
        text: "Sure! I'm proposing the friction painting module for the ramp.",
        command: {
          type: "module.install",
          moduleId: "interaction.frictionPainting",
          moduleVersion: "1.0.0",
          bindings: { target },
          bindingMode: "explicit",
          contribution: { author: `Gemini (${modelName})`, message: prompt }
        },
        reasoning: "Enables interactive 3D surface friction painting on the incline ramp."
      };
    } else if (lower.includes("vector") || lower.includes("velocity") || lower.includes("arrow") || lower.includes("speed")) {
      const target = Object.keys(document.entities).find(id => id.includes("skateboard")) || Object.keys(document.entities)[0] || "skateboard-1";
      return {
        text: "Okay, I've prepared a command to visualize the velocity vectors.",
        command: {
          type: "module.install",
          moduleId: "lens.velocityVector",
          moduleVersion: "1.0.0",
          bindings: { target },
          bindingMode: "explicit",
          contribution: { author: `Gemini (${modelName})`, message: prompt }
        },
        reasoning: "Adds 3D directional velocity vector arrows synchronized with Rapier physics."
      };
    } else if (lower.includes("challenge") || lower.includes("time") || lower.includes("score") || lower.includes("timer")) {
      return {
        text: "Here's a command to add a timing challenge.",
        command: {
          type: "module.install",
          moduleId: "lens.challenge",
          moduleVersion: "1.0.0",
          bindings: {},
          bindingMode: "explicit",
          contribution: { author: `Gemini (${modelName})`, message: prompt }
        },
        reasoning: "Attaches a 3-second timing challenge lens to evaluate motion efficiency."
      };
    } else if (lower.includes("potential") || lower.includes("gravity") || lower.includes("height")) {
      const target = Object.keys(document.entities).find(id => id.includes("skateboard")) || Object.keys(document.entities)[0] || "skateboard-1";
      return {
        text: "I've drafted a command to track potential energy based on height.",
        command: {
          type: "module.install",
          moduleId: "physics.energy.potential",
          moduleVersion: "1.0.0",
          bindings: { target },
          bindingMode: "explicit",
          contribution: { author: `Gemini (${modelName})`, message: prompt }
        },
        reasoning: "Tracks gravitational potential energy relative to height."
      };
    } else if (lower.includes("hello") || lower.includes("hi")) {
      return { text: "Hello! I'm the LearnMagical AI. I can help you modify this 3D simulation. Ask me to add energy tracking, friction tools, velocity vectors, spawn 3D objects, or generate new 3D worlds!" };
    }

    return {
      text: `I'm not sure how to handle "${prompt}". Try asking me to add a soccer ball, rocket, or car, paint surface friction, or track kinetic energy!`,
      reasoning: "Fallback query did not match entity creation or module installation intent."
    };
  }
}
