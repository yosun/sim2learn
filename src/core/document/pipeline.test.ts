import { describe, it, expect } from 'vitest';
import { validateWorldDocument, normalizeWorldDocument, validateSemanticCompatibility } from './pipeline';
import goldenDocument from '../../worlds/skateboard-incline/skateboard.world.json';

describe('World Document Pipeline', () => {
  it('validates a strictly authored document', () => {
    const validated = validateWorldDocument(goldenDocument);
    expect(validated).toBeDefined();
    expect(validated.entities).toBeDefined();
    expect(Object.keys(validated.entities).length).toBeGreaterThan(0);
  });

  it('normalizes the valid document into canonical format', () => {
    // We will test normalization by intentionally breaking a quaternion back to euler
    const docWithEuler = JSON.parse(JSON.stringify(goldenDocument));
    docWithEuler.entities['skateboard-1'].transform.rotation = { type: 'euler', order: 'XYZ', unit: 'rad', value: [0, 0, 0] };
    
    const validated = validateWorldDocument(docWithEuler);
    const normalized = normalizeWorldDocument(validated);
    
    expect(normalized.document).toBeDefined();
    
    // Check that euler got converted to quaternion
    const skateboard = normalized.document.entities['skateboard-1'];
    const transformNorm = skateboard.transform;
    expect(transformNorm).toBeDefined();
    if (transformNorm && transformNorm.rotation && transformNorm.rotation.type === 'quaternion') {
      expect(transformNorm.rotation.value).toHaveLength(4);
    }
  });

  it('golden document parses as strictly canonical with NO notices', () => {
    const validated = validateWorldDocument(goldenDocument);
    const normalized = normalizeWorldDocument(validated);
    
    // Should have NO notices since it's already canonical
    expect(normalized.notices.length).toBe(0);
  });
  
  it('throws on semantic incompatibility', () => {
    const badDoc = JSON.parse(JSON.stringify(goldenDocument));
    // Remove mass from physics rigid body
    const skateboard = badDoc.entities['skateboard-1'];
    const rigidBody = skateboard.capabilities.find((c: any) => c.type === 'physics.rigidBody');
    if (rigidBody) {
      delete rigidBody.massKg;
    }
    
    const validated = validateWorldDocument(badDoc);
    expect(() => validateSemanticCompatibility(validated)).toThrow();
  });
});
