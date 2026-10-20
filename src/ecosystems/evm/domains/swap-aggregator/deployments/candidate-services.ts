import type { QuoteServiceConfig } from '../layered-types';
import { BSC_CANDIDATE_SERVICE } from './bsc-candidates';
import verified from './candidate-services.json';

// Add chain entries only after its LayeredPathQuoter receipt/runtime verification.
// An undeployed preview must never become a production quote target.
export const CANDIDATE_SERVICES: Readonly<Partial<Record<number, QuoteServiceConfig>>> = {
  ...(verified as Partial<Record<number, QuoteServiceConfig>>),
  ...(BSC_CANDIDATE_SERVICE ? { 56: BSC_CANDIDATE_SERVICE } : {}),
};
