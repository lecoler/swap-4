import { readUserPreferences, setUserPreference } from '../../../../../shared/preferences/user-preferences';

export function getStoredExpertModeEnabled(): boolean {
  return readUserPreferences().swap.expertModeEnabled === true;
}

export function storeExpertModeEnabled(enabled: boolean): void {
  setUserPreference('swap', 'expertModeEnabled', enabled);
}
