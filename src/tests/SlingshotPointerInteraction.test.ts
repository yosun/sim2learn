import { describe, it, expect, beforeEach } from 'vitest';
import { WorldRuntime } from '../core/runtime/WorldRuntime';
import { RapierPhysicsAdapter } from '../adapters/physics/RapierPhysicsAdapter';
import angryBirdsWorld from '../worlds/angry-birds/angry-birds.world.json';
import { estimatePointerReleaseVelocity } from '../adapters/input/DirectManipulation';

import { migrateWorldDocument, validateWorldDocument, normalizeWorldDocument } from '../core/document/pipeline';

describe('Slingshot Pointer & Physics Interaction', () => {
  let runtime: WorldRuntime;
  let adapter: RapierPhysicsAdapter;

  beforeEach(async () => {
    adapter = new RapierPhysicsAdapter();
    await adapter.initialize();
    const migrated = migrateWorldDocument(angryBirdsWorld as any);
    const normalized = normalizeWorldDocument(validateWorldDocument(migrated));
    runtime = new WorldRuntime(normalized.document);
    runtime.setPhysicsAdapter(adapter);
  });

  it('damps angular velocity and bypasses spring force during active mouse drag', () => {
    const entityId = 'bird-red';
    
    // Set initial angular velocity on bird-red
    const state = adapter.getPhysicsState(entityId);
    expect(state).toBeDefined();
    adapter.setPhysicsState(entityId, {
      ...state!,
      angularVelocity: [50, 50, 50]
    });

    // Start mouse drag
    adapter.setMouseDragTarget(entityId, [-8, 2.6, 0], 600);

    // Step physics
    adapter.step(1 / 60);

    // Angular velocity should be heavily damped
    const updatedState = adapter.getPhysicsState(entityId);
    expect(updatedState).toBeDefined();
    const [wx, wy, wz] = updatedState!.angularVelocity;
    expect(Math.hypot(wx, wy, wz)).toBeLessThan(10); // significantly reduced from 50
  });

  it('detaches spring capability upon slingshot launch via entity.update command', () => {
    const entityId = 'bird-red';
    const entityBefore = runtime.document.entities[entityId];
    expect(entityBefore.capabilities.some((c: any) => c.type === 'physics.spring')).toBe(true);

    // Dispatch release update command as done by PhysicsPointerInteraction
    const remainingCaps = entityBefore.capabilities.filter((c: any) => c.type !== 'physics.spring');
    runtime.dispatchCommand({
      type: 'entity.update',
      entityId,
      patch: { capabilities: remainingCaps }
    });

    const entityAfter = runtime.document.entities[entityId];
    expect(entityAfter.capabilities.some((c: any) => c.type === 'physics.spring')).toBe(false);
  });

  it('holds a movable body kinematically and restores dynamic physics on release', () => {
    const entityId = 'pig-target';
    const otherBodyId = 'wood-left';
    const otherBodyState = adapter.getPhysicsState(otherBodyId)!;
    adapter.setPhysicsState(otherBodyId, {
      ...otherBodyState,
      position: [0, 10, 0],
      linearVelocity: [0, 0, 0]
    });
    expect(adapter.beginDirectManipulation(entityId)).toBe(true);
    expect(adapter.getDirectManipulationTarget(entityId)).toBeDefined();

    adapter.updateDirectManipulation(entityId, [2, 5, 0]);
    adapter.step(1 / 60);
    expect(adapter.getTransform(entityId)?.position[0]).toBeCloseTo(2, 3);
    expect(adapter.getTransform(entityId)?.position[1]).toBeCloseTo(5, 3);
    expect(adapter.getTransform(otherBodyId)!.position[1]).toBeLessThan(10);

    adapter.endDirectManipulation(entityId, [4, 1, 0]);
    expect(adapter.getDirectManipulationTarget(entityId)).toBeUndefined();
    expect(adapter.getVelocity(entityId)).toEqual([4, 1, 0]);

    const releasedAt = adapter.getTransform(entityId)!.position[0];
    adapter.step(1 / 60);
    expect(adapter.getTransform(entityId)!.position[0]).toBeGreaterThan(releasedAt);
  });

  it('refuses to directly manipulate fixed bodies', () => {
    expect(adapter.beginDirectManipulation('ground-plane')).toBe(false);
    expect(adapter.getDirectManipulationTarget('ground-plane')).toBeUndefined();
  });

  it('derives a bounded learner throw from recent pointer motion', () => {
    expect(estimatePointerReleaseVelocity([
      { position: [0, 0, 0], timeMs: 100 },
      { position: [1, 0.5, 0], timeMs: 200 }
    ])).toEqual([10, 5, 0]);

    const bounded = estimatePointerReleaseVelocity([
      { position: [0, 0, 0], timeMs: 100 },
      { position: [100, 0, 0], timeMs: 200 }
    ]);
    expect(Math.hypot(...bounded)).toBeCloseTo(12, 5);
    expect(estimatePointerReleaseVelocity([
      { position: [1, 1, 1], timeMs: 100 },
      { position: [1, 1, 1], timeMs: 300 }
    ])).toEqual([0, 0, 0]);
  });
});
