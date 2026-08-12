import { afterEach, describe, expect, it } from 'vitest';
import {
  registerTransformGizmoPointerHitTest,
  transformGizmoClaimsPointer
} from './TransformGizmoPointerGuard';

let cleanup: (() => void) | null = null;

afterEach(() => {
  cleanup?.();
  cleanup = null;
});

describe('TransformGizmoPointerGuard', () => {
  it('lets the mounted gizmo claim handle coordinates ahead of scene meshes', () => {
    cleanup = registerTransformGizmoPointerHitTest(({ clientX, clientY }) => clientX === 42 && clientY === 24);

    expect(transformGizmoClaimsPointer({ clientX: 42, clientY: 24 })).toBe(true);
    expect(transformGizmoClaimsPointer({ clientX: 41, clientY: 24 })).toBe(false);
  });

  it('removes ownership when the mounted gizmo is disposed', () => {
    cleanup = registerTransformGizmoPointerHitTest(() => true);
    cleanup();
    cleanup = null;

    expect(transformGizmoClaimsPointer({ clientX: 42, clientY: 24 })).toBe(false);
  });

  it('does not let stale cleanup unregister a newer gizmo', () => {
    const cleanupFirst = registerTransformGizmoPointerHitTest(() => false);
    cleanup = registerTransformGizmoPointerHitTest(() => true);

    cleanupFirst();

    expect(transformGizmoClaimsPointer({ clientX: 0, clientY: 0 })).toBe(true);
  });

  it('rejects invalid pointer coordinates without invoking the hit test', () => {
    let calls = 0;
    cleanup = registerTransformGizmoPointerHitTest(() => {
      calls += 1;
      return true;
    });

    expect(transformGizmoClaimsPointer({ clientX: Number.NaN, clientY: 0 })).toBe(false);
    expect(calls).toBe(0);
  });
});
