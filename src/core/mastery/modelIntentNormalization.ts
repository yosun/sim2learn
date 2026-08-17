import { z } from 'zod';
import {
  ActiveExperimentContextSchema,
  ExperimentModificationIntentSchema,
  IntentClassificationResultSchema
} from './modificationSchema';

const RawModelObjectSchema = z.record(z.string(), z.unknown());
type RawModelObject = z.infer<typeof RawModelObjectSchema>;

export const ModelIntentNormalizationContextSchema = z.object({
  learnerPrompt: z.string().trim().min(1).optional(),
  activeContext: ActiveExperimentContextSchema.optional(),
  model: z.string().min(1).default('gemini-3.6-flash'),
  modelReasoning: z.string().min(1).optional()
});

export type ModelIntentNormalizationContext = z.infer<typeof ModelIntentNormalizationContextSchema>;

export const ModelIntentNormalizationResultSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('accepted'),
    classification: IntentClassificationResultSchema,
    normalizationNotes: z.array(z.string())
  }),
  z.object({
    status: z.literal('normalized'),
    classification: IntentClassificationResultSchema,
    normalizationNotes: z.array(z.string()).min(1)
  }),
  z.object({
    status: z.literal('invalid'),
    invalidReasons: z.array(z.string()).min(1),
    normalizationNotes: z.array(z.string()),
    modelConfidence: z.number().min(0).max(1).optional(),
    modelReasoning: z.string().min(1).optional()
  })
]);

export type ModelIntentNormalizationResult = z.infer<typeof ModelIntentNormalizationResultSchema>;

function asObject(value: unknown): RawModelObject | undefined {
  const parsed = RawModelObjectSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

function firstValue(object: RawModelObject, keys: string[]): unknown {
  for (const key of keys) {
    if (object[key] !== undefined && object[key] !== null) return object[key];
  }
  return undefined;
}

function firstString(object: RawModelObject, keys: string[]): string | undefined {
  const value = firstValue(object, keys);
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function firstBoolean(object: RawModelObject, keys: string[]): boolean | undefined {
  const value = firstValue(object, keys);
  return typeof value === 'boolean' ? value : undefined;
}

function finiteNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value.trim().replace(/×|x$/i, ''));
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function firstNumber(object: RawModelObject, keys: string[]): number | undefined {
  return finiteNumber(firstValue(object, keys));
}

function stringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const values = value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map(item => item.trim());
  return values.length > 0 ? values : undefined;
}

function normalizedToken(value: string): string {
  return value.trim().toLowerCase().replace(/[.\s-]+/g, '_').replace(/_+/g, '_');
}

function normalizeIntentType(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const token = normalizedToken(value);
  const aliases: Record<string, string> = {
    parameter: 'parameter_change',
    parameter_change: 'parameter_change',
    physics_change: 'parameter_change',
    presentation: 'presentation_change',
    presentation_change: 'presentation_change',
    layout_change: 'presentation_change',
    visual_change: 'presentation_change',
    contrast: 'contrast_change',
    contrast_change: 'contrast_change',
    comparison: 'comparison_request',
    comparison_request: 'comparison_request',
    explanation: 'explanatory_question',
    explanatory_question: 'explanatory_question',
    question: 'explanatory_question'
  };
  return aliases[token] ?? token;
}

function normalizeParameterName(value: string): string {
  const token = normalizedToken(value);
  const leaf = token.split('_').filter(Boolean).at(-1) ?? token;
  const aliases: Record<string, string> = {
    g: 'gravity',
    gravitational_acceleration: 'gravity',
    gravity_acceleration: 'gravity',
    horizontal_velocity: 'velocity',
    launch_velocity: 'velocity',
    initial_velocity: 'velocity',
    speed: 'velocity',
    weight: 'mass',
    density: 'mass',
    start_position: 'initial_position',
    start_positions: 'initial_position',
    starting_position: 'initial_position',
    starting_positions: 'initial_position',
    initial_position_offset: 'initial_position',
    initial_horizontal_offset: 'initial_position',
    horizontal_offset: 'initial_position',
    position: 'initial_position'
  };
  if (token.endsWith('_gravity')) return 'gravity';
  return aliases[token] ?? aliases[leaf] ?? token;
}

function resolveEntityId(
  candidate: string | undefined,
  activeContext: z.infer<typeof ActiveExperimentContextSchema> | undefined,
  notes: string[],
  path: string
): string | undefined {
  if (!candidate || normalizedToken(candidate) === 'all') return undefined;
  if (!activeContext) return candidate;

  const token = normalizedToken(candidate);
  const variants = activeContext.variants;
  const exact = variants.find(variant => [variant.id, variant.name, variant.entityId]
    .filter((value): value is string => Boolean(value))
    .some(value => normalizedToken(value) === token));
  if (exact) {
    const resolved = exact.entityId ?? exact.id;
    if (resolved !== candidate) notes.push(`${path}:${candidate}→${resolved}`);
    return resolved;
  }

  const ordinalAliases: Record<string, number> = {
    first: 0,
    left: 0,
    left_hand: 0,
    variant_1: 0,
    variant_a: 0,
    object_1: 0,
    second: 1,
    right: 1,
    right_hand: 1,
    variant_2: 1,
    variant_b: 1,
    object_2: 1
  };
  const ordinal = ordinalAliases[token];
  const indexed = ordinal === undefined ? token.match(/^(?:variant|object|entity)_?([12ab])$/) : undefined;
  const index = ordinal ?? (indexed ? (indexed[1] === '1' || indexed[1] === 'a' ? 0 : 1) : undefined);
  if (index !== undefined && variants[index]) {
    const resolved = variants[index].entityId ?? variants[index].id;
    notes.push(`${path}:${candidate}→${resolved}`);
    return resolved;
  }

  return candidate;
}

function normalizeMagnitude(value: string | undefined, domain: 'parameter' | 'contrast'): string | undefined {
  if (!value) return undefined;
  const token = normalizedToken(value);
  if (domain === 'contrast') {
    if (['subtle', 'small', 'low', 'slight'].includes(token)) return 'subtle';
    if (['extreme', 'maximum', 'max', 'very_strong'].includes(token)) return 'extreme';
    if (['strong', 'high', 'large', 'amplified', 'amplify'].includes(token)) return 'strong';
    return undefined;
  }
  if (['subtle', 'small', 'low', 'slight'].includes(token)) return 'subtle';
  if (['extreme', 'maximum', 'max', 'strong', 'high', 'large'].includes(token)) return 'extreme';
  if (['moderate', 'medium', 'normal'].includes(token)) return 'moderate';
  return undefined;
}

function normalizeOperation(value: string | undefined): 'increase' | 'decrease' | 'set' | 'invert' | 'scale' | undefined {
  if (!value) return undefined;
  const token = normalizedToken(value);
  if (['increase', 'raise', 'higher', 'add', 'increase_separation'].includes(token)) return 'increase';
  if (['decrease', 'reduce', 'lower', 'less', 'decrease_separation'].includes(token)) return 'decrease';
  if (['set', 'assign', 'replace'].includes(token)) return 'set';
  if (['invert', 'reverse', 'flip'].includes(token)) return 'invert';
  if (['scale', 'multiply', 'multiply_by', 'scaled_by'].includes(token)) return 'scale';
  return undefined;
}

function inferOperationFromModelSemantics(
  raw: RawModelObject,
  context: ModelIntentNormalizationContext
): 'increase' | 'decrease' | undefined {
  const semanticText = modelSemanticText(raw, context);
  if (!semanticText) return undefined;
  if (/\b(?:decrease|decreased|decreasing|reduce|reduced|reducing|lower|lighter|slower|weaker|less)\b/.test(semanticText)) {
    return 'decrease';
  }
  if (/\b(?:increase|increased|increasing|raise|raised|raising|higher|heavier|denser|faster|stronger|more)\b/.test(semanticText)) {
    return 'increase';
  }
  if (/\b(?:farther|further)\s+apart\b|\baway\s+from\s+each\s+other\b/.test(semanticText)) return 'increase';
  return undefined;
}

function modelSemanticText(raw: RawModelObject, context: ModelIntentNormalizationContext): string {
  return [
    firstString(raw, ['description', 'value_description', 'valueDescription', 'direction']),
    context.modelReasoning
  ].filter((value): value is string => Boolean(value)).join(' ').toLowerCase();
}

function inferParameterFromModelSemantics(
  raw: RawModelObject,
  context: ModelIntentNormalizationContext
): string | undefined {
  const semanticText = modelSemanticText(raw, context);
  if (!semanticText) return undefined;
  if (/\b(?:gravity|gravitational acceleration)\b/.test(semanticText)) return 'gravity';
  if (/\b(?:mass|density|weight|heavier|lighter|denser)\b/.test(semanticText)) return 'mass';
  if (/\b(?:horizontal velocity|launch velocity|initial velocity|velocity|speed)\b/.test(semanticText)) return 'velocity';
  if (/\b(?:initial positions?|starting positions?|start positions?|physical coordinates|horizontal separation|physical separation)\b/.test(semanticText)) {
    return 'initial_position';
  }
  return undefined;
}

function inferScaleFactorFromModelSemantics(
  raw: RawModelObject,
  context: ModelIntentNormalizationContext
): number | undefined {
  const semanticText = modelSemanticText(raw, context);
  if (!semanticText) return undefined;

  const numericMatch = semanticText.match(
    /\b(?:factor|multiplier)\s*(?:of\s+)?(\d+(?:\.\d+)?)\b|\b(\d+(?:\.\d+)?)\s*(?:×|x\b|times?\b)/
  );
  if (numericMatch) return finiteNumber(numericMatch[1] ?? numericMatch[2]);

  if (/\b(?:twice|double)\b/.test(semanticText)) return 2;
  if (/\b(?:thrice|triple)\b/.test(semanticText)) return 3;

  const numberWords: Record<string, number> = {
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
    eleven: 11,
    twelve: 12
  };
  const wordMatch = semanticText.match(
    /\b(?:factor|multiplier)\s*(?:of\s+)?(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b|\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*(?:times?\b|fold\b)/
  );
  return wordMatch ? numberWords[wordMatch[1] ?? wordMatch[2]] : undefined;
}

function normalizeLayout(value: string | undefined): 'side_by_side' | 'overlay' | 'stacked' | 'separated' | undefined {
  if (!value) return undefined;
  const token = normalizedToken(value);
  if (['side_by_side', 'split_lanes', 'separate_lanes', 'parallel_lanes', 'split_view'].includes(token)) return 'side_by_side';
  if (['overlay', 'overlaid', 'superimposed'].includes(token)) return 'overlay';
  if (['stacked', 'vertical_stack'].includes(token)) return 'stacked';
  if (['separated', 'spaced', 'spaced_apart'].includes(token)) return 'separated';
  return undefined;
}

function hasAlternateModelFields(object: RawModelObject): boolean {
  const alternateKeys = new Set([
    'action', 'adjustment', 'ambiguity_reason', 'claim', 'description', 'factor', 'focusConcept',
    'inquiry', 'multiplier', 'parameter', 'presentation', 'preserveControlledVariables', 'question',
    'relatedVariables', 'targetLayout', 'targetVariant', 'targetVariants', 'targetVariable', 'value_description'
  ]);
  return Object.entries(object).some(([key, value]) => {
    if (alternateKeys.has(key)) return true;
    const child = asObject(value);
    if (child && hasAlternateModelFields(child)) return true;
    return Array.isArray(value) && value.some(item => {
      const itemObject = asObject(item);
      return itemObject ? hasAlternateModelFields(itemObject) : false;
    });
  });
}

function normalizeParameterIntent(
  raw: RawModelObject,
  context: ModelIntentNormalizationContext,
  notes: string[],
  issues: string[],
  path: string
): unknown {
  const explicitParameter = firstString(raw, ['parameter', 'variable', 'targetVariable', 'field', 'property']);
  const rawTarget = firstString(raw, ['target']);
  const rawParameter = explicitParameter ?? rawTarget;
  const normalizedParameter = normalizeParameterName(rawParameter ?? '');
  const semanticParameter = inferParameterFromModelSemantics(raw, context);
  const genericOwnerTargets = new Set(['environment', 'world', 'scene', 'all_variants', 'all_entities']);
  const parameter = (!normalizedParameter || genericOwnerTargets.has(normalizedToken(normalizedParameter)))
    ? semanticParameter ?? normalizedParameter
    : normalizedParameter;
  if (!parameter) issues.push(`${path}.target: missing physical parameter`);
  if ((!rawParameter || parameter !== normalizedParameter) && semanticParameter === parameter) {
    notes.push(`${path}.target:${rawParameter ?? 'missing'}→${parameter}-from-model-semantics`);
  }
  if (explicitParameter && parameter !== explicitParameter) notes.push(`${path}.parameter:${explicitParameter}→${parameter}`);
  if (!explicitParameter && rawTarget && parameter !== rawTarget) notes.push(`${path}.target:${rawTarget}→${parameter}`);

  const rawEntityTarget = firstString(raw, ['targetEntityId', 'targetEntity', 'entityId', 'targetVariant', 'targetVariantId'])
    ?? (explicitParameter && rawTarget && normalizeParameterName(rawTarget) !== parameter ? rawTarget : undefined);
  const targetEntityId = resolveEntityId(rawEntityTarget, context.activeContext, notes, `${path}.targetEntityId`);
  const rawOperation = firstString(raw, ['operation', 'adjustment', 'action', 'change']);
  let operation = normalizeOperation(rawOperation);
  const numericValue = firstNumber(raw, ['value', 'amount', 'newValue']);
  const explicitScaleFactor = firstNumber(raw, ['scaleFactor', 'scale_factor', 'factor', 'multiplier']);
  const semanticScaleFactor = inferScaleFactorFromModelSemantics(raw, context);
  const inferredScaleFactor = explicitScaleFactor ?? semanticScaleFactor;
  if (inferredScaleFactor !== undefined && operation !== 'decrease') {
    if (operation !== 'scale') notes.push(`${path}.operation:${operation ?? 'missing'}→scale-from-model-factor`);
    operation = 'scale';
  }
  if (!operation && numericValue !== undefined) operation = 'set';
  if (!operation) {
    operation = inferOperationFromModelSemantics(raw, context);
    if (operation) notes.push(`${path}.operation:inferred-${operation}-from-model-semantics`);
  }
  if (!operation) issues.push(`${path}.operation: unsupported or missing operation '${rawOperation ?? ''}'`);
  if (rawOperation && operation && normalizedToken(rawOperation) !== operation) {
    notes.push(`${path}.operation:${rawOperation}→${operation}`);
  }

  const scaleFactor = operation === 'scale'
    ? inferredScaleFactor ?? firstNumber(raw, ['value', 'amount'])
    : undefined;
  if (operation === 'scale' && scaleFactor === undefined) issues.push(`${path}.scaleFactor: missing exact scale factor`);

  const rawMagnitude = firstString(raw, ['magnitude', 'intensity', 'degree', 'strength']);
  const magnitude = normalizeMagnitude(rawMagnitude, 'parameter') ?? 'moderate';
  if (rawMagnitude && magnitude !== normalizedToken(rawMagnitude)) notes.push(`${path}.magnitude:${rawMagnitude}→${magnitude}`);

  return {
    type: 'parameter_change',
    target: parameter,
    operation,
    ...(targetEntityId ? { targetEntityId } : {}),
    ...(operation === 'set' && numericValue !== undefined ? { value: numericValue } : {}),
    ...(scaleFactor !== undefined ? { scaleFactor } : {}),
    magnitude,
    ...(firstString(raw, ['description', 'value_description', 'valueDescription'])
      ? { description: firstString(raw, ['description', 'value_description', 'valueDescription']) }
      : {})
  };
}

function normalizePresentationIntent(
  raw: RawModelObject,
  context: ModelIntentNormalizationContext,
  notes: string[],
  issues: string[],
  path: string
): unknown {
  const nested = asObject(firstValue(raw, ['presentation', 'layoutConfig', 'view'])) ?? {};
  const rawLayout = firstString(raw, ['layout', 'targetLayout', 'presentationLayout'])
    ?? firstString(nested, ['layout', 'targetLayout', 'type']);
  const layout = normalizeLayout(rawLayout) ?? 'side_by_side';
  if (rawLayout && layout !== normalizedToken(rawLayout)) notes.push(`${path}.layout:${rawLayout}→${layout}`);

  const targetVariants = stringArray(firstValue(raw, ['targetVariants', 'targets']))
    ?? stringArray(firstValue(nested, ['targetVariants', 'targets']));
  const targetEntityIds = targetVariants?.map(target => resolveEntityId(
    target,
    context.activeContext,
    notes,
    `${path}.targetEntityIds`
  )).filter((value): value is string => Boolean(value));

  const cameraFocusRaw = firstString(raw, ['cameraFocus']) ?? firstString(nested, ['cameraFocus']);
  const cameraFocusToken = cameraFocusRaw ? normalizedToken(cameraFocusRaw) : undefined;
  const cameraFocus = cameraFocusToken && ['all_variants', 'variant_a', 'variant_b', 'center'].includes(cameraFocusToken)
    ? cameraFocusToken
    : undefined;
  if (cameraFocusRaw && !cameraFocus) issues.push(`${path}.cameraFocus: unsupported value '${cameraFocusRaw}'`);

  return {
    type: 'presentation_change',
    layout,
    visualSeparationMeters: firstNumber(raw, ['visualSeparationMeters', 'separationMeters', 'separation'])
      ?? firstNumber(nested, ['visualSeparationMeters', 'separationMeters', 'separation'])
      ?? 3,
    ...(firstString(raw, ['emphasis']) ?? firstString(nested, ['emphasis'])
      ? { emphasis: firstString(raw, ['emphasis']) ?? firstString(nested, ['emphasis']) }
      : {}),
    ...(cameraFocus ? { cameraFocus } : {}),
    ...(targetEntityIds?.length ? { targetEntityIds } : {})
  };
}

function normalizeContrastIntent(
  raw: RawModelObject,
  context: ModelIntentNormalizationContext,
  notes: string[],
  _issues: string[],
  path: string
): unknown {
  const rawMagnitude = firstString(raw, ['magnitude', 'intensity', 'degree', 'strength', 'action']);
  const magnitude = normalizeMagnitude(rawMagnitude, 'contrast') ?? 'strong';
  if (rawMagnitude && magnitude !== normalizedToken(rawMagnitude)) notes.push(`${path}.magnitude:${rawMagnitude}→${magnitude}`);
  return {
    type: 'contrast_change',
    target: firstString(raw, ['target', 'targetVariable', 'variable']) ?? context.activeContext?.activeIndependentVariable,
    magnitude,
    preserveControlledVariables: firstBoolean(raw, ['preserveControlledVariables', 'preserve_controls']) ?? true
  };
}

function normalizeComparisonIntent(raw: RawModelObject, issues: string[], path: string): unknown {
  const variable = firstString(raw, ['variable', 'targetVariable', 'target', 'comparisonVariable']);
  if (!variable) issues.push(`${path}.variable: missing comparison variable`);
  return {
    type: 'comparison_request',
    variable,
    ...(stringArray(firstValue(raw, ['controlledVariables', 'controls']))
      ? { controlledVariables: stringArray(firstValue(raw, ['controlledVariables', 'controls'])) }
      : {})
  };
}

function normalizeExplanatoryIntent(
  raw: RawModelObject,
  context: ModelIntentNormalizationContext,
  issues: string[],
  path: string
): unknown {
  const claimOrQuestion = firstString(raw, ['claimOrQuestion', 'question', 'claim', 'inquiry', 'prompt'])
    ?? context.learnerPrompt;
  if (!claimOrQuestion) issues.push(`${path}.claimOrQuestion: missing explanatory claim or question`);
  return {
    type: 'explanatory_question',
    claimOrQuestion,
    ...(firstString(raw, ['targetVariable', 'variable', 'target'])
      ? { targetVariable: firstString(raw, ['targetVariable', 'variable', 'target']) }
      : {}),
    ...(firstString(raw, ['focusConcept', 'concept', 'focus'])
      ? { focusConcept: firstString(raw, ['focusConcept', 'concept', 'focus']) }
      : {}),
    ...(stringArray(firstValue(raw, ['relatedVariables', 'variables']))
      ? { relatedVariables: stringArray(firstValue(raw, ['relatedVariables', 'variables'])) }
      : {})
  };
}

function normalizeIntent(
  rawValue: unknown,
  context: ModelIntentNormalizationContext,
  notes: string[],
  issues: string[],
  path: string
): unknown {
  const raw = asObject(rawValue);
  if (!raw) {
    issues.push(`${path}: expected an intent object`);
    return undefined;
  }

  const direct = ExperimentModificationIntentSchema.safeParse(raw);
  if (
    direct.success &&
    !hasAlternateModelFields(raw) &&
    (direct.data.type !== 'parameter_change' || normalizeParameterName(direct.data.target) === direct.data.target)
  ) return direct.data;

  const rawType = firstString(raw, ['type', 'intentType', 'kind', 'category']);
  const type = normalizeIntentType(rawType);
  if (!type) {
    issues.push(`${path}.type: missing intent discriminator`);
    return undefined;
  }
  if (rawType && type !== normalizedToken(rawType)) notes.push(`${path}.type:${rawType}→${type}`);

  switch (type) {
    case 'parameter_change':
      return normalizeParameterIntent(raw, context, notes, issues, path);
    case 'presentation_change':
      return normalizePresentationIntent(raw, context, notes, issues, path);
    case 'contrast_change':
      return normalizeContrastIntent(raw, context, notes, issues, path);
    case 'comparison_request':
      return normalizeComparisonIntent(raw, issues, path);
    case 'explanatory_question':
      return normalizeExplanatoryIntent(raw, context, issues, path);
    default:
      issues.push(`${path}.type: unsupported intent type '${type}'`);
      return undefined;
  }
}

function normalizeClarification(
  rawValue: unknown,
  context: ModelIntentNormalizationContext,
  modelReasoning: string,
  notes: string[],
  issues: string[]
): unknown {
  const raw = asObject(rawValue);
  if (!raw) {
    issues.push('needsClarification: expected an object');
    return undefined;
  }
  const question = firstString(raw, ['question', 'clarificationQuestion', 'prompt']);
  if (!question) issues.push('needsClarification.question: missing clarification question');
  const ambiguityReason = firstString(raw, ['ambiguityReason', 'ambiguity_reason', 'reason']) ?? modelReasoning;
  const rawOptions = firstValue(raw, ['options', 'choices']);
  if (!Array.isArray(rawOptions) || rawOptions.length === 0) {
    issues.push('needsClarification.options: expected at least one option');
  }
  const options = Array.isArray(rawOptions) ? rawOptions.map((rawOption, index) => {
    const option = asObject(rawOption);
    if (!option) {
      issues.push(`needsClarification.options.${index}: expected an object`);
      return undefined;
    }
    const id = firstString(option, ['id', 'key', 'value']) ?? `option-${index + 1}`;
    const label = firstString(option, ['label', 'title', 'description']);
    if (!label) issues.push(`needsClarification.options.${index}.label: missing option label`);
    const optionContext = ModelIntentNormalizationContextSchema.parse({
      ...context,
      modelReasoning: [
        context.modelReasoning,
        label,
        firstString(option, ['reasoning', 'rationale', 'description'])
      ].filter((value): value is string => Boolean(value)).join(' ')
    });
    return {
      id,
      label,
      intent: normalizeIntent(firstValue(option, ['intent', 'action']), optionContext, notes, issues, `needsClarification.options.${index}.intent`)
    };
  }).filter(Boolean) : [];

  return { question, options, ambiguityReason };
}

function normalizedConfidence(value: unknown, notes: string[], issues: string[]): number | undefined {
  const parsed = finiteNumber(value);
  if (parsed === undefined) {
    issues.push('confidence: expected a number between 0 and 1');
    return undefined;
  }
  if (parsed >= 0 && parsed <= 1) return parsed;
  if (parsed > 1 && parsed <= 100) {
    const normalized = parsed / 100;
    notes.push(`confidence:${parsed}→${normalized}`);
    return normalized;
  }
  issues.push(`confidence: ${parsed} is outside the supported range`);
  return undefined;
}

function zodIssues(error: z.ZodError): string[] {
  return error.issues.map(issue => `${issue.path.join('.') || 'root'}: ${issue.message}`);
}

function hasNonCanonicalParameterAlias(classification: z.infer<typeof IntentClassificationResultSchema>): boolean {
  const intents = [
    classification.intent,
    ...(classification.needsClarification?.options.map(option => option.intent) ?? [])
  ];
  return intents.some(intent => (
    intent?.type === 'parameter_change' && normalizeParameterName(intent.target) !== intent.target
  ));
}

export function normalizeModelModificationIntent(
  raw: unknown,
  rawContext: Partial<ModelIntentNormalizationContext> = {}
): ModelIntentNormalizationResult {
  const context = ModelIntentNormalizationContextSchema.parse(rawContext);
  const root = asObject(raw);
  if (!root) {
    return {
      status: 'invalid',
      invalidReasons: ['root: expected a JSON object'],
      normalizationNotes: []
    };
  }

  const direct = IntentClassificationResultSchema.safeParse(root);
  if (direct.success && !hasAlternateModelFields(root) && !hasNonCanonicalParameterAlias(direct.data)) {
    const classification = IntentClassificationResultSchema.parse({
      ...direct.data,
      provenance: {
        source: 'llm',
        model: context.model,
        disposition: 'accepted',
        normalizationNotes: [],
        invalidReasons: [],
        modelConfidence: direct.data.confidence,
        modelReasoning: direct.data.reasoning
      }
    });
    return { status: 'accepted', classification, normalizationNotes: [] };
  }

  const notes: string[] = [];
  const issues: string[] = [];
  const confidence = normalizedConfidence(firstValue(root, ['confidence', 'score', 'probability']), notes, issues);
  const reasoning = firstString(root, ['reasoning', 'rationale', 'explanation', 'reason']);
  if (!reasoning) issues.push('reasoning: expected a non-empty explanation');
  const semanticContext = ModelIntentNormalizationContextSchema.parse({
    ...context,
    ...(reasoning ? { modelReasoning: reasoning } : {})
  });

  const rawClarification = firstValue(root, ['needsClarification', 'needs_clarification', 'clarification']);
  const hasClarification = asObject(rawClarification) !== undefined;
  const normalized = {
    ...(hasClarification
      ? { needsClarification: normalizeClarification(rawClarification, semanticContext, reasoning ?? 'The model identified multiple plausible operations.', notes, issues) }
      : { intent: normalizeIntent(firstValue(root, ['intent', 'modification', 'action']), semanticContext, notes, issues, 'intent') }),
    confidence,
    reasoning,
    provenance: {
      source: 'llm',
      model: context.model,
      disposition: 'normalized',
      normalizationNotes: notes,
      invalidReasons: [],
      ...(confidence !== undefined ? { modelConfidence: confidence } : {}),
      ...(reasoning ? { modelReasoning: reasoning } : {})
    }
  };

  const canonical = IntentClassificationResultSchema.safeParse(normalized);
  if (!canonical.success) issues.push(...zodIssues(canonical.error));
  const invalidReasons = [...new Set(issues)];
  if (invalidReasons.length > 0 || !canonical.success) {
    return {
      status: 'invalid',
      invalidReasons: invalidReasons.length > 0 ? invalidReasons : ['root: normalization did not produce a canonical result'],
      normalizationNotes: notes,
      ...(confidence !== undefined ? { modelConfidence: confidence } : {}),
      ...(reasoning ? { modelReasoning: reasoning } : {})
    };
  }

  const normalizationNotes = notes.length > 0 ? notes : ['model payload was structurally normalized'];
  const classification = IntentClassificationResultSchema.parse({
    ...canonical.data,
    provenance: {
      ...canonical.data.provenance,
      normalizationNotes
    }
  });
  return { status: 'normalized', classification, normalizationNotes };
}
