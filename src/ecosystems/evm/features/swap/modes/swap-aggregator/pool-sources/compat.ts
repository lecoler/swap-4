export { checkAborted } from '../../../../../../../shared/async/abort';
export const defer = (run: () => void) => { void Promise.resolve().then(run); };
