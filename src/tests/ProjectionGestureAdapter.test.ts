import { describe, expect, it } from 'vitest';
import angryBirdsWorld from '../worlds/angry-birds/angry-birds.world.json';
import inclineWorld from '../worlds/skateboard-incline/skateboard.world.json';
import {
  ProjectionGestureAffordance,
  ProjectionGestureAffordanceSchema
} from '../core/document/schema';
import { normalizeWorldDocument, validateSemanticCompatibility, validateWorldDocument } from '../core/document/pipeline';
import {
  buildProjectionGestureCommand,
  projectionGestureFrictionValue,
  projectionGestureMagnitude,
  projectionGestureScreenVector
} from '../adapters/input/ProjectionGestureAdapter';
import { WorldPlanner } from '../core/ai/WorldPlanner';
import { WorldBuilder } from '../core/ai/WorldBuilder';

function canonical(raw: unknown) {
  const validated = validateWorldDocument(raw);
  validateSemanticCompatibility(validated);
  return normalizeWorldDocument(validated).document;
}

function projectionAffordance(raw: unknown): ProjectionGestureAffordance {
  return ProjectionGestureAffordanceSchema.parse(raw);
}

describe('projection-space gesture contract', () => {
  it('validates authored Angry Birds and incline gestures with semantic targets', () => {
    const angry = canonical(angryBirdsWorld);
    const incline = canonical(inclineWorld);

    expect(angry.entities['bird-red'].affordances?.[0]?.type).toBe('projection-gesture');
    expect(incline.entities['ramp-1'].affordances?.some(affordance => affordance.type === 'projection-gesture')).toBe(true);
  });

  it('rejects a vector action without explicit physical speed semantics', () => {
    expect(() => projectionAffordance({
      id: 'invalid-launch',
      type: 'projection-gesture',
      targetEntityId: 'body',
      anchorEntityId: 'body',
      anchorSpace: 'entity-local',
      anchorOffsetMeters: [0, 0, 0],
      gesture: { kind: 'vector', axis: 'free', maxScreenDistancePixels: 180 },
      action: { type: 'set-linear-velocity', response: 'opposes-drag', releaseSpring: false, consumeAfterCommit: false },
      feedback: { label: 'Launch', instruction: 'Drag', color: '#fff', valueUnit: 'm/s' }
    })).toThrow();
  });

  it('turns a backward screen vector into a canonical velocity update and spring release', () => {
    const document = canonical(angryBirdsWorld);
    const affordance = projectionAffordance(document.entities['bird-red'].affordances?.[0]);
    const trace = { origin: { x: 200, y: 100 }, points: [{ x: 100, y: 100 }] };

    expect(projectionGestureScreenVector(affordance, trace)).toEqual({ x: 100, y: 0 });
    expect(projectionGestureMagnitude(affordance, trace)).toBeCloseTo(100 / 190);

    const command = buildProjectionGestureCommand(affordance, document, trace, [1, 0, 0]);
    expect(command.type).toBe('entity.update');
    if (command.type !== 'entity.update') throw new Error('expected entity.update');
    const capabilities = command.patch.capabilities;
    expect(Array.isArray(capabilities)).toBe(true);
    const capabilityList = capabilities as typeof document.entities['bird-red']['capabilities'];
    expect(capabilityList.some(capability => capability.type === 'physics.spring')).toBe(false);
    expect(command.patch.affordances).toEqual([]);
    const rigidBody = capabilityList.find(capability => capability.type === 'physics.rigidBody');
    expect(rigidBody?.type === 'physics.rigidBody' ? rigidBody.linearVelocity?.[0] : undefined).toBeCloseTo(14.7368, 3);
  });

  it('maps a vertical pull to bounded, undoable collider friction', () => {
    const document = canonical(inclineWorld);
    const raw = document.entities['ramp-1'].affordances?.find(affordance => affordance.type === 'projection-gesture');
    const affordance = projectionAffordance(raw);
    const trace = { origin: { x: 300, y: 300 }, points: [{ x: 300, y: 230 }] };

    expect(projectionGestureFrictionValue(affordance, trace, 0.05)).toBeCloseTo(0.645, 3);
    const command = buildProjectionGestureCommand(affordance, document, trace, [0, 1, 0]);
    expect(command.type).toBe('interaction.commit');
    if (command.type !== 'interaction.commit') throw new Error('expected interaction.commit');
    expect(command.result.value).toBeCloseTo(0.645, 3);
    expect(command.result.previousValue).toBe(0.05);
  });

  it.each(['single pendulum', 'triple pendulum', 'three-link robot arm', 'linked hanging chain', 'spring-linked articulated body'])(
    'authors the same trace interaction for %s through the generic assembly builder',
    prompt => {
      const { document } = WorldBuilder.buildWorldFromPlan(WorldPlanner.parseCompositionalIntent(prompt));
      const gesture = Object.values(document.entities).flatMap(entity => entity.affordances || [])
        .find(affordance => affordance.type === 'projection-gesture');
      expect(gesture?.type).toBe('projection-gesture');
      if (gesture?.type !== 'projection-gesture') throw new Error('expected projection gesture');
      expect(gesture.gesture.kind).toBe('path');
      expect(gesture.action.type).toBe('set-linear-velocity');
      expect(gesture.anchorEntityId).not.toBe(gesture.targetEntityId);
      expect(gesture.anchorEntityId).toMatch(/node-\d+$/);
      expect(gesture.targetEntityId).toMatch(/link-\d+$/);
    }
  );
});
