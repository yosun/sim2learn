export type PointerMotionSample = Readonly<{
  position: readonly [number, number, number];
  timeMs: number;
}>;

export function estimatePointerReleaseVelocity(
  samples: readonly PointerMotionSample[],
  maxSpeedMetersPerSecond = 12,
  sampleWindowMs = 140
): [number, number, number] {
  if (samples.length < 2) return [0, 0, 0];
  const latest = samples[samples.length - 1];
  let earliest = latest;
  for (let index = samples.length - 2; index >= 0; index--) {
    earliest = samples[index];
    if (latest.timeMs - earliest.timeMs >= sampleWindowMs) break;
  }

  const elapsedSeconds = (latest.timeMs - earliest.timeMs) / 1000;
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0.008) return [0, 0, 0];
  const velocity: [number, number, number] = [
    (latest.position[0] - earliest.position[0]) / elapsedSeconds,
    (latest.position[1] - earliest.position[1]) / elapsedSeconds,
    (latest.position[2] - earliest.position[2]) / elapsedSeconds
  ];
  const speed = Math.hypot(...velocity);
  if (!Number.isFinite(speed) || speed <= 0) return [0, 0, 0];
  if (speed <= maxSpeedMetersPerSecond) return velocity;
  const scale = maxSpeedMetersPerSecond / speed;
  return velocity.map(value => value * scale) as [number, number, number];
}
