import test from 'node:test';
import assert from 'node:assert/strict';
import { aiSettings, complete, resolveModel } from '../scripts/lib/llm.mjs';
import { serviceForKey, pickModel, AI_KEY_NAMES } from '../scripts/lib/ai-services.mjs';
import { makeRepo } from './helpers.mjs';

function recorder(reply, status = 200) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, headers: init.headers, body: init.body ? JSON.parse(init.body) : null });
    return { ok: status < 300, status, json: async () => reply, text: async () => JSON.stringify(reply) };
  };
  return { calls, fetchImpl };
}

const pick = (s) => s && { service: s.service, provider: s.provider, url: s.url, model: s.model };

test('any key: the key itself says which service it belongs to', () => {
  const want = {
    'sk-ant-api03-abc': 'anthropic',
    'otk_v1_eu_abc': 'otari-eu',
    'otk_abc': 'otari',
    'sk-or-v1-abc': 'openrouter',
    'sk-proj-abc': 'openai',
    // Built from parts so secret scanners do not mistake this made-up key for a real one.
    [['sk-abc', 'T3BlbkFJ', 'xyz'].join('')]: 'openai',
    'AIzaSyAbc': 'gemini',
    'AQ.test-key-abc': 'gemini',
    'gsk_abc': 'groq',
    'xai-abc': 'xai',
    'pplx-abc': 'perplexity',
    'csk-abc': 'cerebras',
    'nvapi-abc': 'nvidia',
    'fw_abc': 'fireworks',
    'hf_abc': 'huggingface',
    'tgp_v1_abc': 'together',
  };
  for (const [key, id] of Object.entries(want)) assert.equal(serviceForKey(key)?.id, id, key);
  assert.equal(serviceForKey('3f9a0c1d2e'), null, 'a key without a stamp is not guessed');
  assert.equal(serviceForKey('sk-0123456789abcdef0123456789abcdef'), null, 'a plain sk- key could be several services');
});

test('settings: Otari, Gemini and Claude keys work with no other setting', () => {
  const r = makeRepo();
  try {
    assert.equal(aiSettings(r.dir, {}), null, 'no key: the AI note is off');
    assert.deepEqual(pick(aiSettings(r.dir, { PROOF_PR_AI_KEY: 'otk_abc' })), {
      service: 'otari',
      provider: 'openai',
      url: 'https://api.otari.ai/api/v1',
      model: 'alibaba/qwen3.8-flash',
    });
    assert.equal(aiSettings(r.dir, { PROOF_PR_AI_KEY: 'otk_v1_eu_abc' }).url, 'https://eu.api.otari.ai/api/v1');
    assert.deepEqual(pick(aiSettings(r.dir, { PROOF_PR_AI_KEY: 'AQ.Ab8abc' })), {
      service: 'gemini',
      provider: 'openai',
      url: 'https://generativelanguage.googleapis.com/v1beta/openai',
      model: 'models/gemini-3.8-flash',
    });
    assert.deepEqual(pick(aiSettings(r.dir, { PROOF_PR_AI_KEY: 'sk-ant-abc' })), {
      service: 'anthropic',
      provider: 'anthropic',
      url: 'https://api.anthropic.com',
      model: 'claude-opus-5-5',
    });
  } finally {
    r.cleanup();
  }
});

test('settings: a key without a stamp goes by its name, or by one word in the settings, never by guessing', () => {
  const r = makeRepo();
  try {
    assert.equal(aiSettings(r.dir, { MISTRAL_API_KEY: 'abc' }).service, 'mistral');
    assert.equal(aiSettings(r.dir, { DEEPSEEK_API_KEY: 'sk-0123' }).service, 'deepseek');
    assert.throws(() => aiSettings(r.dir, { PROOF_PR_AI_KEY: '3f9a0c1d2e' }), /cannot tell which AI service.*never tries a key/);

    r.write('.proof-pr.json', JSON.stringify({ ai: { service: 'mistral' } }));
    assert.deepEqual(pick(aiSettings(r.dir, { PROOF_PR_AI_KEY: '3f9a0c1d2e' })), {
      service: 'mistral',
      provider: 'openai',
      url: 'https://api.mistral.ai/v1',
      model: null,
    });
    r.write('.proof-pr.json', JSON.stringify({ ai: { service: 'nope' } }));
    assert.throws(() => aiSettings(r.dir, { PROOF_PR_AI_KEY: 'x' }), /Unknown AI service "nope"/);

    r.write('.proof-pr.json', JSON.stringify({ ai: { url: 'https://llm.company.example/v1', model: 'house-model' } }));
    assert.deepEqual(pick(aiSettings(r.dir, { PROOF_PR_AI_KEY: '3f9a0c1d2e' })), {
      service: null,
      provider: 'openai',
      url: 'https://llm.company.example/v1',
      model: 'house-model',
    });

    r.write('.proof-pr.json', JSON.stringify({ ai: { service: 'ollama' } }));
    const local = aiSettings(r.dir, {});
    assert.deepEqual([local.service, local.url, local.key], ['ollama', 'http://localhost:11434/v1', '']);
  } finally {
    r.cleanup();
  }
});

test('no model set: proof-pr asks the service for its models and picks a fast, low-cost chat model', async () => {
  assert.equal(pickModel(['text-embedding-3', 'whisper-1', 'big-model-pro', 'big-model-flash', 'big-model-flash-preview']), 'big-model-flash');
  assert.equal(pickModel(['models/gemini-x-flash', 'models/embedding-001']), 'gemini-x-flash');
  assert.equal(pickModel(['tts-1', 'omni-moderation']), null);

  const rec = recorder({ data: [{ id: 'mistral-embed' }, { id: 'mistral-large-latest' }, { id: 'mistral-small-latest' }] });
  const model = await resolveModel({ provider: 'openai', url: 'https://api.mistral.ai/v1', model: null, key: 'k', serviceName: 'Mistral' }, rec.fetchImpl);
  assert.equal(model, 'mistral-small-latest');
  assert.equal(rec.calls[0].url, 'https://api.mistral.ai/v1/models');
  assert.equal(rec.calls[0].headers.Authorization, 'Bearer k');
});

test('"best" picks the strongest model in a list, newest first', () => {
  assert.equal(pickModel(['gemini-3.8-flash', 'gemini-2.5-pro', 'gemini-3.8-pro', 'gemini-3.8-flash-lite', 'text-embedding-004'], 'best'), 'gemini-3.8-pro');
  assert.equal(pickModel(['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'], 'best'), 'claude-opus-5-5');
  assert.equal(pickModel(['claude-opus-5-5', 'claude-fable-5-2', 'claude-sonnet-5-5'], 'best'), 'claude-fable-5-2');
  assert.equal(pickModel(['llama-3.1-8b-instant', 'llama-3.3-70b-versatile', 'whisper-large-v3'], 'best'), 'llama-3.3-70b-versatile');
  assert.equal(pickModel(['gemini-3.8-flash', 'gemini-3.8-pro'], 'fast'), 'gemini-3.8-flash', '"gemini" is not "mini"');
  assert.equal(pickModel(['gpt-5.5', 'gpt-5.5-mini'], 'fast'), 'gpt-5.5-mini');
  assert.equal(pickModel(['gpt-5.5', 'gpt-5.5-mini'], 'best'), 'gpt-5.5');
});

test('choosing a model: the default, "best" from the service list, and a user model that is never replaced', async () => {
  const r = makeRepo();
  try {
    const list = recorder({ data: [{ id: 'alibaba/qwen3.8-flash' }, { id: 'anthropic/claude-opus-5-5' }, { id: 'meta/llama-4-8b' }] });
    const otari = aiSettings(r.dir, { PROOF_PR_AI_KEY: 'otk_abc' });
    assert.equal(await resolveModel(otari, list.fetchImpl), 'alibaba/qwen3.8-flash', 'default: the tested fast model, no list needed');
    assert.equal(list.calls.length, 0);

    const best = aiSettings(r.dir, { PROOF_PR_AI_KEY: 'otk_abc', PROOF_PR_AI_QUALITY: 'best' });
    assert.equal(await resolveModel(best, list.fetchImpl), 'anthropic/claude-opus-5-5');
    assert.equal(list.calls[0].url, 'https://api.otari.ai/api/v1/models');

    r.write('.proof-pr.json', JSON.stringify({ ai: { quality: 'best', model: 'our-team/fine-tuned-v2' } }));
    const own = aiSettings(r.dir, { PROOF_PR_AI_KEY: 'otk_abc' });
    assert.equal(await resolveModel(own, list.fetchImpl), 'our-team/fine-tuned-v2', 'a model the user named is always used');
    assert.equal(list.calls.length, 1, 'no list asked for');

    const claude = aiSettings(r.dir, { PROOF_PR_AI_KEY: 'sk-ant-abc', PROOF_PR_AI_MODEL: '' });
    r.write('.proof-pr.json', JSON.stringify({ ai: { quality: 'best' } }));
    const claudeBest = aiSettings(r.dir, { PROOF_PR_AI_KEY: 'sk-ant-abc' });
    const anthropicList = recorder({ data: [{ id: 'claude-haiku-5-5' }, { id: 'claude-opus-5-5' }, { id: 'claude-fable-5-2' }] });
    assert.equal(await resolveModel(claudeBest, anthropicList.fetchImpl), 'claude-fable-5-2');
    assert.equal(anthropicList.calls[0].url, 'https://api.anthropic.com/v1/models');
    assert.equal(anthropicList.calls[0].headers['x-api-key'], 'sk-ant-abc');
    assert.ok(claude);
  } finally {
    r.cleanup();
  }
});

test('a rejected key says plainly what is wrong, and which service the key looks like', async () => {
  const rec = recorder({ error: { message: 'invalid x-api-key' } }, 401);
  const sentToClaude = { provider: 'anthropic', service: 'anthropic', serviceName: 'Claude (Anthropic)', url: 'https://api.anthropic.com', model: 'm', key: 'otk_abc', maxTokens: 10 };
  await assert.rejects(complete(sentToClaude, { system: '', user: '' }, rec.fetchImpl), /looks like a Otari key, but it was sent to Claude \(Anthropic\)/);
  const right = { ...sentToClaude, key: 'sk-ant-abc' };
  await assert.rejects(complete(right, { system: '', user: '' }, rec.fetchImpl), /did not accept the key\. Check that it was copied fully/);
});

test('a key with no quota left: one plain sentence, asked only once, and no smaller retry', async () => {
  // Google sends the error inside a list.
  const reply = [{ error: { code: 429, message: 'You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://ai.google.dev/gemini-api/docs/rate-limits.', status: 'RESOURCE_EXHAUSTED' } }];
  let asked = 0;
  const fetchImpl = async () => {
    asked++;
    const body = JSON.stringify(reply);
    return { ok: false, status: 429, headers: { get: () => null }, text: async () => body, clone: () => ({ text: async () => body }) };
  };
  const gemini = { provider: 'openai', service: 'gemini', serviceName: 'Google Gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'm', key: 'AQ.abc', retryWaitMs: 1 };
  const err = await complete(gemini, { system: '', user: '' }, fetchImpl).then(() => null, (e) => e);
  assert.equal(asked, 1, 'waiting will not bring the quota back');
  assert.equal(err.noCredit, true);
  assert.equal(err.tooBig, false, 'a smaller question will not help either');
  assert.equal(err.short, 'Google Gemini said the key has no quota or credit left: You exceeded your current quota, please check your plan and billing details');
  assert.match(err.message, /The key has used up its quota or credit at Google Gemini\. Add credit, wait for the quota to reset, or use another key\./);
  assert.doesNotMatch(err.message, /"error"|\[\{/, 'no raw JSON');

  // A passing overload is still tried again, and is told in one sentence too.
  let tries = 0;
  const busy = async () => {
    tries++;
    const body = JSON.stringify([{ error: { code: 503, message: 'This model is currently experiencing high demand. Spikes in demand are usually temporary.' } }]);
    return { ok: false, status: 503, headers: { get: () => null }, text: async () => body, clone: () => ({ text: async () => body }) };
  };
  const e503 = await complete(gemini, { system: '', user: '' }, busy).then(() => null, (e) => e);
  assert.equal(tries, 3);
  assert.equal(e503.tooBig, true);
  assert.equal(e503.short, 'Google Gemini said 503: This model is currently experiencing high demand');
});

test('Claude: the right headers, no sampling settings, and only the text of the answer', async () => {
  const { calls, fetchImpl } = recorder({
    stop_reason: 'end_turn',
    content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'hello' }],
  });
  const text = await complete(
    { provider: 'anthropic', url: 'https://api.anthropic.com', model: 'claude-opus-5-5', key: 'sk-test', maxTokens: 16000 },
    { system: 'be brief', user: 'hi' },
    fetchImpl,
  );
  assert.equal(text, 'hello');
  assert.equal(calls[0].url, 'https://api.anthropic.com/v1/messages');
  assert.equal(calls[0].headers['x-api-key'], 'sk-test');
  assert.equal(calls[0].headers['anthropic-version'], '2026-10-21');
  assert.deepEqual(Object.keys(calls[0].body).sort(), ['max_tokens', 'messages', 'model', 'system']);
});

test('Claude: a refusal is reported, not passed on as a note', async () => {
  const { fetchImpl } = recorder({ stop_reason: 'refusal', content: [] });
  await assert.rejects(
    complete({ provider: 'anthropic', url: 'https://api.anthropic.com', model: 'm', key: 'k', maxTokens: 10 }, { system: '', user: '' }, fetchImpl),
    /declined/,
  );
});

test('OpenAI-style: works for OpenAI, Azure OpenAI (api-key header and api-version) and keyless local models', async () => {
  const reply = { choices: [{ message: { content: 'ok' } }] };
  let rec = recorder(reply);
  assert.equal(
    await complete({ provider: 'openai', url: 'https://api.openai.com/v1', model: 'gpt-5', key: 'k1' }, { system: 's', user: 'u' }, rec.fetchImpl),
    'ok',
  );
  assert.equal(rec.calls[0].url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(rec.calls[0].headers.Authorization, 'Bearer k1');
  assert.deepEqual(rec.calls[0].body.messages.map((m) => m.role), ['system', 'user']);

  rec = recorder(reply);
  await complete(
    { provider: 'openai', url: 'https://acme.openai.azure.com/openai/deployments/note?api-version=2024-10-21', model: 'note', key: 'k2', keyHeader: 'api-key' },
    { system: 's', user: 'u' },
    rec.fetchImpl,
  );
  assert.equal(rec.calls[0].url, 'https://acme.openai.azure.com/openai/deployments/note/chat/completions?api-version=2024-10-21');
  assert.equal(rec.calls[0].headers['api-key'], 'k2');
  assert.equal(rec.calls[0].headers.Authorization, undefined);

  rec = recorder(reply);
  await complete({ provider: 'openai', url: 'http://localhost:11434/v1', model: 'llama3', key: '' }, { system: 's', user: 'u' }, rec.fetchImpl);
  assert.equal(rec.calls[0].headers.Authorization, undefined);
});

test('code under test never sees any AI key, from any service', () => {
  for (const name of ['PROOF_PR_AI_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'OTARI_API_KEY', 'MISTRAL_API_KEY', 'HF_TOKEN']) {
    assert.ok(AI_KEY_NAMES.includes(name), name);
  }
});
