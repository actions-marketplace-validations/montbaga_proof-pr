import { loadConfig } from './config.mjs';
import { SERVICES, serviceById, serviceForKey, serviceForUrl, pickModel } from './ai-services.mjs';

// Talks to any AI model, with no packages:
// - "anthropic": Anthropic's Messages API (Claude).
// - "openai": the OpenAI-style chat API that almost every other service speaks
//   (OpenAI, Azure OpenAI, Gemini, Otari, OpenRouter, Groq, Mistral, DeepSeek, xAI, local models, company gateways).

const SERVICE_IDS = SERVICES.map((s) => s.id).join(', ');

/**
 * Which AI to use. A key is sent only to the service it belongs to:
 * 1. what .proof-pr.json "ai" or PROOF_PR_AI_* say (service, url, provider, model),
 * 2. the name the key is saved under (MISTRAL_API_KEY goes to Mistral),
 * 3. the key's own first letters (otk_ is Otari, sk-ant- is Claude, ...).
 * Returns null when there is no key (the AI note is off). Model may be null: then it is picked later.
 */
export function aiSettings(root, env = process.env) {
  const cfg = loadConfig(root).ai ?? {};
  const named = serviceById(env.PROOF_PR_AI_SERVICE || cfg.service);
  if ((env.PROOF_PR_AI_SERVICE || cfg.service) && !named) {
    throw new Error(`Unknown AI service "${env.PROOF_PR_AI_SERVICE || cfg.service}". Known: ${SERVICE_IDS}. For any other, set "url" instead.`);
  }
  const url = env.PROOF_PR_AI_URL || cfg.url;
  let provider = env.PROOF_PR_AI_PROVIDER || cfg.provider;
  if (provider && provider !== 'anthropic' && provider !== 'openai') {
    throw new Error(`Unknown AI provider "${provider}". Use "anthropic", or "openai" for any OpenAI-style API.`);
  }

  // The key, and the service its name tells.
  let key = [env.PROOF_PR_AI_KEY, cfg.keyEnv && env[cfg.keyEnv]].find((k) => k?.trim())?.trim() ?? '';
  let byName = null;
  if (!key) {
    for (const s of SERVICES) {
      const n = s.env.find((e) => env[e]?.trim());
      if (n && (!named || named === s)) {
        key = env[n].trim();
        byName = s;
        break;
      }
    }
  }

  const service = named ?? (url ? serviceForUrl(url) : null) ?? byName ?? (!url && !provider ? serviceForKey(key) : null);
  const keyless = cfg.keyless === true || Boolean(service?.keyless && !key);
  if (!key && !keyless) return null;
  if (!service && !url && !provider) {
    throw new Error(
      `proof-pr cannot tell which AI service this key belongs to, and it never tries a key on other services. ` +
        `Say which in .proof-pr.json, for example "ai": { "service": "mistral" }. Known services: ${SERVICE_IDS}. ` +
        'For any other OpenAI-style service, set "ai": { "url": "<its address>", "model": "<model>" }.',
    );
  }
  provider = provider ?? service?.provider ?? 'openai';
  return {
    provider,
    service: service?.id ?? null,
    serviceName: service?.name ?? (url ? new URL(url).host : 'the AI service'),
    url: (url || service?.url || 'https://api.openai.com/v1').replace(/\/+$/, ''),
    model: env.PROOF_PR_AI_MODEL || cfg.model || service?.model || null,
    // "user": the user named the model; proof-pr never replaces it. "default": proof-pr's choice.
    modelFrom: env.PROOF_PR_AI_MODEL || cfg.model ? 'user' : 'default',
    // "fast" (the default) or "best": which model proof-pr picks when the user named none.
    quality: String(env.PROOF_PR_AI_QUALITY || cfg.quality || 'fast').toLowerCase() === 'best' ? 'best' : 'fast',
    key,
    keyHeader: cfg.keyHeader ?? null,
    maxTokens: Number(cfg.maxTokens ?? 16000),
    retryWaitMs: cfg.retryWaitMs === undefined ? undefined : Number(cfg.retryWaitMs),
  };
}

function endpoint(url, path) {
  const [base, query] = url.split('?');
  const full = base.endsWith(path) ? base : `${base.replace(/\/+$/, '')}${path}`;
  return query ? `${full}?${query}` : full;
}

function headersFor(settings) {
  if (settings.provider === 'anthropic') {
    return { 'x-api-key': settings.key, 'anthropic-version': '2026-10-21', 'content-type': 'application/json' };
  }
  const h = { 'content-type': 'application/json' };
  if (settings.key) {
    if (settings.keyHeader) h[settings.keyHeader] = settings.key;
    else h.Authorization = `Bearer ${settings.key}`;
  }
  return h;
}

async function failure(res, settings) {
  const text = await res.text();
  let msg = text.slice(0, 300);
  try {
    // Most services send { error: { message } }; Google sends the same inside a list.
    const j = [].concat(JSON.parse(text))[0] ?? {};
    msg = j.error?.message ?? (typeof j.error === 'string' ? j.error : null) ?? j.message ?? msg;
  } catch {}
  msg = String(msg).replace(/\s+/g, ' ').trim();
  // A key with no quota or credit left: asking again, or with less text, will not help.
  const noCredit = /quota|billing|credit|insufficient|payment|exceeded your/i.test(msg) && [402, 403, 429].includes(res.status);
  let hint = '';
  if (noCredit) {
    hint = ` The key has used up its quota or credit at ${settings.serviceName}. Add credit, wait for the quota to reset, or use another key.`;
  } else if (res.status === 401 || res.status === 403) {
    const owner = serviceForKey(settings.key);
    hint =
      owner && owner.id !== settings.service
        ? ` Your key looks like a ${owner.name} key, but it was sent to ${settings.serviceName}. Remove the "ai" service, url and provider settings so proof-pr picks ${owner.name} by itself, or set "service": "${owner.id}".`
        : ` ${settings.serviceName} did not accept the key. Check that it was copied fully, with no spaces or quote marks, and that it is still valid and has credit.`;
  } else if (res.status === 421 && settings.service?.startsWith('otari')) {
    hint = ' This Otari key belongs to the other region (EU keys start with otk_v1_eu_).';
  } else if (res.status === 404 && settings.model) {
    hint = ` Check that the model "${settings.model}" exists at ${settings.serviceName}, or remove the model setting so proof-pr picks one.`;
  } else if (TRY_AGAIN.has(res.status)) {
    hint = ' This usually means a short outage at the service, or a change too big for this model. proof-pr already tried again, also with a smaller part of the change. A model with a bigger context may help: set "ai": { "model": "..." }.';
  }
  const said = msg.replace(/\.$/, '');
  const err = new Error(`The AI service (${settings.serviceName}) said ${res.status}: ${said}.${hint}`);
  err.status = res.status;
  err.noCredit = noCredit;
  err.tooBig =
    !noCredit && (res.status === 413 || (res.status === 400 && /context|too long|too many tokens|maximum.*tokens|token limit/i.test(msg)) || TRY_AGAIN.has(res.status));
  // One short sentence for a pull request comment.
  const first = said.split(/(?<=[.!?])\s/)[0].replace(/[.!?]$/, '').slice(0, 140);
  err.short = noCredit
    ? `${settings.serviceName} said the key has no quota or credit left: ${first}`
    : `${settings.serviceName} said ${res.status}: ${first}`;
  return err;
}

// Answers worth one more try after a short wait.
const TRY_AGAIN = new Set([429, 500, 502, 503, 504, 529]);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** Send a request, trying again after a short wait when the service has a passing problem. */
async function send(fetchImpl, url, init, { tries = 3, waitMs = 3000 } = {}) {
  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await fetchImpl(url, init);
    } catch (e) {
      if (attempt >= tries || e.name === 'TimeoutError') throw e;
      await sleep(waitMs * attempt);
      continue;
    }
    if (!TRY_AGAIN.has(res.status) || attempt >= tries) return res;
    // "Too many requests" because the key's quota or credit is used up: waiting a few seconds will not help.
    if (res.status === 429 && typeof res.clone === 'function') {
      const peek = await res.clone().text().catch(() => '');
      if (/quota|billing|credit|insufficient|payment/i.test(peek)) return res;
    }
    const after = Number(res.headers?.get?.('retry-after'));
    await sleep(Math.min(30000, Number.isFinite(after) && after > 0 ? after * 1000 : waitMs * attempt));
  }
}

/** The models this key can use, as the service lists them. */
export async function listModels(settings, fetchImpl = globalThis.fetch) {
  const path = settings.provider === 'anthropic' ? (/\/v1$/.test(settings.url) ? '/models' : '/v1/models') : '/models';
  const res = await send(fetchImpl, endpoint(settings.url, path), { headers: headersFor(settings), signal: AbortSignal.timeout(60000) }, { waitMs: settings.retryWaitMs ?? 3000 });
  if (!res.ok) throw await failure(res, settings);
  const json = await res.json();
  return (json.data ?? json.models ?? []).map((m) => (typeof m === 'string' ? m : m.id ?? m.name)).filter(Boolean);
}

/**
 * The model to use. A model the user named is always used as it is.
 * Otherwise: quality "fast" uses proof-pr's tested default (or a fast, low-cost one from the service's list);
 * quality "best" asks the service for its models and picks the strongest.
 */
export async function resolveModel(settings, fetchImpl = globalThis.fetch) {
  if (settings.model && (settings.modelFrom === 'user' || settings.quality !== 'best')) return settings.model;
  if (!settings.model && settings.quality !== 'best' && settings.provider === 'anthropic') return 'claude-opus-5-5';
  let ids;
  try {
    ids = await listModels(settings, fetchImpl);
  } catch (e) {
    // The list is not available: fall back to the tested default, if there is one.
    if (settings.model) return settings.model;
    throw e;
  }
  const model = pickModel(ids, settings.quality) ?? settings.model;
  if (!model) throw new Error(`${settings.serviceName} lists no chat model proof-pr can use. Set "ai": { "model": "..." } in .proof-pr.json.`);
  return model;
}

/** One question, one text answer. The key is only sent to the address in the settings. */
export async function complete(settings, { system, user }, fetchImpl = globalThis.fetch) {
  const signal = AbortSignal.timeout(5 * 60 * 1000);
  if (settings.provider === 'anthropic') {
    const path = /\/v1$/.test(settings.url) ? '/messages' : '/v1/messages';
    const res = await send(fetchImpl, endpoint(settings.url, path), {
      method: 'POST',
      signal,
      headers: headersFor(settings),
      body: JSON.stringify({
        model: settings.model,
        max_tokens: settings.maxTokens,
        system,
        messages: [{ role: 'user', content: user }],
      }),
    }, { waitMs: settings.retryWaitMs ?? 3000 });
    if (!res.ok) throw await failure(res, settings);
    const json = await res.json();
    if (json.stop_reason === 'refusal') throw new Error('The AI model declined to write this note.');
    const text = (json.content ?? [])
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('');
    if (!text.trim()) throw new Error(`The AI model gave no text (stop reason: ${json.stop_reason}).`);
    return text;
  }

  const res = await send(fetchImpl, endpoint(settings.url, '/chat/completions'), {
    method: 'POST',
    signal,
    headers: headersFor(settings),
    body: JSON.stringify({
      model: settings.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  }, { waitMs: settings.retryWaitMs ?? 3000 });
  if (!res.ok) throw await failure(res, settings);
  const json = await res.json();
  const content = json.choices?.[0]?.message?.content;
  const text = Array.isArray(content) ? content.map((p) => p.text ?? '').join('') : (content ?? '');
  if (!text.trim()) throw new Error('The AI model gave no text.');
  return text;
}
