import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioOscillatorBankCapability,
  EntityDefinition,
  SimulationCausalModelCapability,
  VisualGraphCapability
} from '../../core/document/schema';
import { WorldRuntime } from '../../core/runtime/WorldRuntime';
import { useAppStore } from '../../ui/store';

type Representation = Readonly<{
  entity: EntityDefinition;
  model: SimulationCausalModelCapability;
  graph?: VisualGraphCapability;
  audio?: AudioOscillatorBankCapability;
}>;

export function CausalRepresentations({ runtime }: { runtime: WorldRuntime }) {
  const experienceMode = useAppStore(state => state.experienceMode);
  const learnerPhase = useAppStore(state => state.learnerPhase);
  const [, setRevision] = useState(0);
  const refreshAccumulator = useRef(0);
  useFrame((_, delta) => {
    refreshAccumulator.current += delta;
    if (refreshAccumulator.current >= 0.1) {
      refreshAccumulator.current = 0;
      setRevision(revision => revision + 1);
    }
  });
  const representations = useMemo(() => Object.values(runtime.document.entities).flatMap(entity => {
    const model = entity.capabilities.find(
      (capability): capability is SimulationCausalModelCapability => capability.type === 'simulation.causalModel'
    );
    if (!model) return [];
    const graph = entity.capabilities.find(
      (capability): capability is VisualGraphCapability => capability.type === 'visual.graph'
    );
    const audio = entity.capabilities.find(
      (capability): capability is AudioOscillatorBankCapability => capability.type === 'audio.oscillatorBank'
    );
    return [{ entity, model, graph, audio }];
  }), [runtime]);

  if (representations.length === 0 || (experienceMode === 'learn' && learnerPhase === 'predict')) return null;
  return (
    <Html fullscreen style={{ pointerEvents: 'none' }}>
      <div style={{
        position: 'absolute',
        top: experienceMode === 'learn' ? 166 : 80,
        right: experienceMode === 'learn' ? 22 : 180,
        bottom: experienceMode === 'learn' ? 310 : 110,
        display: 'grid',
        alignContent: 'start',
        gap: 10,
        width: 360,
        overflowY: 'auto',
        pointerEvents: 'none'
      }}>
        {representations.map(representation => (
          <CausalRepresentationCard
            key={`${representation.entity.id}:${representation.model.id}`}
            runtime={runtime}
            representation={representation}
          />
        ))}
      </div>
    </Html>
  );
}

function CausalRepresentationCard({
  runtime,
  representation
}: {
  runtime: WorldRuntime;
  representation: Representation;
}) {
  const history = runtime.causalModels.getHistory(representation.entity.id, representation.model.id);
  const values = runtime.causalModels.getValues(representation.entity.id, representation.model.id);
  const windowStart = Math.max(0, (history.at(-1)?.timeSeconds ?? 0) - (representation.graph?.historySeconds ?? 20));
  const visibleHistory = history.filter(sample => sample.timeSeconds >= windowStart);

  return (
    <section style={{
      pointerEvents: 'none',
      color: '#e2e8f0',
      background: 'rgba(2, 6, 23, 0.9)',
      border: '1px solid rgba(96, 165, 250, 0.35)',
      borderRadius: 12,
      padding: '12px 14px',
      boxShadow: '0 12px 38px rgba(0,0,0,0.42)',
      backdropFilter: 'blur(12px)'
    }} data-testid="causal-representation-card" data-semantic-role="primary-observable">
      <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 3 }}>{representation.model.title}</div>
      {representation.graph && (
        <GraphView graph={representation.graph} history={visibleHistory} />
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px 10px', marginTop: 6 }}>
        {representation.model.states.map(state => (
          <span key={state.id} style={{ fontSize: 10, color: '#94a3b8' }}>
            {state.label}: <strong style={{ color: '#f8fafc' }}>{(values[state.id] ?? state.initialValue).toFixed(3)} {state.unit}</strong>
          </span>
        ))}
      </div>
      {representation.audio && (
        <OscillatorBankControl
          audio={representation.audio}
          frequencyHz={values[representation.audio.frequencyParameterId] ?? 220}
        />
      )}
    </section>
  );
}

function GraphView({
  graph,
  history
}: {
  graph: VisualGraphCapability;
  history: readonly Readonly<{ timeSeconds: number; values: Readonly<Record<string, number>> }>[];
}) {
  const width = 330;
  const height = 130;
  const values = history.flatMap(sample => graph.series.map(series => sample.values[series.stateId]).filter(Number.isFinite));
  const minY = Math.min(...values, -1);
  const maxY = Math.max(...values, 1);
  const ySpan = Math.max(1e-9, maxY - minY);
  const minTime = history[0]?.timeSeconds ?? 0;
  const maxTime = history.at(-1)?.timeSeconds ?? minTime + 1;
  const timeSpan = Math.max(1e-9, maxTime - minTime);

  return (
    <div aria-label={graph.title} style={{ marginTop: 7 }}>
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} role="img">
        <rect x="0" y="0" width={width} height={height} rx="7" fill="#07111f" />
        <line x1="28" y1={height - 20} x2={width - 5} y2={height - 20} stroke="#334155" />
        <line x1="28" y1="5" x2="28" y2={height - 20} stroke="#334155" />
        {graph.series.map(series => {
          const points = history.map(sample => {
            const x = 28 + ((sample.timeSeconds - minTime) / timeSpan) * (width - 35);
            const raw = sample.values[series.stateId] ?? 0;
            const y = 5 + (1 - (raw - minY) / ySpan) * (height - 25);
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          }).join(' ');
          return <polyline key={series.stateId} points={points} fill="none" stroke={series.color} strokeWidth="2" />;
        })}
        <text x={width / 2} y={height - 4} textAnchor="middle" fill="#64748b" fontSize="8">{graph.xAxisLabel}</text>
      </svg>
      <div style={{ display: 'flex', gap: 10, marginTop: 3 }}>
        {graph.series.map(series => (
          <span key={series.stateId} style={{ color: series.color, fontSize: 9 }}>● {series.label}</span>
        ))}
      </div>
    </div>
  );
}

function OscillatorBankControl({
  audio,
  frequencyHz
}: {
  audio: AudioOscillatorBankCapability;
  frequencyHz: number;
}) {
  const [playing, setPlaying] = useState(false);
  const nodes = useRef<{ context: AudioContext; oscillators: OscillatorNode[] } | null>(null);

  const stop = () => {
    const active = nodes.current;
    nodes.current = null;
    if (active) {
      for (const oscillator of active.oscillators) {
        try { oscillator.stop(); } catch {}
      }
      void active.context.close();
    }
    setPlaying(false);
  };

  const start = () => {
    stop();
    const AudioContextConstructor = window.AudioContext
      ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextConstructor) return;
    const context = new AudioContextConstructor();
    const master = context.createGain();
    master.gain.value = audio.outputGain;
    master.connect(context.destination);
    const oscillators = audio.harmonics.map(harmonic => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = Math.max(20, Math.min(18000, frequencyHz * harmonic.multiple));
      gain.gain.value = harmonic.amplitude;
      oscillator.connect(gain);
      gain.connect(master);
      oscillator.start();
      return oscillator;
    });
    nodes.current = { context, oscillators };
    setPlaying(true);
  };

  useEffect(() => stop, []);

  return (
    <button
      type="button"
      onClick={playing ? stop : start}
      style={{
        pointerEvents: 'auto',
        marginTop: 8,
        border: '1px solid #0ea5e9',
        background: playing ? '#075985' : '#0c4a6e',
        color: '#e0f2fe',
        borderRadius: 7,
        padding: '5px 9px',
        cursor: 'pointer',
        fontSize: 10,
        fontWeight: 700
      }}
    >
      {playing ? '■ Stop sound' : `▶ ${audio.label}`}
    </button>
  );
}
