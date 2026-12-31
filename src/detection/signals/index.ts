import { ContinuitySignal } from './behaviour/ContinuitySignal';
import { CoordinationSignal } from './behaviour/CoordinationSignal';
import { NavigationSignal } from './behaviour/NavigationSignal';
import { RouteFocusSignal } from './behaviour/RouteFocusSignal';
import { RouteSwarmSignal } from './behaviour/RouteSwarmSignal';
import { SequenceSignal } from './behaviour/SequenceSignal';
import { SessionCadenceSignal } from './behaviour/SessionCadenceSignal';
import { SessionUniformitySignal } from './behaviour/SessionUniformitySignal';
import { QuantizationSignal } from './evasion/QuantizationSignal';
import { SyntheticRandomnessSignal } from './evasion/SyntheticRandomnessSignal';
import { MethodTamperingSignal } from './reconnaissance/MethodTamperingSignal';
import { NotFoundSignal } from './reconnaissance/NotFoundSignal';
import { ProbingSignal } from './reconnaissance/ProbingSignal';
import type { SignalDetector } from './SignalDetector';
import { AutocorrelationSignal } from './timing/AutocorrelationSignal';
import { ComplexitySignal } from './timing/ComplexitySignal';
import { EntropySignal } from './timing/EntropySignal';
import { PeriodicitySignal } from './timing/PeriodicitySignal';
import { PhaseLockSignal } from './timing/PhaseLockSignal';
import { PredictabilitySignal } from './timing/PredictabilitySignal';
import { RegularitySignal } from './timing/RegularitySignal';
import { SampleEntropySignal } from './timing/SampleEntropySignal';

/**
 * Creates the 21 built-in detectors, grouped by what they catch: timing
 * regularity, evasion (fake randomness), behaviour / long horizon, and
 * reconnaissance (route fixation, scanning and vulnerability probes).
 *
 * @returns A new array of detectors (safe to extend or filter).
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function createDefaultDetectors(): SignalDetector[] {
  return [
    new RegularitySignal(),
    new EntropySignal(),
    new PeriodicitySignal(),
    new AutocorrelationSignal(),
    new ContinuitySignal(),
    new SampleEntropySignal(),
    new ComplexitySignal(),
    new PredictabilitySignal(),
    new PhaseLockSignal(),
    new QuantizationSignal(),
    new SyntheticRandomnessSignal(),
    new SessionCadenceSignal(),
    new SessionUniformitySignal(),
    new NavigationSignal(),
    new CoordinationSignal(),
    new SequenceSignal(),
    new RouteFocusSignal(),
    new RouteSwarmSignal(),
    new NotFoundSignal(),
    new ProbingSignal(),
    new MethodTamperingSignal(),
  ];
}

export {
  AutocorrelationSignal,
  ComplexitySignal,
  ContinuitySignal,
  CoordinationSignal,
  EntropySignal,
  MethodTamperingSignal,
  NavigationSignal,
  NotFoundSignal,
  PeriodicitySignal,
  PhaseLockSignal,
  PredictabilitySignal,
  ProbingSignal,
  QuantizationSignal,
  RegularitySignal,
  RouteFocusSignal,
  RouteSwarmSignal,
  SampleEntropySignal,
  SequenceSignal,
  SessionCadenceSignal,
  SessionUniformitySignal,
  SyntheticRandomnessSignal,
};
export { activeHourRatio } from './behaviour/ContinuitySignal';
export { ascending, descending } from './scales';
export type { SignalDetector, SignalResult } from './SignalDetector';
