/**
 * Backend voice STT/TTS/auth/usage tests with mocked OpenAI (no paid calls).
 * Run: node backend/test-voice.js
 */
process.env.REQUIRE_FIREBASE_IDENTITY = '0';
process.env.USAGE_ALLOW_FILE_LEDGER = '1';
process.env.USAGE_STORE = 'file';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const express = require('express');

const {
  __setOpenAIVoiceClientForTests,
  __clearOpenAIVoiceClientForTests,
  sanitizeTtsVoice,
} = require('./openaiVoice');
const {
  __resetVoiceSessionsForTests,
} = require('./voiceSessionStore');
const {
  __resetVoiceUsageForTests,
  getVoiceUsageStatus,
  recordServerVoiceUsage,
} = require('./voiceUsageStore');
const {
  __resetVoiceRateLimitForTests,
} = require('./voiceRateLimit');
const { mintSessionToken, parseSessionToken } = require('./voiceAuth');
const voiceRoutes = require('./routes/voice');

function mockOpenAI() {
  return {
    audio: {
      transcriptions: {
        create: async () => ({ text: 'I miss them but I will stay in no contact.' }),
      },
      speech: {
        create: async ({ voice, input }) => {
          assert.ok(input);
          assert.ok(voice);
          return {
            arrayBuffer: async () => Buffer.from('fake-mp3-bytes'),
          };
        },
      },
    },
  };
}

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

async function run() {
  __resetVoiceSessionsForTests();
  __resetVoiceUsageForTests();
  __resetVoiceRateLimitForTests();
  __setOpenAIVoiceClientForTests(mockOpenAI());

  assert.strictEqual(sanitizeTtsVoice('NOVA'), 'nova');
  assert.strictEqual(sanitizeTtsVoice('nope'), 'alloy');

  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use(voiceRoutes);
  const { server, port } = await listen(app);
  const base = `http://127.0.0.1:${port}`;

  try {
    const status = await fetch(`${base}/voice/status`).then((r) => r.json());
    assert.strictEqual(status.sttConfigured, true);
    assert.strictEqual(status.ttsConfigured, true);
    assert.strictEqual(status.realtimeActivated, false);
    assert.strictEqual(status.handsFreeActivated, false);

    const start = await fetch(`${base}/voice/session/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        accountId: 'local:voice-test@example.com',
        personalityId: 'direct',
      }),
    });
    const startData = await start.json();
    assert.strictEqual(start.status, 200);
    assert.ok(startData.sessionToken);
    assert.ok(startData.sessionId);

    const parsed = parseSessionToken(startData.sessionToken);
    assert.strictEqual(parsed.sessionId, startData.sessionId);
    assert.strictEqual(parsed.accountId, 'local:voice-test@example.com');

    // Client cannot inflate billable meters
    const clientMeter = await fetch(`${base}/voice/usage/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        accountId: 'local:voice-test@example.com',
        type: 'stt',
      }),
    }).then((r) => r.json());
    assert.strictEqual(clientMeter.accepted, false);

    const before = getVoiceUsageStatus('local:voice-test@example.com');

    // Transcribe without token → 401
    const unauth = await fetch(`${base}/voice/transcribe`, { method: 'POST' });
    assert.strictEqual(unauth.status, 401);

    // Full STT with multipart + token
    const tmp = path.join(os.tmpdir(), `gm-voice-test-${Date.now()}.m4a`);
    fs.writeFileSync(tmp, Buffer.from('not-real-audio-but-present'));
    const form = new FormData();
    const blob = new Blob([fs.readFileSync(tmp)], { type: 'audio/m4a' });
    form.append('audio', blob, 'voice.m4a');

    const stt = await fetch(`${base}/voice/transcribe`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${startData.sessionToken}`,
      },
      body: form,
    });
    const sttData = await stt.json();
    assert.strictEqual(stt.status, 200, JSON.stringify(sttData));
    assert.ok(sttData.transcript.includes('no contact'));
    assert.strictEqual(sttData.provider, 'openai');
    fs.unlinkSync(tmp);

    const afterStt = getVoiceUsageStatus('local:voice-test@example.com');
    assert.ok(afterStt.stt > before.stt);

    // TTS with selected voice
    const tts = await fetch(`${base}/voice/speak`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${startData.sessionToken}`,
      },
      body: JSON.stringify({
        text: 'Stay with your plan tonight.',
        voice: 'nova',
      }),
    });
    const ttsData = await tts.json();
    assert.strictEqual(tts.status, 200, JSON.stringify(ttsData));
    assert.ok(ttsData.audioBase64);
    assert.strictEqual(ttsData.voice, 'nova');

    const afterTts = getVoiceUsageStatus('local:voice-test@example.com');
    assert.ok(afterTts.tts > afterStt.tts);

    // Forged token rejected
    const forged = mintSessionToken({
      id: 'deadbeef',
      accountId: 'local:hacker@example.com',
      expiresAt: Date.now() + 60000,
    });
    const bad = await fetch(`${base}/voice/speak`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${forged}`,
      },
      body: JSON.stringify({ text: 'hello' }),
    });
    assert.strictEqual(bad.status, 401);

    // End requires token for accounted session
    const endUnauth = await fetch(`${base}/voice/session/end`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: startData.sessionId,
        accountId: 'local:voice-test@example.com',
      }),
    });
    assert.strictEqual(endUnauth.status, 401);

    const end = await fetch(`${base}/voice/session/end`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${startData.sessionToken}`,
      },
      body: JSON.stringify({ sessionId: startData.sessionId }),
    });
    assert.strictEqual(end.status, 200);

    await recordServerVoiceUsage('local:voice-test@example.com', 'chat_response');
    const usage = getVoiceUsageStatus('local:voice-test@example.com');
    assert.ok(usage.storage.durable);

    console.log('test-voice: ok');
  } finally {
    server.close();
    __clearOpenAIVoiceClientForTests();
    __resetVoiceSessionsForTests();
    __resetVoiceUsageForTests();
    __resetVoiceRateLimitForTests();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
