import { describe, it, expect, beforeEach } from 'vitest';
import { WorldRuntime } from './WorldRuntime';

describe('WorldRuntime Binding Resolution', () => {
  let doc: any;
  
  beforeEach(() => {
    doc = {
      id: "test-world",
      name: "Test World",
      version: 1,
      entities: [
        {
          id: "skateboard-1",
          name: "Skateboard",
          capabilities: [{ type: "hasMass" }, { type: "hasVelocity" }],
          affordances: []
        },
        {
          id: "comparison-cart-1",
          name: "Cart",
          capabilities: [{ type: "hasMass" }, { type: "hasVelocity" }],
          affordances: []
        }
      ],
      installedModules: [],
      observables: [],
      interactions: [],
      metadata: {}
    };
  });

  it('rejects automatic binding when ambiguous', () => {
    const runtime = new WorldRuntime(doc);
    
    // Attempt to install Kinetic Energy Lens automatically
    const preview = runtime.previewCommand({
      type: "module.install",
      moduleId: "physics.energy.kinetic",
      moduleVersion: "1.0.0",
      bindingMode: "automatic",
      bindings: {}
    });

    expect(preview.valid).toBe(false);
    expect(preview.conflicts.length).toBeGreaterThan(0);
    expect(preview.conflicts[0]).toContain("Ambiguous binding");
  });

  it('succeeds explicit binding and cleanly uninstalls on undo', () => {
    const runtime = new WorldRuntime(doc);
    
    // Attempt explicit binding
    const cmd = {
      type: "module.install" as const,
      moduleId: "physics.energy.kinetic",
      moduleVersion: "1.0.0",
      bindingMode: "explicit" as const,
      bindings: { target: "skateboard-1" }
    };

    const preview = runtime.previewCommand(cmd);
    expect(preview.valid).toBe(true);
    expect(preview.willAdd.observables).toContain("skateboard-1.kineticEnergy");

    // Commit
    runtime.dispatchCommand(cmd);
    expect(runtime.document.installedModules?.length).toBe(1);
    expect(runtime.observables.get("skateboard-1.kineticEnergy")).toBeDefined();

    // Undo
    runtime.commands.undo();
    expect(runtime.document.installedModules?.length).toBe(0);
    
    // The derived observable must be removed from the graph
    expect(() => runtime.observables.get("skateboard-1.kineticEnergy")).toThrowError(/not found/);
  });

  it('calculates derived observable value correctly when module is installed', () => {
    const runtime = new WorldRuntime(doc);
    
    // Register base observables
    runtime.observables.register({ id: "skateboard-1.mass", valueType: "scalar", dimension: "mass", authority: "user" }, 2.0);
    runtime.observables.register({ id: "skateboard-1.velocity", valueType: "vector3", dimension: "velocity", authority: "physics" }, [3, 4, 0]);

    // Install kinetic energy module
    runtime.dispatchCommand({
      type: "module.install",
      moduleId: "physics.energy.kinetic",
      moduleVersion: "1.0.0",
      bindingMode: "explicit",
      bindings: { target: "skateboard-1" }
    });

    // KE = 0.5 * 2 * (3^2 + 4^2 + 0^2) = 1 * (9 + 16) = 25
    const ke = runtime.observables.get("skateboard-1.kineticEnergy");
    expect(ke).toBe(25);
  });
});
