export interface ExpressionEvaluationContext {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  speed: number;
  mass: number;
  m: number;
  t: number;
  fluidDensity: number;
  displacedVolume: number;
  gravity_abs: number;
  [key: string]: number;  // allow additional custom parameters
}

/**
 * Safely evaluates a mathematical expression string against a given physics context.
 * Supports math functions (abs, sin, cos, tan, sqrt, exp, pow, min, max) and variables (x, y, z, vx, vy, vz, speed, mass, m, t).
 */
export function evaluatePhysicsExpression(
  expression: string,
  ctx: ExpressionEvaluationContext
): number {
  if (!expression || typeof expression !== 'string') return 0;
  const trimmed = expression.trim();
  if (!trimmed || trimmed === '0') return 0;

  try {
    const keys = Object.keys(ctx);
    const values = Object.values(ctx);

    const mathKeys = ['abs', 'sin', 'cos', 'tan', 'sqrt', 'exp', 'pow', 'min', 'max', 'PI', 'E'];
    const mathValues = mathKeys.map(k => (Math as any)[k]);

    const evaluator = new Function(...keys, ...mathKeys, `return Number(${trimmed}) || 0;`);
    
    const result = evaluator(...values, ...mathValues);
    return isFinite(result) ? result : 0;
  } catch (err) {
    return 0;
  }
}
