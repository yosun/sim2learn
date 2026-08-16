import { ObservableDefinition, ObservableState, ObservableContext } from "./schema";

type Subscriber = (state: ObservableState) => void;

export class ObservableGraph implements ObservableContext {
  private observables = new Map<string, ObservableDefinition>();
  private states = new Map<string, ObservableState>();
  private subscribers = new Map<string, Set<Subscriber>>();

  // Topo-sort related
  private dependencies = new Map<string, Set<string>>(); // A depends on [B, C]
  private dependents = new Map<string, Set<string>>(); // A is dependency for [D, E]

  private globalSubscribers = new Set<() => void>();

  public getAllStates(): Map<string, ObservableState> {
    return new Map(this.states);
  }

  public getAllObservables(): Map<string, ObservableDefinition> {
    return new Map(this.observables);
  }

  public subscribeAll(callback: () => void): () => void {
    this.globalSubscribers.add(callback);
    // Initial call
    try { callback(); } catch {}
    return () => {
      this.globalSubscribers.delete(callback);
    };
  }

  private notifyGlobalSubscribers(): void {
    for (const sub of this.globalSubscribers) {
      try {
        sub();
      } catch {}
    }
  }

  public register(def: ObservableDefinition, initialValue?: unknown): void {
    if (this.observables.has(def.id)) {
      throw new Error(`Observable ${def.id} already registered`);
    }

    this.observables.set(def.id, def);
    this.dependencies.set(def.id, new Set(def.dependencies || []));
    this.dependents.set(def.id, new Set());

    // Build dependents graph
    if (def.dependencies) {
      for (const dep of def.dependencies) {
        if (!this.dependents.has(dep)) {
          this.dependents.set(dep, new Set());
        }
        this.dependents.get(dep)!.add(def.id);
      }
    }

    this.detectCycles(def.id);

    // Initial state
    this.states.set(def.id, {
      id: def.id,
      value: initialValue !== undefined ? initialValue : this.computeDerived(def.id),
      version: 0,
      lastUpdatedBy: def.authority,
      timestamp: Date.now(),
    });

    this.notifyGlobalSubscribers();
  }

  public unregister(id: string): void {
    const def = this.observables.get(id);
    if (!def) return;

    if (def.dependencies) {
      for (const dep of def.dependencies) {
        this.dependents.get(dep)?.delete(id);
      }
    }

    this.observables.delete(id);
    this.states.delete(id);
    this.dependencies.delete(id);
    this.dependents.delete(id);
    this.subscribers.delete(id);

    this.notifyGlobalSubscribers();
  }

  public has(id: string): boolean {
    return this.observables.has(id);
  }

  public set(id: string, value: unknown, source: string): void {
    const def = this.observables.get(id);
    if (!def) {
      throw new Error(`Observable ${id} not found`);
    }

    if (def.derive) {
      throw new Error(`Cannot manually set derived observable ${id}`);
    }

    this.updateState(id, value, source);
    this.propagate(id, source);
  }

  public get(id: string): unknown {
    const state = this.states.get(id);
    if (!state) {
      throw new Error(`Observable ${id} not found`);
    }
    return state.value;
  }

  public subscribe(id: string, callback: Subscriber): () => void {
    if (!this.subscribers.has(id)) {
      this.subscribers.set(id, new Set());
    }
    this.subscribers.get(id)!.add(callback);

    // Initial call
    const state = this.states.get(id);
    if (state) callback(state);

    return () => {
      this.subscribers.get(id)?.delete(callback);
    };
  }

  private updateState(id: string, value: unknown, source: string): void {
    const currentState = this.states.get(id);
    this.states.set(id, {
      id,
      value,
      version: (currentState?.version || 0) + 1,
      lastUpdatedBy: source,
      timestamp: Date.now(),
    });

    const newState = this.states.get(id)!;
    const subs = this.subscribers.get(id);
    if (subs) {
      for (const sub of subs) {
        sub(newState);
      }
    }

    this.notifyGlobalSubscribers();
  }

  private propagate(startId: string, source: string): void {
    const queue = [startId];
    const visited = new Set<string>();

    while (queue.length > 0) {
      const currentId = queue.shift()!;
      if (visited.has(currentId)) continue;
      visited.add(currentId);

      const deps = this.dependents.get(currentId);
      if (deps) {
        for (const dependentId of deps) {
          const dependentDef = this.observables.get(dependentId);
          if (dependentDef && dependentDef.derive) {
            const newValue = this.computeDerived(dependentId);
            this.updateState(dependentId, newValue, source);
            queue.push(dependentId);
          }
        }
      }
    }
  }

  private computeDerived(id: string): unknown {
    const def = this.observables.get(id);
    if (!def || !def.derive) return undefined;
    return def.derive(this);
  }

  private detectCycles(startId: string): void {
    const visited = new Set<string>();
    const recursionStack = new Set<string>();

    const dfs = (nodeId: string) => {
      if (recursionStack.has(nodeId)) {
        throw new Error(`Cycle detected involving observable ${nodeId}`);
      }
      if (visited.has(nodeId)) return;

      visited.add(nodeId);
      recursionStack.add(nodeId);

      const deps = this.dependencies.get(nodeId);
      if (deps) {
        for (const dep of deps) {
          dfs(dep);
        }
      }

      recursionStack.delete(nodeId);
    };

    dfs(startId);
  }
}
