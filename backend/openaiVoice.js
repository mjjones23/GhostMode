/**
 * Production-capable OpenAI STT (Whisper) + TTS integrations.
 * Uses the same OPENAI_API_KEY as chat — never exposed to the client.
 *
 * Models (overridable via env):
 *   OPENAI_STT_MODEL (default whisper-1)
 *   OPENAI_TTS_MODEL (default tts-1)
 *
 * Tests inject a mock client via __setOpenAIVoiceClientForTests — no paid calls.
 */

const fs = require('fs');
const { getOpenAIClient, isOpenAIConfigured } = require('./openaiCoach');

const OPENAI_TTS_VOICES = [
  'alloy',
  'echo',
  'fable',
  'onyx',
  'nova',
  'shimmer',
];

const DEFAULT_TTS_VOICE = 'alloy';

/** @type {null | object} */
let testClient = null;

function __setOpenAIVoiceClientForTests(client) {
  testClient = client;
}

function __clearOpenAIVoiceClientForTests() {
  testClient = null;
}

function getVoiceClient() {
  if (testClient) return testClient;
  return getOpenAIClient();
}

function isVoiceAiConfigured() {
  if (testClient) return true;
  return isOpenAIConfigured();
}

function sanitizeTtsVoice(raw) {
  const id = String(raw || '')
    .trim()
    .toLowerCase();
  if (OPENAI_TTS_VOICES.includes(id)) return id;
  return DEFAULT_TTS_VOICE;
}

function sttModel() {
  return String(process.env.OPENAI_STT_MODEL || 'whisper-1').trim() || 'whisper-1';
}

function ttsModel() {
  return String(process.env.OPENAI_TTS_MODEL || 'tts-1').trim() || 'tts-1';
}

/**
 * Transcribe a local audio file path with OpenAI Whisper-compatible API.
 * Deletes nothing — caller owns temp file lifecycle.
 */
async function transcribeAudioFile(filePath, { language = 'en' } = {}) {
  const openai = getVoiceClient();
  if (!openai) {
    const err = new Error('OPENAI_API_KEY is not configured');
    err.code = 'not_configured';
    throw err;
  }
  if (!filePath || !fs.existsSync(filePath)) {
    const err = new Error('audio_file_missing');
    err.code = 'audio_file_missing';
    throw err;
  }

  const transcription = await openai.audio.transcriptions.create({
    file: fs.createReadStream(filePath),
    model: sttModel(),
    language: language || undefined,
  });

  const text = String(transcription?.text || '').trim();
  return {
    text,
    model: sttModel(),
    provider: 'openai',
  };
}

/**
 * Synthesize speech — returns MP3 Buffer.
 */
async function synthesizeSpeech(text, { voice = DEFAULT_TTS_VOICE } = {}) {
  const openai = getVoiceClient();
  if (!openai) {
    const err = new Error('OPENAI_API_KEY is not configured');
    err.code = 'not_configured';
    throw err;
  }

  const input = String(text || '').trim().slice(0, 500);
  if (!input) {
    const err = new Error('text_required');
    err.code = 'text_required';
    throw err;
  }

  const safeVoice = sanitizeTtsVoice(voice);
  const response = await openai.audio.speech.create({
    model: ttsModel(),
    voice: safeVoice,
    input,
    response_format: 'mp3',
  });

  const buffer = Buffer.from(await response.arrayBuffer());
  return {
    buffer,
    mimeType: 'audio/mpeg',
    voice: safeVoice,
    model: ttsModel(),
    provider: 'openai',
  };
}

module.exports = {
  OPENAI_TTS_VOICES,
  DEFAULT_TTS_VOICE,
  sanitizeTtsVoice,
  isVoiceAiConfigured,
  transcribeAudioFile,
  synthesizeSpeech,
  __setOpenAIVoiceClientForTests,
  __clearOpenAIVoiceClientForTests,
};
