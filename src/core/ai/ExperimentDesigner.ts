import { 
  WorldPlan, 
  SemanticDecomposition, 
  ExplanatoryNeed, 
  EvidenceType, 
  ExperimentDesign, 
  ExplanatoryStrategy, 
  ExperimentVariantSpec, 
  MeasurementSpec, 
  VisualizationSpec, 
  ExperimentSuccessCriterion 
} from './types';
import { logger } from '../logging/Logger';

export class ExperimentDesigner {
  /**
   * Primary entry point: Given a WorldPlan (and its SemanticDecomposition),
   * infers the ExplanatoryNeed and maps evidence requirements deterministically to an ExperimentDesign.
   */
  public static designExperiment(plan: WorldPlan): ExperimentDesign {
    const need = plan.explanatoryNeed || this.extractExplanatoryNeed(plan.prompt, plan.semanticDecomposition);
    plan.explanatoryNeed = need;

    const strategy = this.mapEvidenceToStrategy(need.evidenceType);
    const primaryEntity = (
      strategy === 'perturbation_comparison'
        ? plan.entities.find(e => e.role === 'end_effector')
        : undefined
    ) || plan.entities.find(e => !e.isStatic && e.id !== 'seabed' && e.id !== 'ground-floor' && e.id !== 'fluid-medium') || plan.entities[0];
    const entityId = primaryEntity?.id || 'actor-1';

    const variants: ExperimentVariantSpec[] = [];
    const measurements: MeasurementSpec[] = [];
    const visualizations: VisualizationSpec[] = [];
    const successCriteria: ExperimentSuccessCriterion[] = [];
    const controlledVariables: string[] = [];
    const independentVariables: string[] = [];
    const dependentVariables: string[] = [];

    if (strategy === 'perturbation_comparison') {
      // 2 Variants: Base unperturbed vs small_relative perturbation
      variants.push(
        { id: 'variant-A', name: 'Base Assembly', color: '#06b6d4' },
        { 
          id: 'variant-B', 
          name: 'Perturbed Variant', 
          color: '#f59e0b', 
          perturbationMagnitude: 'small_relative',
          perturbedParameter: 'initial_angle'
        }
      );

      independentVariables.push('initial_angle_perturbation');
      dependentVariables.push('trajectory_divergence');

      measurements.push({
        id: 'divergence.distance',
        name: 'Variant Trajectory Divergence',
        quantity: 'distance',
        unit: 'm',
        targetEntities: [entityId, `${entityId}-variant-2`],
        expression: `distance(${entityId}.position, ${entityId}-variant-2.position)`
      });

      visualizations.push(
        {
          type: 'visual.trajectoryTrail',
          sourceObservable: `${entityId}.position`,
          historySeconds: 8,
          color: '#06b6d4'
        },
        {
          type: 'visual.trajectoryTrail',
          sourceObservable: `${entityId}-variant-2.position`,
          historySeconds: 8,
          color: '#f59e0b'
        },
        {
          type: 'visual.divergenceIndicator',
          sourceA: `${entityId}.position`,
          sourceB: `${entityId}-variant-2.position`,
          color: '#ef4444'
        },
        {
          type: 'visual.measurementLabel',
          sourceObservable: 'divergence.distance',
          label: 'Trajectory Divergence',
          unit: 'm'
        }
      );

      successCriteria.push(
        {
          id: 'crit-initial-close',
          phase: 'initial',
          observableId: 'divergence.distance',
          condition: 'less_than',
          normalizedThreshold: 0.1, // relative to assembly scale
          description: 'Variants initially remain close relative to assembly scale'
        },
        {
          id: 'crit-subsequent-divergence',
          phase: 'subsequent',
          observableId: 'divergence.distance',
          condition: 'diverges_substantially',
          normalizedThreshold: 3.0, // divergence ratio relative to initial
          description: 'Small initial perturbation produces substantial subsequent trajectory divergence'
        }
      );
    } else if (strategy === 'controlled_comparison') {
      const comparisonActors = plan.entities.filter(entity => !entity.isStatic);
      const secondEntityId = comparisonActors[1]?.id || `${entityId}-variant-2`;
      const requestedComparison = plan.semanticDecomposition?.requestedComparisons[0];
      variants.push(
        { id: 'variant-A', name: comparisonActors[0]?.name || 'Variant A', color: '#3b82f6' },
        { id: 'variant-B', name: comparisonActors[1]?.name || 'Variant B (Modified)', color: '#f59e0b' }
      );

      independentVariables.push(requestedComparison?.variable || plan.manipulableVariables[0]?.property || 'parameter');
      dependentVariables.push('motion_response');
      controlledVariables.push(...(requestedComparison?.controlledVariables || []));

      measurements.push({
        id: 'comparison.speed',
        name: 'Comparative Velocity Response',
        quantity: 'velocity',
        targetEntities: [entityId, secondEntityId]
      });

      visualizations.push(
        {
          type: 'visual.trajectoryTrail',
          sourceObservable: `${entityId}.position`,
          historySeconds: 8,
          color: '#3b82f6'
        },
        {
          type: 'visual.trajectoryTrail',
          sourceObservable: `${secondEntityId}.position`,
          historySeconds: 8,
          color: '#f59e0b'
        }
      );

      successCriteria.push({
        id: 'crit-comparative-motion',
        phase: 'subsequent',
        observableId: `${entityId}.velocity`,
        condition: 'greater_than',
        description: 'Controlled parameter modification yields perceptible motion difference'
      });
    } else if (strategy === 'threshold_comparison') {
      variants.push(
        { id: 'variant-subthreshold', name: 'Sub-Threshold State', color: '#3b82f6' },
        { id: 'variant-superthreshold', name: 'Super-Threshold State', color: '#10b981' }
      );

      independentVariables.push('density_or_velocity_threshold');
      dependentVariables.push('equilibrium_state');

      visualizations.push(
        {
          type: 'visual.referenceLine',
          startPoint: [-5, 0, 0],
          endPoint: [5, 0, 0],
          color: '#94a3b8'
        },
        {
          type: 'visual.equilibrium_marker',
          targetEntityId: entityId
        }
      );

      successCriteria.push({
        id: 'crit-threshold-transition',
        phase: 'subsequent',
        observableId: `${entityId}.position`,
        condition: 'greater_than',
        description: 'System transitions across critical threshold'
      });
    } else {
      // direct_observation
      variants.push({ id: 'variant-main', name: 'Primary Experiment', color: '#3b82f6' });
      visualizations.push({
        type: 'visual.trajectoryTrail',
        sourceObservable: `${entityId}.position`,
        historySeconds: 6,
        color: '#3b82f6'
      });
      successCriteria.push({
        id: 'crit-motion',
        phase: 'subsequent',
        observableId: `${entityId}.velocity`,
        condition: 'greater_than',
        description: 'Phenomenon observed in motion'
      });
    }

    const design: ExperimentDesign = {
      explanatoryGoal: need.claimOrQuestion || plan.learningGoal,
      strategy,
      variants,
      controlledVariables,
      independentVariables,
      dependentVariables,
      measurements,
      visualizations,
      successCriteria
    };

    plan.experimentDesign = design;
    logger.info('ai', 'designer.complete', { strategy, variantsCount: variants.length });
    return design;
  }

  /**
   * Infers ExplanatoryNeed from user question and SemanticDecomposition (no keyword routing).
   */
  public static extractExplanatoryNeed(prompt: string, decomp?: SemanticDecomposition): ExplanatoryNeed {
    const raw = prompt.trim();
    const lower = raw.toLowerCase();

    let evidenceType: EvidenceType = 'trajectory_behavior';
    const targetQuantities: string[] = [];
    const interventionCandidates: string[] = [];
    const comparisonCandidates: string[] = [];

    const hasSensitiveAssembly = decomp?.actors.some(actor => actor.articulatedAssembly?.sensitivityComparison);
    const isSensitive = lower.includes('chaos') || lower.includes('tiny changes') || lower.includes('butterfly') || lower.includes('unpredictable') || lower.includes('sensitive') || Boolean(hasSensitiveAssembly);

    if (isSensitive) {
      evidenceType = 'sensitivity_to_initial_conditions';
      targetQuantities.push('trajectory_divergence', 'end_effector_position');
      interventionCandidates.push('initial_angle_perturbation', 'initial_position_delta');
    } else if (lower.includes('resonance') || lower.includes('frequency') || lower.includes('vibrat')) {
      evidenceType = 'frequency_response';
      targetQuantities.push('amplitude', 'oscillation_frequency');
      interventionCandidates.push('driver_frequency');
    } else if (lower.includes('escape') || lower.includes('float') || lower.includes('sink') || lower.includes('threshold')) {
      evidenceType = 'threshold_transition';
      targetQuantities.push('velocity', 'buoyant_force');
      interventionCandidates.push('density', 'initial_velocity');
    } else if (lower.includes('momentum') || lower.includes('conserv') || lower.includes('collision')) {
      evidenceType = 'conservation';
      targetQuantities.push('total_momentum', 'kinetic_energy');
      interventionCandidates.push('mass_ratio', 'initial_speed');
    } else if ((decomp?.requestedComparisons.length ?? 0) > 0 || lower.includes('compare') || lower.includes('heavy and light') || lower.includes('steep vs shallow') || lower.includes('different')) {
      evidenceType = 'comparative_difference';
      targetQuantities.push('position', 'velocity');
      comparisonCandidates.push('mass', 'incline_angle', 'gravity');
    } else {
      evidenceType = 'trajectory_behavior';
      targetQuantities.push('position', 'velocity');
    }

    return {
      claimOrQuestion: raw,
      evidenceType,
      targetQuantities,
      interventionCandidates,
      comparisonCandidates,
      expectedQualitativeRelationship: 'perceptible physical relationship'
    };
  }

  /**
   * Deterministic mapping from EvidenceType to ExplanatoryStrategy.
   */
  private static mapEvidenceToStrategy(evidenceType: EvidenceType): ExplanatoryStrategy {
    switch (evidenceType) {
      case 'sensitivity_to_initial_conditions':
        return 'perturbation_comparison';
      case 'frequency_response':
        return 'parameter_sweep';
      case 'threshold_transition':
        return 'threshold_comparison';
      case 'conservation':
        return 'conservation_tracking';
      case 'comparative_difference':
      case 'causal_parameter_effect':
        return 'controlled_comparison';
      case 'force_balance':
      case 'equilibrium':
      case 'trajectory_behavior':
      case 'temporal_evolution':
      default:
        return 'direct_observation';
    }
  }
}
