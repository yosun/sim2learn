export interface TransformGizmoPointerPosition {
  clientX: number;
  clientY: number;
}

export type TransformGizmoPointerHitTest = (pointer: TransformGizmoPointerPosition) => boolean;

interface HitTestRegistration {
  hitTest: TransformGizmoPointerHitTest;
}

let activeRegistration: HitTestRegistration | null = null;

/**
 * Registers the currently mounted edit gizmo as a high-priority pointer target.
 *
 * TransformControls listens directly on the canvas DOM element while entity
 * selection is dispatched through React Three Fiber. This small arbitration
 * boundary lets both event systems agree that a visible gizmo handle owns the
 * pointer before a mesh behind it can change selection.
 */
export function registerTransformGizmoPointerHitTest(hitTest: TransformGizmoPointerHitTest): () => void {
  const registration = { hitTest };
  activeRegistration = registration;

  return () => {
    if (activeRegistration === registration) {
      activeRegistration = null;
    }
  };
}

export function transformGizmoClaimsPointer(pointer: TransformGizmoPointerPosition): boolean {
  if (!activeRegistration || !Number.isFinite(pointer.clientX) || !Number.isFinite(pointer.clientY)) {
    return false;
  }

  return activeRegistration.hitTest(pointer);
}
