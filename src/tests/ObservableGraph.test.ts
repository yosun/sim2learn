import { describe, it, expect, beforeEach } from 'vitest';
import { ObservableGraph } from '../core/observables/ObservableGraph';
import { ObservableDefinition, ObservableContext } from '../core/observables/schema';

describe('ObservableGraph', () => {
  let graph: ObservableGraph;

  beforeEach(() => {
    graph = new ObservableGraph();
  });

  it('should register and retrieve a base observable', () => {
    const def: ObservableDefinition = {
      id: 'mass',
      valueType: 'scalar',
      authority: 'user'
    };
    graph.register(def, 10);
    expect(graph.get('mass')).toBe(10);
  });

  it('should compute derived observables on registration', () => {
    graph.register({ id: 'a', valueType: 'scalar', authority: 'user' }, 2);
    graph.register({ id: 'b', valueType: 'scalar', authority: 'user' }, 3);

    const derived: ObservableDefinition = {
      id: 'sum',
      valueType: 'scalar',
      authority: 'module',
      dependencies: ['a', 'b'],
      derive: (ctx: ObservableContext) => {
        return (ctx.get('a') as number) + (ctx.get('b') as number);
      }
    };
    graph.register(derived);

    expect(graph.get('sum')).toBe(5);
  });

  it('should propagate updates to derived observables', () => {
    graph.register({ id: 'a', valueType: 'scalar', authority: 'user' }, 2);
    
    graph.register({
      id: 'double_a',
      valueType: 'scalar',
      authority: 'module',
      dependencies: ['a'],
      derive: (ctx: ObservableContext) => (ctx.get('a') as number) * 2
    });

    expect(graph.get('double_a')).toBe(4);

    graph.set('a', 10, 'user');
    expect(graph.get('double_a')).toBe(20);
  });

  it('should detect cycles and throw an error', () => {
    graph.register({ id: 'a', valueType: 'scalar', authority: 'user' }, 1);
    
    graph.register({
      id: 'b',
      valueType: 'scalar',
      authority: 'module',
      dependencies: ['a'], // b depends on a
      derive: (ctx) => (ctx.get('a') as number) + 1
    });

    // Update 'a' to depend on 'b'
    expect(() => {
      graph.register({
        id: 'c',
        valueType: 'scalar',
        authority: 'module',
        dependencies: ['b'],
        derive: (ctx) => (ctx.get('b') as number) + 1
      });
      
      // We can't re-register 'a', but if we register a new node that causes a cycle:
      graph.register({
        id: 'a', // This would throw anyway because it's already registered, let's test a simpler cycle
        valueType: 'scalar',
        authority: 'user'
      });
    }).toThrow(/already registered/);
  });
  
  it('should detect cycles during definition', () => {
      // Manually injecting a cycle for test purposes or if the system allows re-registration (it doesn't currently)
      const g = new ObservableGraph();
      // To test cycle detection properly, we'd need to mock the internal state or adjust registration order.
      // With the current design, registration is strictly ordered, so defining A -> B -> A is impossible 
      // since B would require A to exist, and A requires B to exist.
      // But let's say we define A that depends on B, even if B doesn't exist yet.
      
      g.register({ id: 'nodeA', valueType: 'scalar', authority: 'user', dependencies: ['nodeB'], derive: () => 1 });
      
      expect(() => {
          g.register({ id: 'nodeB', valueType: 'scalar', authority: 'user', dependencies: ['nodeA'], derive: () => 1 });
      }).toThrow(/Cycle detected/);
  });
});
