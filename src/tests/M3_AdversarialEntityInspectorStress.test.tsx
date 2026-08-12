/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { EntityInspector } from '../components/EntityInspector';
import { WorldRuntime } from '../core/runtime/WorldRuntime';
import { CanonicalWorldDocument } from '../core/document/schema';
import { validateAndExecuteEntityUpdate } from '../core/document/pipeline';
import { useAppStore } from '../ui/store';

describe('M3 Adversarial Stress Test Suite: EntityInspector UI, Validation Badges & Transaction Integrity', () => {
  let runtime: WorldRuntime;
  let testDocument: CanonicalWorldDocument;

  beforeEach(() => {
    cleanup();
    useAppStore.setState({ selectedEntityId: null });

    testDocument = {
      schemaVersion: '1.0.0',
      id: 'stress-inspector-world',
      name: 'Adversarial Inspector World',
      version: 1,
      regime: 'macroscopic.mechanics',
      regimeConfig: {
        type: 'macroscopic.mechanics',
        gravity: [0, -9.81, 0],
        defaultFrictionCoefficient: 0.3,
        airResistanceCoefficient: 0.0,
        defaultRestitution: 0.5
      },
      entities: {
        'entity-alpha': {
          id: 'entity-alpha',
          name: 'Alpha Satellite',
          transform: { position: [1, 2, 3], rotation: { type: 'quaternion', value: [0, 0, 0, 1] }, scale: [1, 1, 1] },
          capabilities: [
            {
              id: 'rb-alpha',
              type: 'physics.rigidBody',
              isStatic: false,
              massKg: 10.0
            },
            {
              id: 'coll-alpha',
              type: 'physics.collider',
              shape: { type: 'box', sizeMeters: [2, 2, 2] },
              friction: 0.5,
              restitution: 0.3
            },
            {
              id: 'th-alpha',
              type: 'physics.thruster',
              forceMagnitudeN: 100.0,
              direction: [0, 1, 0],
              mode: 'continuous',
              active: true,
              controlMode: 'hold'
            },
            {
              id: 'sp-alpha',
              type: 'physics.spring',
              targetEntityId: 'entity-beta',
              stiffness: 250.0,
              damping: 10.0,
              restLengthMeters: 5.0
            }
          ]
        },
        'entity-beta': {
          id: 'entity-beta',
          name: 'Beta Station',
          transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
          capabilities: [
            {
              id: 'rb-beta',
              type: 'physics.rigidBody',
              isStatic: true,
              massKg: 50.0
            }
          ]
        }
      }
    };

    runtime = new WorldRuntime(testDocument);
  });

  /* ===================================================================
   * CATEGORY 1: EXHAUSTIVE INPUT VALIDATION & UI ERROR BADGES
   * =================================================================== */

  describe('Category 1: Exhaustive UI Input Validation & Error Badges', () => {
    it('blocks negative and zero mass values and renders mass error badge', () => {
      useAppStore.setState({ selectedEntityId: 'entity-alpha' });
      const dispatchSpy = vi.spyOn(runtime, 'dispatchCommand');
      render(<EntityInspector runtime={runtime} />);

      const massInput = screen.getByLabelText('Mass (kg)');

      // Test negative mass
      fireEvent.change(massInput, { target: { value: '-10.5' } });
      expect(screen.getByText('Mass must be positive')).toBeDefined();
      expect(dispatchSpy).not.toHaveBeenCalled();

      // Test zero mass
      fireEvent.change(massInput, { target: { value: '0' } });
      expect(screen.getByText('Mass must be positive')).toBeDefined();
      expect(dispatchSpy).not.toHaveBeenCalled();

      // Verify document mass remains untouched (10.0)
      const rbCap = runtime.document.entities['entity-alpha'].capabilities.find(c => c.type === 'physics.rigidBody') as any;
      expect(rbCap.massKg).toBe(10.0);

      // Verify clearing error when valid positive mass entered
      fireEvent.change(massInput, { target: { value: '15.0' } });
      expect(screen.queryByText('Mass must be positive')).toBeNull();
      expect(dispatchSpy).toHaveBeenCalled();
      const updatedRbCap = runtime.document.entities['entity-alpha'].capabilities.find(c => c.type === 'physics.rigidBody') as any;
      expect(updatedRbCap.massKg).toBe(15.0);
    });

    it('blocks negative friction values and renders friction error badge', () => {
      useAppStore.setState({ selectedEntityId: 'entity-alpha' });
      const dispatchSpy = vi.spyOn(runtime, 'dispatchCommand');
      render(<EntityInspector runtime={runtime} />);

      const frictionInput = screen.getByLabelText('Friction');

      fireEvent.change(frictionInput, { target: { value: '-0.5' } });
      expect(screen.getByText('Friction must be non-negative')).toBeDefined();
      expect(dispatchSpy).not.toHaveBeenCalled();

      // Valid zero friction should pass
      fireEvent.change(frictionInput, { target: { value: '0.0' } });
      expect(screen.queryByText('Friction must be non-negative')).toBeNull();
      expect(dispatchSpy).toHaveBeenCalled();
    });

    it('blocks invalid restitution (<0 or >1) and renders restitution error badge', () => {
      useAppStore.setState({ selectedEntityId: 'entity-alpha' });
      const dispatchSpy = vi.spyOn(runtime, 'dispatchCommand');
      render(<EntityInspector runtime={runtime} />);

      const restitutionInput = screen.getByLabelText('Restitution (Bounciness)');

      // Test < 0
      fireEvent.change(restitutionInput, { target: { value: '-0.1' } });
      expect(screen.getByText('Restitution must be between 0.0 and 1.0')).toBeDefined();
      expect(dispatchSpy).not.toHaveBeenCalled();

      // Test > 1
      fireEvent.change(restitutionInput, { target: { value: '1.5' } });
      expect(screen.getByText('Restitution must be between 0.0 and 1.0')).toBeDefined();
      expect(dispatchSpy).not.toHaveBeenCalled();

      // Valid restitution 0.8
      fireEvent.change(restitutionInput, { target: { value: '0.8' } });
      expect(screen.queryByText('Restitution must be between 0.0 and 1.0')).toBeNull();
      expect(dispatchSpy).toHaveBeenCalled();
    });

    it('blocks negative thruster force and renders thrusterForce error badge', () => {
      useAppStore.setState({ selectedEntityId: 'entity-alpha' });
      const dispatchSpy = vi.spyOn(runtime, 'dispatchCommand');
      render(<EntityInspector runtime={runtime} />);

      const forceInput = screen.getByLabelText('Force Magnitude (N)');

      fireEvent.change(forceInput, { target: { value: '-50' } });
      expect(screen.getByText('Force magnitude must be non-negative')).toBeDefined();
      expect(dispatchSpy).not.toHaveBeenCalled();
    });

    it('blocks zero vector for thruster direction and renders thrusterDir error badge', () => {
      useAppStore.setState({ selectedEntityId: 'entity-alpha' });
      const dispatchSpy = vi.spyOn(runtime, 'dispatchCommand');
      const { container } = render(<EntityInspector runtime={runtime} />);

      const dirY = container.querySelector('#input-thruster-dir-y') as HTMLInputElement;
      expect(dirY).not.toBeNull();

      // Change Y from 1 to 0 (making direction [0, 0, 0])
      fireEvent.change(dirY, { target: { value: '0' } });
      expect(screen.getByText('Direction vector must be non-zero')).toBeDefined();
      expect(dispatchSpy).not.toHaveBeenCalled();
    });

    it('blocks spring target set to self and renders springTarget error badge', () => {
      useAppStore.setState({ selectedEntityId: 'entity-alpha' });
      const dispatchSpy = vi.spyOn(runtime, 'dispatchCommand');
      render(<EntityInspector runtime={runtime} />);

      const springTargetInput = screen.getByLabelText('Target Entity ID');

      fireEvent.change(springTargetInput, { target: { value: 'entity-alpha' } });
      expect(screen.getByText('Spring target cannot be self')).toBeDefined();
      expect(dispatchSpy).not.toHaveBeenCalled();
    });

    it('blocks non-positive spring stiffness and non-negative damping/length', () => {
      useAppStore.setState({ selectedEntityId: 'entity-alpha' });
      render(<EntityInspector runtime={runtime} />);

      const stiffnessInput = screen.getByLabelText('Stiffness (N/m)');
      fireEvent.change(stiffnessInput, { target: { value: '-10' } });
      expect(screen.getByText('Stiffness must be positive')).toBeDefined();

      const dampingInput = screen.getByLabelText('Damping (N·s/m)');
      fireEvent.change(dampingInput, { target: { value: '-2' } });
      expect(screen.getByText('Damping must be non-negative')).toBeDefined();

      const restLengthInput = screen.getByLabelText('Rest Length (m)');
      fireEvent.change(restLengthInput, { target: { value: '-1' } });
      expect(screen.getByText('Rest length must be non-negative')).toBeDefined();
    });

    it('clears error badges when switching selected entities', () => {
      useAppStore.setState({ selectedEntityId: 'entity-alpha' });
      const { rerender } = render(<EntityInspector runtime={runtime} />);

      const massInput = screen.getByLabelText('Mass (kg)');
      fireEvent.change(massInput, { target: { value: '-100' } });
      expect(screen.getByText('Mass must be positive')).toBeDefined();

      // Switch to entity-beta
      act(() => {
        useAppStore.setState({ selectedEntityId: 'entity-beta' });
      });
      rerender(<EntityInspector runtime={runtime} />);

      // Error badge should be cleared for entity-beta
      expect(screen.queryByText('Mass must be positive')).toBeNull();
    });
  });

  /* ===================================================================
   * CATEGORY 2: ATOMIC CANDIDATE PATCH VALIDATION & ROLLBACK
   * =================================================================== */

  describe('Category 2: Atomic Candidate Patch Validation & Rollback', () => {
    it('rejects invalid candidate patch with negative mass and keeps document untouched', () => {
      const initialDoc = structuredClone(runtime.document);

      const res = validateAndExecuteEntityUpdate(runtime, 'entity-alpha', {
        capabilities: [
          {
            id: 'rb-alpha',
            type: 'physics.rigidBody',
            isStatic: false,
            massKg: -999.0
          }
        ]
      });

      expect(res.success).toBe(false);
      expect(res.errors).toBeDefined();
      expect(res.errors!.length).toBeGreaterThan(0);

      // Verify exact deep document equality
      expect(runtime.document).toEqual(initialDoc);
    });

    it('rejects candidate patch with NaN transform position and preserves runtime state', () => {
      const initialDoc = structuredClone(runtime.document);

      const res = validateAndExecuteEntityUpdate(runtime, 'entity-alpha', {
        transform: {
          position: [NaN, 0, 0],
          rotation: { type: 'quaternion', value: [0, 0, 0, 1] }
        }
      });

      expect(res.success).toBe(false);
      expect(runtime.document).toEqual(initialDoc);
    });

    it('rejects candidate patch with zero quaternion [0,0,0,0] and preserves runtime state', () => {
      const initialDoc = structuredClone(runtime.document);

      const res = validateAndExecuteEntityUpdate(runtime, 'entity-alpha', {
        transform: {
          position: [1, 2, 3],
          rotation: { type: 'quaternion', value: [0, 0, 0, 0] }
        }
      });

      expect(res.success).toBe(false);
      expect(runtime.document).toEqual(initialDoc);
    });

    it('rejects candidate patch targeting a non-existent entity ID', () => {
      const initialDoc = structuredClone(runtime.document);

      const res = validateAndExecuteEntityUpdate(runtime, 'ghost-entity-999', {
        name: 'Ghost'
      });

      expect(res.success).toBe(false);
      expect(res.errors).toContain('Entity ghost-entity-999 not found');
      expect(runtime.document).toEqual(initialDoc);
    });

    it('rejects candidate patch with malformed capability type', () => {
      const initialDoc = structuredClone(runtime.document);

      const res = validateAndExecuteEntityUpdate(runtime, 'entity-alpha', {
        capabilities: [
          {
            id: 'bogus-1',
            type: 'invalid.capabilityType' as any
          }
        ]
      });

      expect(res.success).toBe(false);
      expect(runtime.document).toEqual(initialDoc);
    });
  });

  /* ===================================================================
   * CATEGORY 3: EULER-TO-QUATERNION NORMALIZATION & ROTATION EDITS
   * =================================================================== */

  describe('Category 3: Euler-to-Quaternion Normalization & Rotation Edits', () => {
    it('always produces unit quaternions (|q| = 1) across various extreme Euler angles', () => {
      useAppStore.setState({ selectedEntityId: 'entity-alpha' });
      render(<EntityInspector runtime={runtime} />);

      const rotInput = screen.getByLabelText(/Rotation/i) as HTMLInputElement;
      const inputsWrapper = rotInput.parentElement;
      const inputs = inputsWrapper!.querySelectorAll('input');

      const testEulerTriplets = [
        ['45', '45', '45'],
        ['90', '180', '-90'],
        ['360', '720', '-180'],
        ['0.001', '0.002', '0.003'],
        ['-45', '-90', '135']
      ];

      for (const [p, y, r] of testEulerTriplets) {
        fireEvent.change(inputs[0], { target: { value: p } });
        fireEvent.change(inputs[1], { target: { value: y } });
        fireEvent.change(inputs[2], { target: { value: r } });

        const updatedEntity = runtime.document.entities['entity-alpha'];
        const rot = updatedEntity.transform?.rotation;
        if (rot?.type === 'quaternion' && Array.isArray(rot.value)) {
          const quat = rot.value;
          const norm = Math.sqrt(quat[0] ** 2 + quat[1] ** 2 + quat[2] ** 2 + quat[3] ** 2);
          expect(norm).toBeCloseTo(1.0, 5);
        }
      }
    });
  });

  /* ===================================================================
   * CATEGORY 4: RAPID UNDO / REDO CYCLES & FORM RECTIFICATION
   * =================================================================== */

  describe('Category 4: Rapid Undo/Redo Cycles & Form Rectification', () => {
    it('handles 20 rapid sequential edits followed by 20 rapid undos and 20 redos', () => {
      useAppStore.setState({ selectedEntityId: 'entity-alpha' });
      render(<EntityInspector runtime={runtime} />);

      const initialMass = 10.0;
      const massInput = screen.getByLabelText('Mass (kg)') as HTMLInputElement;
      expect(massInput.value).toBe('10');

      // Perform 20 rapid mass updates (from 11 to 30)
      for (let i = 1; i <= 20; i++) {
        fireEvent.change(massInput, { target: { value: (10 + i).toString() } });
        const rbCap = runtime.document.entities['entity-alpha'].capabilities.find(c => c.type === 'physics.rigidBody') as any;
        expect(rbCap.massKg).toBe(10 + i);
      }

      // Verify mass value is 30 in form and document
      expect(massInput.value).toBe('30');

      // Rapidly undo 20 times inside act
      act(() => {
        for (let i = 0; i < 20; i++) {
          runtime.commands.undo();
        }
      });

      // Verify mass restored to initial 10 in form and document
      expect(massInput.value).toBe('10');
      const rbCapRestored = runtime.document.entities['entity-alpha'].capabilities.find(c => c.type === 'physics.rigidBody') as any;
      expect(rbCapRestored.massKg).toBe(initialMass);

      // Rapidly redo 20 times inside act
      act(() => {
        for (let i = 0; i < 20; i++) {
          runtime.commands.redo();
        }
      });

      // Verify mass restored to 30 in form and document
      expect(massInput.value).toBe('30');
      const rbCapRedone = runtime.document.entities['entity-alpha'].capabilities.find(c => c.type === 'physics.rigidBody') as any;
      expect(rbCapRedone.massKg).toBe(30);
    });

    it('does not throw when undoing beyond stack boundary (empty history)', () => {
      useAppStore.setState({ selectedEntityId: 'entity-alpha' });
      render(<EntityInspector runtime={runtime} />);

      expect(() => {
        act(() => {
          runtime.commands.undo();
          runtime.commands.undo();
          runtime.commands.undo();
        });
      }).not.toThrow();

      const massInput = screen.getByLabelText('Mass (kg)') as HTMLInputElement;
      expect(massInput.value).toBe('10');
    });

    it('maintains document integrity during rapid undo/redo across multiple capability additions/removals', () => {
      useAppStore.setState({ selectedEntityId: 'entity-beta' });
      render(<EntityInspector runtime={runtime} />);

      // Initial caps length for beta is 1 (rigidBody)
      expect(runtime.document.entities['entity-beta'].capabilities.length).toBe(1);

      // Add capability (thruster)
      const addBtn = screen.getByText('+ Add Capability');
      fireEvent.click(addBtn);
      expect(runtime.document.entities['entity-beta'].capabilities.length).toBe(2);

      // Undo capability addition
      act(() => {
        runtime.commands.undo();
      });
      expect(runtime.document.entities['entity-beta'].capabilities.length).toBe(1);

      // Redo capability addition
      act(() => {
        runtime.commands.redo();
      });
      expect(runtime.document.entities['entity-beta'].capabilities.length).toBe(2);
    });
  });

  /* ===================================================================
   * CATEGORY 5: EDGE CASES & STRESS CONDITIONS
   * =================================================================== */

  describe('Category 5: Edge Cases & Advanced Stress Conditions', () => {
    it('gracefully ignores NaN / empty string input in numeric position, rotation, and scale fields', () => {
      useAppStore.setState({ selectedEntityId: 'entity-alpha' });
      const dispatchSpy = vi.spyOn(runtime, 'dispatchCommand');
      const { container } = render(<EntityInspector runtime={runtime} />);

      const posXInput = container.querySelector('#input-pos-x') as HTMLInputElement;

      // Dispatch invalid string "abc" or empty string ""
      fireEvent.change(posXInput, { target: { value: 'abc' } });
      expect(dispatchSpy).not.toHaveBeenCalled();
      expect(runtime.document.entities['entity-alpha'].transform?.position?.[0]).toBe(1);

      fireEvent.change(posXInput, { target: { value: '' } });
      expect(dispatchSpy).not.toHaveBeenCalled();
      expect(runtime.document.entities['entity-alpha'].transform?.position?.[0]).toBe(1);
    });

    it('handles entity stripped of all capabilities without crashing UI', () => {
      useAppStore.setState({ selectedEntityId: 'entity-beta' });
      render(<EntityInspector runtime={runtime} />);

      // Remove the only capability on entity-beta
      const removeBtn = screen.getByText('Remove');
      fireEvent.click(removeBtn);

      expect(runtime.document.entities['entity-beta'].capabilities.length).toBe(0);
      expect(screen.getByText('Beta Station')).toBeDefined();
      expect(screen.queryByText('RigidBody Capability')).toBeNull();
    });

    it('surfaces bug: changing physics regime dropdown dispatches invalid parameter.set observableId regime', () => {
      useAppStore.setState({ selectedEntityId: 'entity-alpha' });
      render(<EntityInspector runtime={runtime} />);

      const regimeSelect = screen.getByLabelText('Physics Regime') as HTMLSelectElement;
      expect(regimeSelect.value).toBe('macroscopic.mechanics');

      // Attempting to change physics regime via dispatchCommand dispatches parameter.set with observableId 'regime'
      // which throws 'Error: Observable regime not found' because 'regime' is not registered in ObservableGraph
      expect(() => {
        runtime.dispatchCommand({
          type: 'parameter.set',
          observableId: 'regime',
          value: 'electromagnetism'
        });
      }).toThrow(/Observable regime not found/);
    });

    it('correctly syncs UI when undoing an edit performed on Entity A while inspecting Entity B', () => {
      // 1. Edit Entity Alpha mass to 50
      useAppStore.setState({ selectedEntityId: 'entity-alpha' });
      const { rerender } = render(<EntityInspector runtime={runtime} />);
      const massInputAlpha = screen.getByLabelText('Mass (kg)');
      fireEvent.change(massInputAlpha, { target: { value: '50.0' } });

      // 2. Switch UI selection to Entity Beta
      act(() => {
        useAppStore.setState({ selectedEntityId: 'entity-beta' });
      });
      rerender(<EntityInspector runtime={runtime} />);
      expect(screen.getByText('Beta Station')).toBeDefined();

      // 3. Undo edit while on Entity Beta
      act(() => {
        runtime.commands.undo();
      });

      // 4. Switch back to Entity Alpha
      act(() => {
        useAppStore.setState({ selectedEntityId: 'entity-alpha' });
      });
      rerender(<EntityInspector runtime={runtime} />);

      // Verify Entity Alpha mass is restored to 10
      const massInputAlphaRestored = screen.getByLabelText('Mass (kg)') as HTMLInputElement;
      expect(massInputAlphaRestored.value).toBe('10');
    });
  });
});

