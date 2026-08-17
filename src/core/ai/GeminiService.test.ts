import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { GeminiService, isExplanatoryWorldRequest, isExplicitWorldCreationRequest } from './GeminiService';
import { WorldCommandSchema } from '../commands/schema';
import { CanonicalWorldDocumentSchema, readArticulatedAssemblyMetadata } from '../document/schema';
import skateboardWorld from '../../worlds/skateboard-incline/skateboard.world.json';

describe('GeminiService Architecture & Prompt Resolver', () => {
  let mockDocument: any;

  beforeEach(() => {
    mockDocument = structuredClone(skateboardWorld as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete (globalThis as any).GEMINI_API_KEY;
    if (typeof window !== 'undefined') {
      delete (window as any).GEMINI_API_KEY;
    }
  });

  it('routes conceptual learning requests to experiment generation without treating incremental edits as new worlds', () => {
    expect(isExplanatoryWorldRequest('Why does an orbiting satellite not need continuous thrust?')).toBe(true);
    expect(isExplanatoryWorldRequest("Why doesn't an electron simply fall into the nucleus?")).toBe(true);
    expect(isExplanatoryWorldRequest('Make Fourier transforms intuitive using sound.')).toBe(true);
    expect(isExplanatoryWorldRequest('Show me how camouflage can emerge through natural selection.')).toBe(true);
    expect(isExplanatoryWorldRequest('Help me understand how interest rates can affect inflation.')).toBe(true);
    expect(isExplanatoryWorldRequest('add a velocity vector to the satellite')).toBe(false);
  });

  it('routes direct object creation to semantic world generation without reclassifying incremental edits', () => {
    expect(isExplicitWorldCreationRequest('Create an umbrella')).toBe(true);
    expect(isExplicitWorldCreationRequest('Build me a wind-resistant umbrella')).toBe(true);
    expect(isExplicitWorldCreationRequest('Make it heavier')).toBe(false);
    expect(isExplicitWorldCreationRequest('Add an umbrella to the current scene')).toBe(false);
  });

  describe('Offline Fallback Intent Parser', () => {
    it('treats the exact chaos pendulum prompt as a complete runnable experiment', async () => {
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'chaos pendulum' }],
        mockDocument
      );

      expect(res.newWorldDocument).toBeDefined();
      expect(res.command).toBeUndefined();
      expect(res.text.toLowerCase()).not.toContain('clarif');
      const validated = CanonicalWorldDocumentSchema.parse(res.newWorldDocument);
      expect(validated.metadata?.experimentStrategy).toBe('perturbation_comparison');
      const assemblies = readArticulatedAssemblyMetadata(validated.metadata?.articulatedAssemblies);
      expect(assemblies).toHaveLength(2);
      expect(assemblies[0].linkEntityIds).toHaveLength(2);
      expect(validated.entities[assemblies[0].endEntityId]).toBeDefined();
      expect(validated.entities[assemblies[1].endEntityId]).toBeDefined();
    });

    it('generates canonical Zod Rocket World on rocket creation prompts', async () => {
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'create a rocket world' }],
        mockDocument
      );

      expect(res.newWorldDocument).toBeDefined();
      if (res.newWorldDocument) {
        const validated = CanonicalWorldDocumentSchema.parse(res.newWorldDocument);
        expect(validated.id).toBe('world.rocketLaunch');
        expect(validated.entities['rocket-1']).toBeDefined();
        expect(validated.entities['launch-pad']).toBeDefined();
      }
    });

    it('generates canonical Zod Lunar Lander World on lunar lander prompts', async () => {
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'build a lunar lander world' }],
        mockDocument
      );

      expect(res.newWorldDocument).toBeDefined();
      if (res.newWorldDocument) {
        const validated = CanonicalWorldDocumentSchema.parse(res.newWorldDocument);
        expect(validated.id).toBe('world.lunarLander');
        expect(validated.entities['lander-1']).toBeDefined();
      }
    });

    it('resets to canonical Skateboard World on skateboard reset prompts', async () => {
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'create skateboard world' }],
        mockDocument
      );

      expect(res.newWorldDocument).toBeDefined();
      if (res.newWorldDocument) {
        const validated = CanonicalWorldDocumentSchema.parse(res.newWorldDocument);
        expect(validated.id).toBe('world.skateboardIncline');
      }
    });

    it('generates Zod compliant entity.create command for thruster cart', async () => {
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'add a thruster cart' }],
        mockDocument
      );

      expect(res.command).toBeDefined();
      if (res.command) {
        const validated = WorldCommandSchema.parse(res.command);
        expect(validated.type).toBe('entity.create');
        if (validated.type === 'entity.create') {
          expect(validated.entity.id).toBe('thruster-cart-1');
        }
      }
    });

    it('generates Zod compliant entity.create command for add a tree prompt', async () => {
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'add a tree' }],
        mockDocument
      );

      expect(res.command).toBeDefined();
      if (res.command) {
        const validated = WorldCommandSchema.parse(res.command);
        expect(validated.type).toBe('entity.create');
        if (validated.type === 'entity.create') {
          expect(validated.entity.name).toBe('Tree');
          expect(validated.entity.capabilities.some(c => c.type === 'visual.mesh')).toBe(true);
        }
      }
    });

    it('generates Zod compliant entity.create command for landing pad', async () => {
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'add target landing pad' }],
        mockDocument
      );

      expect(res.command).toBeDefined();
      expect(res.command?.type).toBe('entity.create');
      if (res.command) {
        const validation = WorldCommandSchema.safeParse(res.command);
        expect(validation.success).toBe(true);
      }
    });

    it('attaches active physics.thruster capability when prompt asks for thruster or rocket launch', async () => {
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'add thruster to rocket' }],
        mockDocument
      );

      expect(res.command).toBeDefined();
      expect(res.command?.type).toBe('entity.update');
      if (res.command && res.command.type === 'entity.update') {
        const caps = (res.command.patch.capabilities || []) as any[];
        const thruster = caps.find(c => c.type === 'physics.thruster');
        expect(thruster).toBeDefined();
        expect(thruster.forceMagnitudeN).toBe(300);
        expect(thruster.active).toBe(true);
      }
    });

    it('generates distinct Pulley Assembly entity with elevated transform and cylinder mesh', async () => {
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'add a pulley' }],
        mockDocument
      );

      expect(res.command).toBeDefined();
      expect(res.command?.type).toBe('entity.create');
      if (res.command && res.command.type === 'entity.create') {
        expect(res.command.entity.name).toBe('Pulley Assembly');
        expect(res.command.entity.transform?.position).toEqual([0, 5, 0]);
        const mesh = res.command.entity.capabilities.find(c => c.type === 'visual.mesh') as any;
        expect(mesh?.shape?.type).toBe('cylinder');
        expect(mesh?.color).toBe('#0284c7');
      }
    });

    it('generates distinct Bear entity with warm brown fur visual mesh', async () => {
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'add a bear' }],
        mockDocument
      );

      expect(res.command).toBeDefined();
      expect(res.command?.type).toBe('entity.create');
      if (res.command && res.command.type === 'entity.create') {
        expect(res.command.entity.name).toBe('Bear');
        const mesh = res.command.entity.capabilities.find(c => c.type === 'visual.mesh') as any;
        expect(mesh?.color).toBe('#78350f');
      }
    });

    it('generates a Car entity surface-aligned and parallel to the inclined plane plane', async () => {
      mockDocument.entities['ramp-1'] = {
        id: 'ramp-1',
        name: 'Incline Ramp',
        transform: {
          position: [0, -0.25, 0],
          rotation: { type: 'quaternion', value: [0, 0, 0.1736482, 0.9848078] }
        },
        capabilities: [
          { id: 'ramp-surf', type: 'hasSurface' },
          { id: 'ramp-coll', type: 'physics.collider', shape: { type: 'box', sizeMeters: [10, 0.5, 3] } }
        ]
      };

      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'add a car' }],
        mockDocument
      );

      expect(res.command).toBeDefined();
      expect(res.command?.type).toBe('entity.create');
      if (res.command && res.command.type === 'entity.create') {
        const entity = res.command.entity;
        expect(entity.name).toBe('Car');
        expect(entity.transform?.rotation).toEqual({
          type: 'quaternion',
          value: [0, 0, 0.1736482, 0.9848078]
        });
        // Position y must be on top of ramp (> 0.5m), not protruding into ramp
        expect(entity.transform?.position?.[1]).toBeGreaterThan(0.5);
      }
    });

    it('generates a Soccer Ball sphere entity with white visual mesh when prompt asks for soccer', async () => {
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'soccer' }],
        mockDocument
      );

      expect(res.command).toBeDefined();
      expect(res.command?.type).toBe('entity.create');
      if (res.command && res.command.type === 'entity.create') {
        const entity = res.command.entity;
        expect(entity.name.toLowerCase()).toContain('soccer');
        const collider = entity.capabilities.find(c => c.type === 'physics.collider') as any;
        const mesh = entity.capabilities.find(c => c.type === 'visual.mesh') as any;
        expect(collider?.shape?.type).toBe('sphere');
        expect(mesh?.color).toBe('#ffffff');
      }
    });

    it('generates a 3D Helicopter entity with 6000N upward rotor thruster when prompt asks for helicopter', async () => {
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'helicopter' }],
        mockDocument
      );

      expect(res.command).toBeDefined();
      expect(res.command?.type).toBe('entity.create');
      if (res.command && res.command.type === 'entity.create') {
        const entity = res.command.entity;
        expect(entity.name).toBe('Helicopter');
        const thruster = entity.capabilities.find(c => c.type === 'physics.thruster') as any;
        expect(thruster).toBeDefined();
        expect(thruster.forceMagnitudeN).toBe(6000);
        expect(thruster.direction).toEqual([0, 1, 0]);
      }
    });

    it('dynamically resolves custom target object (unicorn) and atomically creates pulley assembly in a single turn', async () => {
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'add a pulley pulling a unicorn' }],
        mockDocument
      );

      expect(res.newWorldDocument).toBeDefined();
      if (res.newWorldDocument) {
        const entities = res.newWorldDocument.entities;
        expect(entities['unicorn-1']).toBeDefined();
        expect(entities['unicorn-1'].name).toBe('Unicorn');
        expect(entities['pulley-1']).toBeDefined();
        expect(entities['pulley-1'].name).toBe('Pulley Assembly');
        
        const cable = entities['pulley-1'].capabilities.find(c => c.type === 'physics.spring') as any;
        expect(cable).toBeDefined();
        expect(cable.targetEntityId).toBe('unicorn-1');
        expect(cable.damping).toBe(45);
        expect(cable.stiffness).toBe(500);
      }
    });

    it('positions person rider directly on top of skateboard and attaches fixed physics.joint', async () => {
      mockDocument.entities['skateboard-1'] = {
        id: 'skateboard-1',
        name: 'Skateboard',
        transform: { position: [0, 0.4, 0] },
        capabilities: [
          { type: 'physics.rigidBody', isStatic: false },
          { type: 'physics.collider', shape: { type: 'box', sizeMeters: [1.2, 0.2, 0.4] } }
        ]
      };

      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'add a person to our skateboard' }],
        mockDocument
      );

      expect(res.command).toBeDefined();
      expect(res.command?.type).toBe('entity.create');
      if (res.command && res.command.type === 'entity.create') {
        const entity = res.command.entity;
        expect(entity.id).toContain('person-');
        expect(entity.name).toBe('Person (Rider)');
        expect(entity.transform?.position?.[1]).toBeGreaterThan(0.4);

        const jointCap = entity.capabilities.find(c => c.type === 'physics.joint') as any;
        expect(jointCap).toBeDefined();
        expect(jointCap.targetEntityId).toBe('skateboard-1');
        expect(jointCap.jointType).toBe('fixed');
      }
    });

    it('generates entity.update command attaching physics spring cable and thruster winch when pulley pulls bear', async () => {
      // First add bear to mock document
      mockDocument.entities['bear-1'] = {
        id: 'bear-1',
        name: 'Bear',
        transform: { position: [0, 1, 0] },
        capabilities: [{ type: 'physics.rigidBody', massKg: 5 }]
      };
      mockDocument.entities['pulley-1'] = {
        id: 'pulley-1',
        name: 'Pulley Assembly',
        transform: { position: [0, 5, 0] },
        capabilities: [{ type: 'physics.rigidBody', isStatic: true }]
      };

      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'have the pulley pull up the bear' }],
        mockDocument
      );

      expect(res.command).toBeDefined();
      expect(res.command?.type).toBe('entity.update');
      if (res.command && res.command.type === 'entity.update') {
        expect(res.command.entityId).toBe('pulley-1');
        const caps = (res.command.patch as any).capabilities;
        expect(caps.some((c: any) => c.type === 'physics.spring' && c.targetEntityId === 'bear-1')).toBe(true);
        expect(caps.some((c: any) => c.type === 'physics.thruster' && c.forceMagnitudeN === 350)).toBe(true);
      }
    });

    it('generates Zod compliant entity.update command to make skateboard heavier', async () => {
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'make skateboard heavier' }],
        mockDocument
      );

      expect(res.command).toBeDefined();
      expect(res.command?.type).toBe('entity.update');
      if (res.command && res.command.type === 'entity.update') {
        expect(res.command.entityId).toBe('skateboard-1');
        expect(res.command.patch.massKg).toBe(5.0);
        const validation = WorldCommandSchema.safeParse(res.command);
        expect(validation.success).toBe(true);
      }
    });

    it('generates Zod compliant entity.update command to change ramp color to blue', async () => {
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'change ramp color to blue' }],
        mockDocument
      );

      expect(res.command).toBeDefined();
      expect(res.command?.type).toBe('entity.update');
      if (res.command && res.command.type === 'entity.update') {
        expect(res.command.entityId).toBe('ramp-1');
        expect(res.command.patch.color).toBe('#3b82f6');
        const validation = WorldCommandSchema.safeParse(res.command);
        expect(validation.success).toBe(true);
      }
    });

    it('generates Zod compliant module.install command for friction painter', async () => {
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'install friction painter' }],
        mockDocument
      );

      expect(res.command).toBeDefined();
      expect(res.command?.type).toBe('module.install');
      if (res.command && res.command.type === 'module.install') {
        expect(res.command.moduleId).toBe('interaction.frictionPainting');
        const validation = WorldCommandSchema.safeParse(res.command);
        expect(validation.success).toBe(true);
      }
    });

    it('generates Zod compliant module.install command for velocity vectors', async () => {
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'show velocity vector' }],
        mockDocument
      );

      expect(res.command).toBeDefined();
      expect(res.command?.type).toBe('module.install');
      if (res.command && res.command.type === 'module.install') {
        expect(res.command.moduleId).toBe('lens.velocityVector');
      }
    });

    it('generates Zod compliant module.uninstall command on remove requests', async () => {
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'turn off potential energy' }],
        mockDocument
      );

      expect(res.command).toBeDefined();
      expect(res.command?.type).toBe('module.uninstall');
      if (res.command && res.command.type === 'module.uninstall') {
        expect(res.command.installationId).toBe('inst-potential-energy');
        const validation = WorldCommandSchema.safeParse(res.command);
        expect(validation.success).toBe(true);
      }
    });

    it('returns friendly text without command on simple greetings', async () => {
      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'hello there' }],
        mockDocument
      );

      expect(res.text).toContain('Hello!');
      expect(res.command).toBeUndefined();
      expect(res.newWorldDocument).toBeUndefined();
    });
  });

  describe('Legacy transport isolation and explicit fixture recovery', () => {
    it('does not treat an unvalidated legacy text block as the authoritative world document', async () => {
      const mockWorldJson = {
        schemaVersion: '0.2.0',
        id: 'world.customRocket',
        name: 'Custom AI Rocket',
        version: 1,
        entities: {
          'pad-1': {
            id: 'pad-1',
            name: 'Pad',
            transform: { position: [0, 0, 0], rotation: { type: 'quaternion', value: [0, 0, 0, 1] } },
            capabilities: [
              { id: 'p-surf', type: 'hasSurface' },
              { id: 'p-rb', type: 'physics.rigidBody', isStatic: true },
              { id: 'p-coll', type: 'physics.collider', shape: { type: 'box', sizeMeters: [5, 0.2, 5] } }
            ]
          }
        }
      };

      const mockApiResponse = {
        candidates: [
          {
            content: {
              parts: [
                {
                  text: `Here is your customized rocket simulation world:\n\n\`\`\`json world_document\n${JSON.stringify(mockWorldJson, null, 2)}\n\`\`\``
                }
              ]
            }
          }
        ]
      };

      (globalThis as any).GEMINI_API_KEY = 'test-api-key-123';

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => mockApiResponse
      } as Response);

      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'build me a custom rocket world' }],
        mockDocument
      );

      expect(res.text.toLowerCase()).toContain('rocket');
      expect(res.newWorldDocument).toBeDefined();
      expect(res.newWorldDocument?.id).toBe('world.rocketLaunch');
      expect(res.usedFallback).toBe(true);
    });

    it('recovers an explicit world request when Gemini returns success prose without a document', async () => {
      const proseOnlyResponse = {
        candidates: [
          {
            content: {
              parts: [
                {
                  text: "I've created an orbital mechanics world with a satellite subject to central gravitational force."
                }
              ]
            }
          }
        ]
      };

      (globalThis as any).GEMINI_API_KEY = 'test-api-key-123';
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => proseOnlyResponse
      } as Response);

      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'Create a world to understand orbital velocity' }],
        mockDocument
      );

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(res.newWorldDocument).toBeDefined();
      expect(res.newWorldDocument?.id).not.toBe(mockDocument.id);
      expect(res.text).not.toContain("I've created");
      expect(res.usedFallback).toBe(true);
      expect(() => CanonicalWorldDocumentSchema.parse(res.newWorldDocument)).not.toThrow();
    });

    it('uses the explicit deterministic fixture when a legacy command response cannot satisfy the structured SDK contract', async () => {
      const mockCommandJson = {
        type: 'module.install',
        moduleId: 'interaction.frictionPainting',
        moduleVersion: '1.0.0',
        bindings: { target: 'ramp-1' }
      };

      const mockApiResponse = {
        candidates: [
          {
            content: {
              parts: [
                {
                  text: `I've prepared a command for friction painting:\n\n\`\`\`json world_command\n${JSON.stringify(mockCommandJson, null, 2)}\n\`\`\``
                }
              ]
            }
          }
        ]
      };

      (globalThis as any).GEMINI_API_KEY = 'test-api-key-123';

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => mockApiResponse
      } as Response);

      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'add friction painter' }],
        mockDocument
      );

      expect(res.text.toLowerCase()).toContain('friction');
      expect(res.command).toBeDefined();
      expect(res.command?.type).toBe('module.install');
      expect(res.usedFallback).toBe(true);
    });

    it('falls back to offline intent parser if fetch returns HTTP 500 error', async () => {
      (globalThis as any).GEMINI_API_KEY = 'test-api-key-123';

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: 500
      } as Response);

      const res = await GeminiService.processUserPrompt(
        [{ role: 'user', content: 'show velocity vector' }],
        mockDocument
      );

      expect(res.command).toBeDefined();
      expect(res.command?.type).toBe('module.install');
      if (res.command && res.command.type === 'module.install') {
        expect(res.command.moduleId).toBe('lens.velocityVector');
      }
    });
  });
});
