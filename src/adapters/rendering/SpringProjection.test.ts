import { describe, expect, it } from 'vitest';
import { CanonicalWorldDocument, SpringCapability } from '../../core/document/schema';
import { WorldRuntime } from '../../core/runtime/WorldRuntime';
import { projectSpringEndpoints } from './SpringProjection';

const spring: SpringCapability = {
  id: 'spring-a-b',
  type: 'physics.spring',
  targetEntityId: 'target',
  stiffness: 100,
  damping: 2,
  restLengthMeters: 2,
  connectedAnchorPoint: [1, 0, 0],
  targetAnchorPoint: [0, 1, 0]
};

function createRuntime(): WorldRuntime {
  const document: CanonicalWorldDocument = {
    schemaVersion: '0.2.0',
    id: 'spring-projection-world',
    name: 'Spring Projection World',
    version: 1,
    entities: {
      source: {
        id: 'source',
        name: 'Source',
        transform: {
          position: [2, 3, 4],
          rotation: { type: 'quaternion', value: [0, 0, Math.SQRT1_2, Math.SQRT1_2] },
          scale: [3, 3, 3]
        },
        capabilities: [spring]
      },
      target: {
        id: 'target',
        name: 'Target',
        transform: {
          position: [8, 9, 10],
          rotation: { type: 'quaternion', value: [0, 0, Math.SQRT1_2, Math.SQRT1_2] },
          scale: [4, 4, 4]
        },
        capabilities: []
      }
    }
  };
  return new WorldRuntime(document);
}

describe('spring relationship projection', () => {
  it('projects both local anchors once into world space despite entity rotation and scale', () => {
    const endpoints = projectSpringEndpoints(createRuntime(), 'source', spring);

    expect(endpoints?.start[0]).toBeCloseTo(2);
    expect(endpoints?.start[1]).toBeCloseTo(4);
    expect(endpoints?.start[2]).toBeCloseTo(4);
    expect(endpoints?.end[0]).toBeCloseTo(7);
    expect(endpoints?.end[1]).toBeCloseTo(9);
    expect(endpoints?.end[2]).toBeCloseTo(10);
  });

  it('uses a fixed target point without inheriting the source transform', () => {
    const targetPointSpring: SpringCapability = {
      ...spring,
      id: 'spring-to-point',
      targetEntityId: undefined,
      targetAnchorPoint: undefined,
      targetPoint: [-4, 6, 12]
    };

    expect(projectSpringEndpoints(createRuntime(), 'source', targetPointSpring)).toEqual({
      start: expect.arrayContaining([
        expect.closeTo(2),
        expect.closeTo(4),
        expect.closeTo(4)
      ]),
      end: [-4, 6, 12]
    });
  });

  it('does not project the self-targeting spring ignored by the physics adapter', () => {
    expect(projectSpringEndpoints(createRuntime(), 'source', {
      ...spring,
      targetEntityId: 'source'
    })).toBeUndefined();
  });
});
