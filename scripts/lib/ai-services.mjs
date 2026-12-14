// AI services proof-pr knows. A key is only ever sent to the service it belongs to:
// recognized by its first letters, by the name it is saved under, or by the "service" setting.
// proof-pr never tries a key on other services to find out where it works.
//
// provider: "anthropic" = Anthropic's Messages API; "openai" = the OpenAI-style chat API most services speak.
// model: null means "ask the service which models it has, and pick a fast, low-cost one".

export const SERVICES = [
  { id: 'anthropic', name: 'Claude (Anthropic)', provider: 'anthropic', url: 'https://api.anthropic.com', model: 'claude-opus-5-5', env: ['ANTHROPIC_API_KEY'], prefixes: ['sk-ant-'] },
  { id: 'otari-eu', name: 'Otari (EU)', provider: 'openai', url: 'https://eu.api.otari.ai/api/v1', model: 'alibaba/qwen3.8-flash', env: [], prefixes: ['otk_v1_eu_'] },
  { id: 'otari', name: 'Otari', provider: 'openai', url: 'https://api.otari.ai/api/v1', model: 'alibaba/qwen3.8-flash', env: ['OTARI_API_KEY'], prefixes: ['otk_'] },
  { id: 'openrouter', name: 'OpenRouter', provider: 'openai', url: 'https://openrouter.ai/api/v1', model: 'openrouter/auto', env: ['OPENROUTER_API_KEY'], prefixes: ['sk-or-'] },
  {
    id: 'openai',
    name: 'OpenAI',
    provider: 'openai',
    url: 'https://api.openai.com/v1',
    model: 'gpt-5.5',
    env: ['OPENAI_API_KEY'],
    prefixes: ['sk-proj-', 'sk-svcacct-'],
    // OpenAI keys carry "OpenAI" in base64 inside them.
    match: (key) => key.startsWith('sk-') && key.includes('T3BlbkFJ'),
  },
  // Google AI Studio now makes "AQ." keys; keys made earlier start with "AIza".
  { id: 'gemini', name: 'Google Gemini', provider: 'openai', url: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'models/gemini-3.8-flash', env: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'], prefixes: ['AIza', 'AQ.'] },
  { id: 'groq', name: 'Groq', provider: 'openai', url: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b', env: ['GROQ_API_KEY'], prefixes: ['gsk_'] },
  { id: 'xai', name: 'xAI (Grok)', provider: 'openai', url: 'https://api.x.ai/v1', model: null, env: ['XAI_API_KEY'], prefixes: ['xai-'] },
  { id: 'perplexity', name: 'Perplexity', provider: 'openai', url: 'https://api.perplexity.ai', model: 'sonar', env: ['PERPLEXITY_API_KEY', 'PPLX_API_KEY'], prefixes: ['pplx-'] },
  { id: 'cerebras', name: 'Cerebras', provider: 'openai', url: 'https://api.cerebras.ai/v1', model: null, env: ['CEREBRAS_API_KEY'], prefixes: ['csk-'] },
  { id: 'nvidia', name: 'NVIDIA', provider: 'openai', url: 'https://integrate.api.nvidia.com/v1', model: null, env: ['NVIDIA_API_KEY'], prefixes: ['nvapi-'] },
  { id: 'fireworks', name: 'Fireworks AI', provider: 'openai', url: 'https://api.fireworks.ai/inference/v1', model: null, env: ['FIREWORKS_API_KEY'], prefixes: ['fw_'] },
  { id: 'huggingface', name: 'Hugging Face', provider: 'openai', url: 'https://router.huggingface.co/v1', model: null, env: ['HF_TOKEN', 'HUGGINGFACE_API_KEY'], prefixes: ['hf_'] },
  { id: 'together', name: 'Together AI', provider: 'openai', url: 'https://api.together.xyz/v1', model: null, env: ['TOGETHER_API_KEY'], prefixes: ['tgp_'] },
  { id: 'mistral', name: 'Mistral', provider: 'openai', url: 'https://api.mistral.ai/v1', model: null, env: ['MISTRAL_API_KEY'], prefixes: [] },
  { id: 'deepseek', name: 'DeepSeek', provider: 'openai', url: 'https://api.deepseek.com/v1', model: null, env: ['DEEPSEEK_API_KEY'], prefixes: [] },
  { id: 'cohere', name: 'Cohere', provider: 'openai', url: 'https://api.cohere.ai/compatibility/v1', model: null, env: ['COHERE_API_KEY', 'CO_API_KEY'], prefixes: [] },
  { id: 'ollama', name: 'Ollama (on this computer)', provider: 'openai', url: 'http://localhost:11434/v1', model: null, env: [], prefixes: [], keyless: true },
  { id: 'lmstudio', name: 'LM Studio (on this computer)', provider: 'openai', url: 'http://localhost:1234/v1', model: null, env: [], prefixes: [], keyless: true },
];

export const serviceById = (id) => SERVICES.find((s) => s.id === String(id ?? '').toLowerCase()) ?? null;

/**
 * Which service a key belongs to, from its first letters. Null when the key does not say.
 * The longest matching prefix wins, so an Otari EU key (otk_v1_eu_) never goes to Otari US (otk_).
 */
export function serviceForKey(key) {
  const k = String(key ?? '').trim();
  if (!k) return null;
  let best = null;
  let bestLength = 0;
  for (const s of SERVICES) {
    for (const p of s.prefixes) {
      if (k.startsWith(p) && p.length > bestLength) {
        best = s;
        bestLength = p.length;
      }
    }
  }
  return best ?? SERVICES.find((s) => s.match?.(k)) ?? null;
}

/** Which service an address belongs to, for its defaults. */
export function serviceForUrl(url) {
  try {
    const host = new URL(url).host;
    return SERVICES.find((s) => new URL(s.url).host === host) ?? null;
  } catch {
    return null;
  }
}

/** Every environment variable name that holds an AI key. Code under test never sees any of them. */
export const AI_KEY_NAMES = ['PROOF_PR_AI_KEY', ...new Set(SERVICES.flatMap((s) => s.env))];

const NOT_CHAT = /embed|whisper|tts|speech|transcri|audio|realtime|dall-e|image|imagen|veo|video|moderation|rerank|guard|aqa|search|davinci|babbage|instruct|computer-use|ocr/i;
// Whole words only: "gemini" must not count as "mini".
const words = (list) => new RegExp(`(?:^|[^a-z])(?:${list})(?![a-z])`, 'i');
const FAST = words('flash|mini|small|haiku|lite|instant|turbo|chat|fast|nano');
const UNSTABLE = words('preview|exp|experimental|beta|alpha|test');
// Words that model makers use for their strongest and their smallest models.
const STRONGEST = words('fable|mythos');
const STRONG = words('opus|ultra|pro|large|max|405b');
const GOOD = words('sonnet|plus|medium|70b|72b|120b|235b');
const SMALL = words('mini|nano|flash|lite|small|haiku|instant|tiny|[1-9]b|1[0-9]b');

/** The version in a model name, for "newer first": gemini-3.8-pro is newer than gemini-2.5-pro. */
const version = (id) => {
  const m = /(\d+(?:[.-]\d+)?)/.exec(id.replace(/\d{6,}/g, ''));
  return m ? Number(m[1].replace('-', '.')) : 0;
};

/**
 * From a service's model list, pick a chat model.
 * quality "fast": a fast, low-cost one (the default). quality "best": the strongest one.
 */
export function pickModel(ids, quality = 'fast') {
  const usable = ids.map((id) => String(id).replace(/^models\//, '')).filter((id) => id && !NOT_CHAT.test(id));
  if (!usable.length) return null;
  const score =
    quality === 'best'
      ? (id) => (STRONGEST.test(id) ? 4 : STRONG.test(id) ? 3 : GOOD.test(id) ? 2 : 1) - (SMALL.test(id) ? 3 : 0) - (UNSTABLE.test(id) ? 1 : 0)
      : (id) => (FAST.test(id) ? 2 : 0) - (UNSTABLE.test(id) ? 1 : 0);
  const tie = quality === 'best' ? (a, b) => version(b) - version(a) : (a, b) => a.length - b.length;
  return [...usable].sort((a, b) => score(b) - score(a) || tie(a, b) || a.localeCompare(b))[0];
}
