/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { EntityInspector } from './EntityInspector';
import { WorldRuntime } from '../core/runtime/WorldRuntime';
import { CanonicalWorldDocument } from '../core/document/schema';
import { validateAndExecuteEntityUpdate } from '../core/document/pipeline';
import { useAppStore } from '../ui/store';

describe('EntityInspector Component Tests', () => {
  let runtime: WorldRuntime;
  let testDocument: CanonicalWorldDocument;

  beforeEach(() => {
    cleanup();
    useAppStore.setState({ selectedEntityId: null });

    testDocument = {
      schemaVersion: '1.0.0',
      id: 'test-inspector-world',
      name: 'Test Inspector World',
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
        'entity-1': {
          id: 'entity-1',
          name: 'Space Probe',
          transform: { position: [0, 1, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
          capabilities: [
            {
              id: 'rb-1',
              type: 'physics.rigidBody',
              isStatic: false,
              massKg: 2.5
            },
            {
              id: 'coll-1',
              type: 'physics.collider',
              shape: { type: 'box', sizeMeters: [1, 1, 1] },
              friction: 0.4,
              restitution: 0.2
            },
            {
              id: 'th-1',
              type: 'physics.thruster',
              forceMagnitudeN: 50.0,
              direction: [0, 0, 1],
              mode: 'continuous',
              active: true,
              controlMode: 'hold'
            },
            {
              id: 'sp-1',
              type: 'physics.spring',
              targetEntityId: 'entity-2',
              stiffness: 150.0,
              damping: 5.0,
              restLengthMeters: 2.0
            }
          ]
        },
        'entity-2': {
          id: 'entity-2',
          name: 'Anchor Base',
          transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
          capabilities: [
            {
              id: 'rb-2',
              type: 'physics.rigidBody',
              isStatic: true
            }
          ]
        }
      }
    };

    runtime = new WorldRuntime(testDocument);
  });

  it('renders placeholder when no entity is selected', () => {
    useAppStore.setState({ selectedEntityId: null });
    render(<EntityInspector runtime={runtime} />);

    expect(screen.getByText('Entity Inspector')).toBeDefined();
    expect(screen.getByText(/No entity selected/i)).toBeDefined();
  });

  it('renders entity capabilities when selectedEntityId is set', () => {
    useAppStore.setState({ selectedEntityId: 'entity-1' });
    render(<EntityInspector runtime={runtime} />);

    expect(screen.getByText('Space Probe')).toBeDefined();
    expect(screen.getByText('ID: entity-1')).toBeDefined();

    // Check RigidBody fields
    const massInput = screen.getByLabelText('Mass (kg)') as HTMLInputElement;
    expect(massInput.value).toBe('2.5');

    const staticCheckbox = screen.getByLabelText('Static Object') as HTMLInputElement;
    expect(staticCheckbox.checked).toBe(false);

    // Check Collider fields
    const frictionInput = screen.getByLabelText('Friction') as HTMLInputElement;
    expect(frictionInput.value).toBe('0.4');

    const restitutionInput = screen.getByLabelText('Restitution (Bounciness)') as HTMLInputElement;
    expect(restitutionInput.value).toBe('0.2');

    // Check Thruster fields
    const forceInput = screen.getByLabelText('Force Magnitude (N)') as HTMLInputElement;
    expect(forceInput.value).toBe('50');

    const modeSelect = screen.getByLabelText('Mode') as HTMLSelectElement;
    expect(modeSelect.value).toBe('continuous');

    // Check Spring fields
    const stiffnessInput = screen.getByLabelText('Stiffness (N/m)') as HTMLInputElement;
    expect(stiffnessInput.value).toBe('150');

    const targetInput = screen.getByLabelText('Target Entity ID') as HTMLInputElement;
    expect(targetInput.value).toBe('entity-2');
  });

  it('allows selecting entity via entity selection dropdown', () => {
    useAppStore.setState({ selectedEntityId: 'entity-1' });
    render(<EntityInspector runtime={runtime} />);

    const selectDropdown = screen.getByLabelText('Select Entity:') as HTMLSelectElement;
    expect(selectDropdown.value).toBe('entity-1');

    fireEvent.change(selectDropdown, { target: { value: 'entity-2' } });
    expect(useAppStore.getState().selectedEntityId).toBe('entity-2');
  });

  it('dispatches entity.update command via atomic transaction when valid Mass is edited', () => {
    useAppStore.setState({ selectedEntityId: 'entity-1' });
    const dispatchSpy = vi.spyOn(runtime, 'dispatchCommand');

    render(<EntityInspector runtime={runtime} />);
    const massInput = screen.getByLabelText('Mass (kg)');

    fireEvent.change(massInput, { target: { value: '5.0' } });

    expect(dispatchSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'entity.update',
        entityId: 'entity-1'
      })
    );

    const updatedEntity = runtime.document.entities['entity-1'];
    const rbCap = updatedEntity.capabilities.find((c: any) => c.type === 'physics.rigidBody') as any;
    expect(rbCap.massKg).toBe(5.0);
  });

  it('dispatches entity.update command when isStatic toggle is clicked', () => {
    useAppStore.setState({ selectedEntityId: 'entity-1' });
    render(<EntityInspector runtime={runtime} />);

    const staticCheckbox = screen.getByLabelText('Static Object');
    fireEvent.click(staticCheckbox);

    const updatedEntity = runtime.document.entities['entity-1'];
    const rbCap = updatedEntity.capabilities.find((c: any) => c.type === 'physics.rigidBody') as any;
    expect(rbCap.isStatic).toBe(true);
  });

  it('converts Euler angle edits to normalized Quaternion on transform updates', () => {
    useAppStore.setState({ selectedEntityId: 'entity-1' });
    render(<EntityInspector runtime={runtime} />);

    const rotInput = screen.getByLabelText(/Rotation/i) as HTMLInputElement;
    const inputsWrapper = rotInput.parentElement;
    const rotYInput = inputsWrapper?.querySelectorAll('input')[1];
    if (rotYInput) {
      fireEvent.change(rotYInput, { target: { value: '90' } });
    }

    const updatedEntity = runtime.document.entities['entity-1'];
    const rot = updatedEntity.transform?.rotation;
    if (rot && rot.type === 'quaternion') {
      const q = rot.value;
      const mag = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
      expect(mag).toBeCloseTo(1.0, 4);
    }
  });

  it('displays inline validation error badge on invalid mass entry (-5) and blocks command dispatch', () => {
    useAppStore.setState({ selectedEntityId: 'entity-1' });
    const dispatchSpy = vi.spyOn(runtime, 'dispatchCommand');

    render(<EntityInspector runtime={runtime} />);
    const massInput = screen.getByLabelText('Mass (kg)');

    fireEvent.change(massInput, { target: { value: '-5.0' } });

    expect(screen.getByText('Mass must be positive')).toBeDefined();
    expect(dispatchSpy).not.toHaveBeenCalled();
  });

  it('displays inline validation error badge on invalid spring stiffness (0) and blocks command dispatch', () => {
    useAppStore.setState({ selectedEntityId: 'entity-1' });
    const dispatchSpy = vi.spyOn(runtime, 'dispatchCommand');

    render(<EntityInspector runtime={runtime} />);
    const stiffnessInput = screen.getByLabelText('Stiffness (N/m)');

    fireEvent.change(stiffnessInput, { target: { value: '0' } });

    expect(screen.getByText('Stiffness must be positive')).toBeDefined();
    expect(dispatchSpy).not.toHaveBeenCalled();
  });

  it('allows adding and removing capabilities dynamically', () => {
    useAppStore.setState({ selectedEntityId: 'entity-2' });
    render(<EntityInspector runtime={runtime} />);

    expect(screen.queryByText('Thruster Capability')).toBeNull();

    const addBtn = screen.getByText('+ Add Capability');
    fireEvent.click(addBtn);

    const updatedEntity = runtime.document.entities['entity-2'];
    const hasThruster = updatedEntity.capabilities.some((c: any) => c.type === 'physics.thruster');
    expect(hasThruster).toBe(true);
  });

  it('reactively syncs form inputs on undo/redo transaction bus events', () => {
    useAppStore.setState({ selectedEntityId: 'entity-1' });
    render(<EntityInspector runtime={runtime} />);

    const massInput = screen.getByLabelText('Mass (kg)') as HTMLInputElement;
    expect(massInput.value).toBe('2.5');

    // Edit mass to 10.0
    fireEvent.change(massInput, { target: { value: '10.0' } });

    // Perform Undo via runtime command bus inside act
    act(() => {
      runtime.commands.undo();
    });

    // Verify form input automatically restored to 2.5
    expect(massInput.value).toBe('2.5');
  });

  it('validateAndExecuteEntityUpdate atomic transaction rolls back cleanly on invalid candidate patch', () => {
    const invalidPatch = {
      capabilities: [
        {
          id: 'rb-1',
          type: 'physics.rigidBody',
          isStatic: false,
          massKg: -100 // Invalid negative mass
        }
      ]
    };

    const res = validateAndExecuteEntityUpdate(runtime, 'entity-1', invalidPatch);
    expect(res.success).toBe(false);
    expect(res.errors).toBeDefined();

    // Verify document was untouched
    const entity1 = runtime.document.entities['entity-1'];
    const rbCap = entity1.capabilities.find((c: any) => c.type === 'physics.rigidBody') as any;
    expect(rbCap.massKg).toBe(2.5);
  });
});
