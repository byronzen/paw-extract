import type { Profile } from '../game/types';
import { createProfile, deserializeProfile, serializeProfile } from '../game/upgrades';

const STORAGE_KEY = 'paw-extract.profile.v1';

export function loadProfile(): Profile {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? deserializeProfile(saved) : createProfile();
  } catch {
    return createProfile();
  }
}

export function saveProfile(profile: Profile): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, serializeProfile(profile));
    return true;
  } catch {
    return false;
  }
}
