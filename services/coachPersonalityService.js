/**
 * Coaching personality preference helpers (Batch 7).
 * Changing personality never clears conversation history.
 */

import {
  DEFAULT_COACH_PERSONALITY_ID,
  getCoachPersonalityById,
  listCoachPersonalitiesForUi,
  sanitizeCoachPersonalityId,
  buildPersonalityPromptOverlay,
  personalitySafetyInvariants,
} from '../content/coachPersonalities';
import { isCoachPersonalitiesEnabled } from '../config/voiceFlags';
import {
  loadCoachPersonalityId,
  saveCoachPersonalityId,
} from '../utils/storage';

export {
  DEFAULT_COACH_PERSONALITY_ID,
  getCoachPersonalityById,
  listCoachPersonalitiesForUi,
  sanitizeCoachPersonalityId,
  buildPersonalityPromptOverlay,
  personalitySafetyInvariants,
};

export async function getSelectedCoachPersonality() {
  if (!isCoachPersonalitiesEnabled()) {
    return getCoachPersonalityById(DEFAULT_COACH_PERSONALITY_ID);
  }
  const saved = await loadCoachPersonalityId();
  return getCoachPersonalityById(saved || DEFAULT_COACH_PERSONALITY_ID);
}

export async function getSelectedCoachPersonalityId() {
  const personality = await getSelectedCoachPersonality();
  return personality.id;
}

/**
 * Persist personality selection. Does not touch chat history storage.
 */
export async function setSelectedCoachPersonality(personalityId) {
  const id = sanitizeCoachPersonalityId(personalityId);
  await saveCoachPersonalityId(id);
  return getCoachPersonalityById(id);
}

export function personalitiesAvailableForUi() {
  if (!isCoachPersonalitiesEnabled()) {
    return [];
  }
  return listCoachPersonalitiesForUi();
}
