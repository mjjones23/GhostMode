/**
 * Local voice usage counters for UX / Batch 8 prep.
 * Billable STT/TTS/chat meters are server-authoritative and cannot be
 * incremented via client /voice/usage/event for those types.
 */

import {
  loadVoiceUsageStats,
  saveVoiceUsageStats,
} from '../utils/storage';

function emptyStats() {
  return {
    sessions: 0,
    turns: 0,
    sttRequests: 0,
    ttsRequests: 0,
    chatRequests: 0,
    totalListenMs: 0,
    updatedAt: null,
    note: 'local_ux_only',
  };
}

export async function getLocalVoiceUsageStats() {
  const stats = await loadVoiceUsageStats();
  return { ...emptyStats(), ...(stats || {}) };
}

export async function recordLocalVoiceUsage(type, meta = {}) {
  const stats = await getLocalVoiceUsageStats();
  if (type === 'session_start') stats.sessions += 1;
  if (type === 'session_end' && Number.isFinite(meta.listenMs)) {
    stats.totalListenMs += Math.max(0, meta.listenMs);
  }
  if (type === 'turn') stats.turns += 1;
  if (type === 'stt') stats.sttRequests += 1;
  if (type === 'tts') stats.ttsRequests += 1;
  if (type === 'chat_response') stats.chatRequests += 1;
  if (Number.isFinite(meta.listenMs) && type !== 'session_end') {
    stats.totalListenMs += Math.max(0, meta.listenMs);
  }
  stats.updatedAt = new Date().toISOString();
  await saveVoiceUsageStats(stats);
  return stats;
}

/**
 * @deprecated Client cannot write billable meters. Kept for API compatibility.
 */
export async function syncVoiceUsageEvent(options = {}) {
  const local = await recordLocalVoiceUsage(options.type || 'ui', {
    listenMs: options.durationMs,
  });
  return {
    ok: true,
    local,
    synced: false,
    accepted: false,
    reason: 'billable_usage_is_server_authoritative',
  };
}
