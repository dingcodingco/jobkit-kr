import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

const allowedHosts = new Set(['cloud.langfuse.com', 'us.cloud.langfuse.com', 'jp.cloud.langfuse.com']);

/** Optional metadata-only observation; no resume, job description, output or user identifiers. */
export function startJobkitObservation(operation, model, { env = process.env, send = globalThis.fetch } = {}) {
  try {
    if (env === process.env) {
      const local = {};
      try {
        for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
          const match = line.match(/^(LANGFUSE_(?:TRACING_ENABLED|PUBLIC_KEY|SECRET_KEY|BASE_URL))=(.*)$/);
          if (match) local[match[1]] = match[2].trim().replace(/^["']|["']$/g, '');
        }
      } catch { /* Optional local configuration. */ }
      env = { ...local, ...env };
    }
    if (env.LANGFUSE_TRACING_ENABLED !== 'true' || !['job-evaluate', 'cv-tailor'].includes(operation)) return async () => {};
    const publicKey = String(env.LANGFUSE_PUBLIC_KEY || '').trim();
    const secretKey = String(env.LANGFUSE_SECRET_KEY || '').trim();
    const base = new URL(env.LANGFUSE_BASE_URL || '');
    if (!publicKey.startsWith('pk-lf-') || !secretKey.startsWith('sk-lf-') || base.protocol !== 'https:' || !allowedHosts.has(base.hostname) || base.port || base.username || base.password || base.pathname !== '/' || base.search || base.hash || typeof send !== 'function') return async () => {};
    const safeModel = /^(?:gpt|claude|deepseek|gemini|openai|anthropic|google|meta-llama|qwen)[a-z0-9._:/@-]{0,100}$/i.test(model) ? model : 'unknown';
    const start = Date.now(); const traceId = randomBytes(16).toString('hex'); const spanId = randomBytes(8).toString('hex');
    let ended = false;
    return async (ok, usage) => {
      if (ended) return; ended = true;
      try {
        const attr = (key, value) => ({ key, value: { stringValue: value } });
        const attributes = [attr('langfuse.observation.type', 'generation'), attr('langfuse.observation.model.name', safeModel)];
        const counts = {};
        for (const [key, source] of [['input','prompt_tokens'], ['output','completion_tokens']]) {
          const value = usage?.[source]; if (Number.isSafeInteger(value) && value >= 0) counts[key] = value;
        }
        if (Object.keys(counts).length) attributes.push(attr('langfuse.observation.usage_details', JSON.stringify(counts)));
        const span = { traceId, spanId, name: operation, startTimeUnixNano: `${start}000000`, endTimeUnixNano: `${Math.max(start, Date.now())}000000`, status: { code: ok ? 1 : 2 }, attributes };
        await send(`${base.origin}/api/public/otel/v1/traces`, { method:'POST', headers: { authorization: `Basic ${Buffer.from(`${publicKey}:${secretKey}`).toString('base64')}`, 'content-type':'application/json', 'x-langfuse-ingestion-version':'4' }, body:JSON.stringify({resourceSpans:[{scopeSpans:[{spans:[span]}]}]}), signal:AbortSignal.timeout(1500) });
      } catch { /* optional telemetry never fails the operation */ }
    };
  } catch { return async () => {}; }
}
