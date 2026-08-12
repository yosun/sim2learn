import { useState, useEffect, useCallback } from 'react';
import { WorldRuntime } from '../core/runtime/WorldRuntime';
import { useAppStore } from '../ui/store';
import {
  RigidBodyCapability,
  ColliderCapability,
  ThrusterCapability,
  SpringCapability,
  ElectricChargeCapability,
  MolecularBondCapability,
  EntityDefinition,
  Capability,
  RegimeType,
  RegimeConfigSchema
} from '../core/document/schema';
import { validateAndExecuteEntityUpdate, eulerToQuaternionXYZ } from '../core/document/pipeline';
import './EntityInspector.css';

export interface EntityInspectorProps {
  runtime: WorldRuntime;
  className?: string;
}

export function EntityInspector({ runtime, className = '' }: EntityInspectorProps) {
  const { selectedEntityId, setSelectedEntityId } = useAppStore();
  const [entity, setEntity] = useState<EntityDefinition | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [eulerRot, setEulerRot] = useState<[number, number, number]>([0, 0, 0]);
  const [newCapType, setNewCapType] = useState<string>('physics.thruster');

  // Sync component state with runtime entity definition
  const refreshEntity = useCallback(() => {
    if (!selectedEntityId || !runtime.document.entities[selectedEntityId]) {
      setEntity(null);
      setErrors({});
      return;
    }
    const currentEntity = runtime.document.entities[selectedEntityId];
    setEntity(structuredClone(currentEntity));
    setErrors({});

    // Compute Euler angles from quaternion if present
    if (currentEntity.transform?.rotation?.type === 'quaternion') {
      const [qx, qy, qz, qw] = currentEntity.transform.rotation.value;
      const sinr_cosp = 2 * (qw * qx + qy * qz);
      const cosr_cosp = 1 - 2 * (qx * qx + qy * qy);
      const roll = Math.atan2(sinr_cosp, cosr_cosp);

      const sinp = 2 * (qw * qy - qz * qx);
      const pitch = Math.abs(sinp) >= 1 ? (Math.sign(sinp) * Math.PI) / 2 : Math.asin(sinp);

      const siny_cosp = 2 * (qw * qz + qx * qy);
      const cosy_cosp = 1 - 2 * (qy * qy + qz * qz);
      const yaw = Math.atan2(siny_cosp, cosy_cosp);

      const toDeg = (rad: number) => Math.round((rad * 180) / Math.PI);
      setEulerRot([toDeg(pitch), toDeg(yaw), toDeg(roll)]);
    } else {
      setEulerRot([0, 0, 0]);
    }
  }, [runtime, selectedEntityId]);

  useEffect(() => {
    refreshEntity();
    // Subscribe to runtime command transactions for undo/redo state sync
    const unsubscribe = runtime.commands.subscribe(() => {
      refreshEntity();
    });
    return () => {
      unsubscribe();
    };
  }, [refreshEntity, runtime.commands]);

  const allEntities = Object.values(runtime.document.entities);

  if (!selectedEntityId || !entity) {
    return (
      <div className={`entity-inspector-panel empty-state ${className}`}>
        <div className="inspector-placeholder">
          <h3>Entity Inspector</h3>
          <p>No entity selected. Click an entity in the viewport or tree to inspect and edit physical capabilities.</p>
          {allEntities.length > 0 && (
            <div className="inspector-field" style={{ marginTop: '1rem' }}>
              <label htmlFor="select-entity-header-empty">Select Entity:</label>
              <select
                id="select-entity-header-empty"
                value=""
                onChange={(e) => setSelectedEntityId(e.target.value)}
              >
                <option value="" disabled>-- Select Entity --</option>
                {allEntities.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name} ({e.id})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Find capabilities
  const rbCap = entity.capabilities.find((c) => c.type === 'physics.rigidBody') as RigidBodyCapability | undefined;
  const collCap = entity.capabilities.find((c) => c.type === 'physics.collider') as ColliderCapability | undefined;
  const thrusterCap = entity.capabilities.find((c) => c.type === 'physics.thruster') as ThrusterCapability | undefined;
  const springCap = entity.capabilities.find((c) => c.type === 'physics.spring') as SpringCapability | undefined;
  const chargeCap = entity.capabilities.find((c) => c.type === 'electromagnetism.charge') as ElectricChargeCapability | undefined;
  const bondCap = entity.capabilities.find((c) => c.type === 'chemistry.molecularBond') as MolecularBondCapability | undefined;

  // Execute atomic patch update
  const applyPatchAtomic = (patch: Record<string, unknown>, fieldName?: string) => {
    const res = validateAndExecuteEntityUpdate(runtime, entity.id, patch);
    if (res.success) {
      if (fieldName) {
        setErrors((prev) => {
          const next = { ...prev };
          delete next[fieldName];
          return next;
        });
      } else {
        setErrors({});
      }
      refreshEntity();
    } else if (res.errors && res.errors.length > 0) {
      const errMsg = res.errors[0];
      if (fieldName) {
        setErrors((prev) => ({ ...prev, [fieldName]: errMsg }));
      } else {
        setErrors((prev) => ({ ...prev, general: errMsg }));
      }
    }
  };

  // Helper to dispatch capability update atomically
  const dispatchCapabilitiesUpdate = (updatedCaps: Capability[], fieldName?: string) => {
    applyPatchAtomic({ capabilities: updatedCaps }, fieldName);
  };

  // Field change handlers with atomic Zod validation
  const handleEntityNameChange = (name: string) => {
    applyPatchAtomic({ name }, 'name');
  };

  const handleRegimeChange = (regime: RegimeType) => {
    runtime.dispatchCommand({
      type: 'parameter.set',
      observableId: 'regime',
      value: regime
    });
    const parsedConfig = RegimeConfigSchema.parse({ type: regime });
    (runtime.document as any).regimeConfig = parsedConfig;
    (runtime.document as any).regime = regime;
    refreshEntity();
  };

  // Transform Handlers
  const handlePositionChange = (axis: 0 | 1 | 2, valStr: string) => {
    const val = parseFloat(valStr);
    if (isNaN(val)) return;
    const pos: [number, number, number] = entity.transform?.position
      ? [...entity.transform.position]
      : [0, 0, 0];
    pos[axis] = val;

    const transform = {
      ...entity.transform,
      position: pos
    };
    applyPatchAtomic({ transform }, 'position');
  };

  const handleEulerRotationChange = (axis: 0 | 1 | 2, valStr: string) => {
    const val = parseFloat(valStr);
    if (isNaN(val)) return;
    const newEuler: [number, number, number] = [...eulerRot];
    newEuler[axis] = val;
    setEulerRot(newEuler);

    const degToRad = (d: number) => (d * Math.PI) / 180;
    const q = eulerToQuaternionXYZ(degToRad(newEuler[0]), degToRad(newEuler[1]), degToRad(newEuler[2]));

    const transform = {
      ...entity.transform,
      rotation: { type: 'quaternion', value: q }
    };
    applyPatchAtomic({ transform }, 'rotation');
  };

  const handleScaleChange = (axis: 0 | 1 | 2, valStr: string) => {
    const val = parseFloat(valStr);
    if (isNaN(val)) return;
    const scale: [number, number, number] = entity.transform?.scale
      ? [...entity.transform.scale]
      : [1, 1, 1];
    scale[axis] = val;

    const transform = {
      ...entity.transform,
      scale
    };
    applyPatchAtomic({ transform }, 'scale');
  };

  // Capability Handlers
  const handleMassChange = (valStr: string) => {
    const val = parseFloat(valStr);
    if (isNaN(val) || val <= 0) {
      setErrors((prev) => ({ ...prev, mass: 'Mass must be positive' }));
      return;
    }

    if (!rbCap) return;
    const updatedCaps = entity.capabilities.map((c) =>
      c.type === 'physics.rigidBody' ? { ...c, massKg: val } : c
    );
    dispatchCapabilitiesUpdate(updatedCaps, 'mass');
  };

  const handleStaticToggle = (isStatic: boolean) => {
    if (!rbCap) return;
    const updatedCaps = entity.capabilities.map((c) =>
      c.type === 'physics.rigidBody' ? { ...c, isStatic } : c
    );
    dispatchCapabilitiesUpdate(updatedCaps, 'isStatic');
  };

  const handleFrictionChange = (valStr: string) => {
    const val = parseFloat(valStr);
    if (isNaN(val) || val < 0) {
      setErrors((prev) => ({ ...prev, friction: 'Friction must be non-negative' }));
      return;
    }

    if (!collCap) return;
    const updatedCaps = entity.capabilities.map((c) =>
      c.type === 'physics.collider' ? { ...c, friction: val } : c
    );
    dispatchCapabilitiesUpdate(updatedCaps, 'friction');
  };

  const handleRestitutionChange = (valStr: string) => {
    const val = parseFloat(valStr);
    if (isNaN(val) || val < 0 || val > 1) {
      setErrors((prev) => ({ ...prev, restitution: 'Restitution must be between 0.0 and 1.0' }));
      return;
    }

    if (!collCap) return;
    const updatedCaps = entity.capabilities.map((c) =>
      c.type === 'physics.collider' ? { ...c, restitution: val } : c
    );
    dispatchCapabilitiesUpdate(updatedCaps, 'restitution');
  };

  const handleThrusterForceChange = (valStr: string) => {
    const val = parseFloat(valStr);
    if (isNaN(val) || val < 0) {
      setErrors((prev) => ({ ...prev, thrusterForce: 'Force magnitude must be non-negative' }));
      return;
    }

    if (!thrusterCap) return;
    const updatedCaps = entity.capabilities.map((c) =>
      c.type === 'physics.thruster' ? { ...c, forceMagnitudeN: val } : c
    );
    dispatchCapabilitiesUpdate(updatedCaps, 'thrusterForce');
  };

  const handleThrusterDirectionChange = (axis: 0 | 1 | 2, valStr: string) => {
    const val = parseFloat(valStr);
    if (isNaN(val)) {
      setErrors((prev) => ({ ...prev, thrusterDir: 'Vector components must be finite' }));
      return;
    }
    if (!thrusterCap) return;
    const newDir: [number, number, number] = [...thrusterCap.direction];
    newDir[axis] = val;

    const magSq = newDir[0] * newDir[0] + newDir[1] * newDir[1] + newDir[2] * newDir[2];
    if (magSq < 1e-8) {
      setErrors((prev) => ({ ...prev, thrusterDir: 'Direction vector must be non-zero' }));
      return;
    }

    const updatedCaps = entity.capabilities.map((c) =>
      c.type === 'physics.thruster' ? { ...c, direction: newDir } : c
    );
    dispatchCapabilitiesUpdate(updatedCaps, 'thrusterDir');
  };

  const handleThrusterModeChange = (mode: 'continuous' | 'impulse') => {
    if (!thrusterCap) return;
    const updatedCaps = entity.capabilities.map((c) =>
      c.type === 'physics.thruster' ? { ...c, mode } : c
    );
    dispatchCapabilitiesUpdate(updatedCaps, 'thrusterMode');
  };

  const handleSpringStiffnessChange = (valStr: string) => {
    const val = parseFloat(valStr);
    if (isNaN(val) || val <= 0) {
      setErrors((prev) => ({ ...prev, springStiffness: 'Stiffness must be positive' }));
      return;
    }

    if (!springCap) return;
    const updatedCaps = entity.capabilities.map((c) =>
      c.type === 'physics.spring' ? { ...c, stiffness: val } : c
    );
    dispatchCapabilitiesUpdate(updatedCaps, 'springStiffness');
  };

  const handleSpringDampingChange = (valStr: string) => {
    const val = parseFloat(valStr);
    if (isNaN(val) || val < 0) {
      setErrors((prev) => ({ ...prev, springDamping: 'Damping must be non-negative' }));
      return;
    }

    if (!springCap) return;
    const updatedCaps = entity.capabilities.map((c) =>
      c.type === 'physics.spring' ? { ...c, damping: val } : c
    );
    dispatchCapabilitiesUpdate(updatedCaps, 'springDamping');
  };

  const handleSpringRestLengthChange = (valStr: string) => {
    const val = parseFloat(valStr);
    if (isNaN(val) || val < 0) {
      setErrors((prev) => ({ ...prev, springRestLength: 'Rest length must be non-negative' }));
      return;
    }

    if (!springCap) return;
    const updatedCaps = entity.capabilities.map((c) =>
      c.type === 'physics.spring' ? { ...c, restLengthMeters: val } : c
    );
    dispatchCapabilitiesUpdate(updatedCaps, 'springRestLength');
  };

  const handleSpringTargetChange = (targetEntityId: string) => {
    if (targetEntityId === entity.id) {
      setErrors((prev) => ({ ...prev, springTarget: 'Spring target cannot be self' }));
      return;
    }

    if (!springCap) return;
    const updatedCaps = entity.capabilities.map((c) =>
      c.type === 'physics.spring' ? { ...c, targetEntityId } : c
    );
    dispatchCapabilitiesUpdate(updatedCaps, 'springTarget');
  };

  const handleAddCapability = () => {
    const capId = `${newCapType}-${Date.now()}`;
    let newCap: Capability;
    switch (newCapType) {
      case 'physics.thruster':
        newCap = {
          id: capId,
          type: 'physics.thruster',
          forceMagnitudeN: 20.0,
          direction: [0, 0, 1],
          mode: 'continuous',
          active: true,
          controlMode: 'hold'
        };
        break;
      case 'physics.spring':
        const defaultTarget = allEntities.find((e) => e.id !== entity.id)?.id || 'entity-2';
        newCap = {
          id: capId,
          type: 'physics.spring',
          targetEntityId: defaultTarget,
          stiffness: 100.0,
          damping: 1.0,
          restLengthMeters: 1.0
        };
        break;
      case 'physics.rigidBody':
        newCap = {
          id: capId,
          type: 'physics.rigidBody',
          isStatic: false,
          massKg: 1.0
        };
        break;
      case 'physics.collider':
        newCap = {
          id: capId,
          type: 'physics.collider',
          shape: { type: 'box', sizeMeters: [1, 1, 1] },
          friction: 0.5,
          restitution: 0.0
        };
        break;
      case 'electromagnetism.charge':
        newCap = {
          id: capId,
          type: 'electromagnetism.charge',
          chargeCoulombs: 1e-6,
          isPointCharge: true
        };
        break;
      default:
        return;
    }

    const updatedCaps = [...entity.capabilities, newCap];
    dispatchCapabilitiesUpdate(updatedCaps, 'addCap');
  };

  const handleRemoveCapability = (capId: string) => {
    const updatedCaps = entity.capabilities.filter((c) => c.id !== capId);
    dispatchCapabilitiesUpdate(updatedCaps, 'removeCap');
  };

  const currentQuat = entity.transform?.rotation?.type === 'quaternion'
    ? entity.transform.rotation.value
    : [0, 0, 0, 1];

  return (
    <div className={`entity-inspector-panel ${className}`}>
      <div className="inspector-header">
        <div className="header-top-row">
          <h2>{entity.name}</h2>
          <span className="entity-id-badge">ID: {entity.id}</span>
        </div>
        
        {/* Entity Selector Header Dropdown */}
        <div className="inspector-field entity-selector-field">
          <label htmlFor="select-entity-header">Select Entity:</label>
          <select
            id="select-entity-header"
            value={entity.id}
            onChange={(e) => setSelectedEntityId(e.target.value)}
          >
            {allEntities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name} ({e.id})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* General Entity Information & Regime Section */}
      <div className="inspector-section">
        <h3>Entity Configuration</h3>
        <div className="inspector-field">
          <label htmlFor="input-entity-name">Entity Name</label>
          <input
            id="input-entity-name"
            type="text"
            value={entity.name}
            onChange={(e) => handleEntityNameChange(e.target.value)}
          />
        </div>

        <div className="inspector-field">
          <label htmlFor="select-world-regime">Physics Regime</label>
          <select
            id="select-world-regime"
            value={runtime.document.regimeConfig?.type || runtime.document.regime || 'macroscopic.mechanics'}
            onChange={(e) => handleRegimeChange(e.target.value as RegimeType)}
          >
            <option value="macroscopic.mechanics">macroscopic.mechanics</option>
            <option value="electromagnetism">electromagnetism</option>
            <option value="chemistry.molecular_dynamics">chemistry.molecular_dynamics</option>
            <option value="quantum.mechanics">quantum.mechanics</option>
            <option value="relativity">relativity</option>
          </select>
        </div>
      </div>

      {/* Root Transform Section with Euler-to-Quaternion Normalization */}
      <div className="inspector-section">
        <h3>Root Transform</h3>
        <div className="inspector-field">
          <label>Position [X, Y, Z] (m)</label>
          <div className="vector3-inputs">
            <input
              id="input-pos-x"
              type="number"
              step="0.1"
              value={entity.transform?.position?.[0] ?? 0}
              onChange={(e) => handlePositionChange(0, e.target.value)}
            />
            <input
              id="input-pos-y"
              type="number"
              step="0.1"
              value={entity.transform?.position?.[1] ?? 0}
              onChange={(e) => handlePositionChange(1, e.target.value)}
            />
            <input
              id="input-pos-z"
              type="number"
              step="0.1"
              value={entity.transform?.position?.[2] ?? 0}
              onChange={(e) => handlePositionChange(2, e.target.value)}
            />
          </div>
        </div>

        <div className="inspector-field">
          <label htmlFor="input-rot-x">Rotation [Pitch, Yaw, Roll] (deg)</label>
          <div className="vector3-inputs">
            <input
              id="input-rot-x"
              type="number"
              step="5"
              value={eulerRot[0]}
              onChange={(e) => handleEulerRotationChange(0, e.target.value)}
            />
            <input
              id="input-rot-y"
              type="number"
              step="5"
              value={eulerRot[1]}
              onChange={(e) => handleEulerRotationChange(1, e.target.value)}
            />
            <input
              id="input-rot-z"
              type="number"
              step="5"
              value={eulerRot[2]}
              onChange={(e) => handleEulerRotationChange(2, e.target.value)}
            />
          </div>
          <span className="quaternion-readout" style={{ fontSize: '0.8rem', color: '#888', marginTop: '4px', display: 'block' }}>
            Quaternion (Normalized): [{currentQuat[0].toFixed(3)}, {currentQuat[1].toFixed(3)}, {currentQuat[2].toFixed(3)}, {currentQuat[3].toFixed(3)}]
          </span>
        </div>

        <div className="inspector-field">
          <label>Scale [X, Y, Z]</label>
          <div className="vector3-inputs">
            <input
              id="input-scale-x"
              type="number"
              step="0.1"
              value={entity.transform?.scale?.[0] ?? 1}
              onChange={(e) => handleScaleChange(0, e.target.value)}
            />
            <input
              id="input-scale-y"
              type="number"
              step="0.1"
              value={entity.transform?.scale?.[1] ?? 1}
              onChange={(e) => handleScaleChange(1, e.target.value)}
            />
            <input
              id="input-scale-z"
              type="number"
              step="0.1"
              value={entity.transform?.scale?.[2] ?? 1}
              onChange={(e) => handleScaleChange(2, e.target.value)}
            />
          </div>
        </div>
      </div>

      {/* RigidBody Capability Section */}
      {rbCap && (
        <div className="inspector-section">
          <div className="section-title-bar">
            <h3>RigidBody Capability</h3>
            <button className="btn-remove-cap" onClick={() => handleRemoveCapability(rbCap.id)}>Remove</button>
          </div>
          <div className="inspector-field">
            <label htmlFor="input-is-static">Static Object</label>
            <input
              id="input-is-static"
              type="checkbox"
              checked={rbCap.isStatic}
              onChange={(e) => handleStaticToggle(e.target.checked)}
            />
          </div>
          <div className="inspector-field">
            <label htmlFor="input-mass-kg">Mass (kg)</label>
            <input
              id="input-mass-kg"
              type="number"
              step="0.1"
              value={rbCap.massKg ?? 1.0}
              onChange={(e) => handleMassChange(e.target.value)}
            />
            {errors.mass && <span className="validation-error-badge">{errors.mass}</span>}
          </div>
        </div>
      )}

      {/* Collider Capability Section */}
      {collCap && (
        <div className="inspector-section">
          <div className="section-title-bar">
            <h3>Collider Capability</h3>
            <button className="btn-remove-cap" onClick={() => handleRemoveCapability(collCap.id)}>Remove</button>
          </div>
          <div className="inspector-field">
            <label htmlFor="input-friction">Friction</label>
            <input
              id="input-friction"
              type="number"
              step="0.05"
              value={collCap.friction ?? 0.5}
              onChange={(e) => handleFrictionChange(e.target.value)}
            />
            {errors.friction && <span className="validation-error-badge">{errors.friction}</span>}
          </div>
          <div className="inspector-field">
            <label htmlFor="input-restitution">Restitution (Bounciness)</label>
            <input
              id="input-restitution"
              type="number"
              step="0.05"
              value={collCap.restitution ?? 0.0}
              onChange={(e) => handleRestitutionChange(e.target.value)}
            />
            {errors.restitution && <span className="validation-error-badge">{errors.restitution}</span>}
          </div>
        </div>
      )}

      {/* Thruster Capability Section */}
      {thrusterCap && (
        <div className="inspector-section">
          <div className="section-title-bar">
            <h3>Thruster Capability</h3>
            <button className="btn-remove-cap" onClick={() => handleRemoveCapability(thrusterCap.id)}>Remove</button>
          </div>
          <div className="inspector-field">
            <label htmlFor="input-thruster-force">Force Magnitude (N)</label>
            <input
              id="input-thruster-force"
              type="number"
              step="1.0"
              value={thrusterCap.forceMagnitudeN}
              onChange={(e) => handleThrusterForceChange(e.target.value)}
            />
            {errors.thrusterForce && <span className="validation-error-badge">{errors.thrusterForce}</span>}
          </div>
          <div className="inspector-field">
            <label>Direction (X, Y, Z)</label>
            <div className="vector3-inputs">
              <input
                id="input-thruster-dir-x"
                type="number"
                step="0.1"
                value={thrusterCap.direction[0]}
                onChange={(e) => handleThrusterDirectionChange(0, e.target.value)}
              />
              <input
                id="input-thruster-dir-y"
                type="number"
                step="0.1"
                value={thrusterCap.direction[1]}
                onChange={(e) => handleThrusterDirectionChange(1, e.target.value)}
              />
              <input
                id="input-thruster-dir-z"
                type="number"
                step="0.1"
                value={thrusterCap.direction[2]}
                onChange={(e) => handleThrusterDirectionChange(2, e.target.value)}
              />
            </div>
            {errors.thrusterDir && <span className="validation-error-badge">{errors.thrusterDir}</span>}
          </div>
          <div className="inspector-field">
            <label htmlFor="select-thruster-mode">Mode</label>
            <select
              id="select-thruster-mode"
              value={thrusterCap.mode}
              onChange={(e) => handleThrusterModeChange(e.target.value as 'continuous' | 'impulse')}
            >
              <option value="continuous">continuous</option>
              <option value="impulse">impulse</option>
            </select>
          </div>
        </div>
      )}

      {/* Spring Capability Section */}
      {springCap && (
        <div className="inspector-section">
          <div className="section-title-bar">
            <h3>Spring Capability</h3>
            <button className="btn-remove-cap" onClick={() => handleRemoveCapability(springCap.id)}>Remove</button>
          </div>
          <div className="inspector-field">
            <label htmlFor="input-spring-target">Target Entity ID</label>
            <input
              id="input-spring-target"
              type="text"
              value={springCap.targetEntityId || ''}
              onChange={(e) => handleSpringTargetChange(e.target.value)}
            />
            {errors.springTarget && <span className="validation-error-badge">{errors.springTarget}</span>}
          </div>
          <div className="inspector-field">
            <label htmlFor="input-spring-stiffness">Stiffness (N/m)</label>
            <input
              id="input-spring-stiffness"
              type="number"
              step="10"
              value={springCap.stiffness}
              onChange={(e) => handleSpringStiffnessChange(e.target.value)}
            />
            {errors.springStiffness && <span className="validation-error-badge">{errors.springStiffness}</span>}
          </div>
          <div className="inspector-field">
            <label htmlFor="input-spring-damping">Damping (N·s/m)</label>
            <input
              id="input-spring-damping"
              type="number"
              step="0.5"
              value={springCap.damping}
              onChange={(e) => handleSpringDampingChange(e.target.value)}
            />
            {errors.springDamping && <span className="validation-error-badge">{errors.springDamping}</span>}
          </div>
          <div className="inspector-field">
            <label htmlFor="input-spring-rest-length">Rest Length (m)</label>
            <input
              id="input-spring-rest-length"
              type="number"
              step="0.1"
              value={springCap.restLengthMeters}
              onChange={(e) => handleSpringRestLengthChange(e.target.value)}
            />
            {errors.springRestLength && <span className="validation-error-badge">{errors.springRestLength}</span>}
          </div>
        </div>
      )}

      {/* Charge Capability Section */}
      {chargeCap && (
        <div className="inspector-section">
          <div className="section-title-bar">
            <h3>Electric Charge Capability</h3>
            <button className="btn-remove-cap" onClick={() => handleRemoveCapability(chargeCap.id)}>Remove</button>
          </div>
          <div className="inspector-field">
            <label htmlFor="input-charge-coulombs">Charge (Coulombs)</label>
            <input
              id="input-charge-coulombs"
              type="number"
              step="1e-6"
              value={chargeCap.chargeCoulombs}
              onChange={(e) => {
                const val = parseFloat(e.target.value);
                if (isNaN(val)) return;
                const updatedCaps = entity.capabilities.map((c) =>
                  c.type === 'electromagnetism.charge' ? { ...c, chargeCoulombs: val } : c
                );
                dispatchCapabilitiesUpdate(updatedCaps, 'charge');
              }}
            />
          </div>
        </div>
      )}

      {/* Bond Capability Section */}
      {bondCap && (
        <div className="inspector-section">
          <div className="section-title-bar">
            <h3>Molecular Bond Capability</h3>
            <button className="btn-remove-cap" onClick={() => handleRemoveCapability(bondCap.id)}>Remove</button>
          </div>
          <div className="inspector-field">
            <label htmlFor="input-bond-target">Target Entity ID</label>
            <input
              id="input-bond-target"
              type="text"
              value={bondCap.targetEntityId}
              onChange={(e) => {
                const updatedCaps = entity.capabilities.map((c) =>
                  c.type === 'chemistry.molecularBond' ? { ...c, targetEntityId: e.target.value } : c
                );
                dispatchCapabilitiesUpdate(updatedCaps, 'bondTarget');
              }}
            />
          </div>
        </div>
      )}

      {/* Add Capability Controls */}
      <div className="inspector-section add-capability-section">
        <h3>Add Capability</h3>
        <div className="add-cap-controls" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <label htmlFor="select-add-cap-type">Add Capability</label>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <select
              id="select-add-cap-type"
              value={newCapType}
              onChange={(e) => setNewCapType(e.target.value)}
            >
              <option value="physics.thruster">physics.thruster</option>
              <option value="physics.spring">physics.spring</option>
              <option value="physics.rigidBody">physics.rigidBody</option>
              <option value="physics.collider">physics.collider</option>
              <option value="electromagnetism.charge">electromagnetism.charge</option>
            </select>
            <button id="btn-add-capability" onClick={handleAddCapability}>
              + Add Capability
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
