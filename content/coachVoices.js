/**
 * Selectable coach speaking voices (Batch 7).
 * Independent of coaching personality.
 *
 * Server voices map to OpenAI TTS voices when server TTS is available.
 * Device voices use expo-speech identifiers on the client.
 */

export const DEFAULT_SERVER_TTS_VOICE = 'alloy';

export const SERVER_TTS_VOICES = [
  {
    id: 'alloy',
    label: 'Alloy',
    description: 'Neutral and clear',
    provider: 'openai',
  },
  {
    id: 'echo',
    label: 'Echo',
    description: 'Warm mid-range',
    provider: 'openai',
  },
  {
    id: 'fable',
    label: 'Fable',
    description: 'Expressive British-adjacent',
    provider: 'openai',
  },
  {
    id: 'onyx',
    label: 'Onyx',
    description: 'Deeper and steady',
    provider: 'openai',
  },
  {
    id: 'nova',
    label: 'Nova',
    description: 'Bright and conversational',
    provider: 'openai',
  },
  {
    id: 'shimmer',
    label: 'Shimmer',
    description: 'Soft and light',
    provider: 'openai',
  },
];

export function sanitizeServerTtsVoice(id) {
  const key = String(id || '')
    .trim()
    .toLowerCase();
  return SERVER_TTS_VOICES.some((v) => v.id === key)
    ? key
    : DEFAULT_SERVER_TTS_VOICE;
}

export function listServerTtsVoices() {
  return SERVER_TTS_VOICES.map((v) => ({ ...v }));
}
