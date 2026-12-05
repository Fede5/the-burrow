import type { Actor } from './auth.ts';
import { actorRef } from './actor.ts';
import { audit } from './audit.ts';
import type { DB } from './db.ts';
import { classifyMedia } from './media.ts';
import { dayKey } from './modules/scriptorium/day.ts';

export const HOUSE_STYLE =
  'A warm illuminated-storybook illustration, like a plate from a hand-painted family Bible: soft golden light, parchment warmth, gentle jewel tones, painterly texture. No text, letters, or writing anywhere in the image. Subject: ';

export const Q_SCHEMA = {
  type: 'object',
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          prompt: { type: 'string' },
          answer: { type: 'string' },
        },
        required: ['prompt', 'answer'],
        additionalProperties: false,
      },
    },
  },
  required: ['questions'],
  additionalProperties: false,
} as const;

/**
 * 'house-painter': the house's own painter through the ai-door's image queue
 * (homelab docs/AI.md "Images"): MiniMax-H3 on the desktop's 5080, the ChatGPT
 * plan as the door's backup when the picture is urgent or the desktop is off.
 */
export type ImageModel = 'house-painter' | 'nano-banana-2' | 'gpt-image-2.6-sunburst';

/**
 * OpenAI retires GPT Image 2 on 2027-02-10 (notice 2026-11-10). Requests and
 * drafts saved before the switch still name it, so it is read as its successor.
 */
export const LEGACY_OPENAI_IMAGE_MODEL = 'gpt-image-2';
export function normalizeImageModel(value: unknown): unknown {
  return value === LEGACY_OPENAI_IMAGE_MODEL ? 'gpt-image-2.6-sunburst' : value;
}
export type Question = { prompt: string; answer: string };

type NonOkOutcome =
  | { kind: 'unavailable'; reason: string }
  | { kind: 'declined' }
  | { kind: 'failed'; reason: string };

export type ImageOutcome =
  | { kind: 'ok'; bytes: Uint8Array; mimeType: string }
  // The house painter is still at it: asking again with the same prompt picks it up.
  | { kind: 'pending' }
  | NonOkOutcome;

export type QuestionsOutcome =
  | { kind: 'ok'; questions: Question[] }
  | NonOkOutcome;

type ProviderOutcome =
  | { kind: 'image'; bytes: Uint8Array; mimeType: string }
  | { kind: 'questions'; questions: Question[] }
  | { kind: 'unavailable'; reason: string; detail?: string }
  | { kind: 'declined'; detail?: string }
  | { kind: 'failed'; reason: string; detail?: string };

export type AiFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export type AiProvider = {
  kind: 'image' | 'questions';
  keyEnv: 'BURROW_GEMINI_KEY' | 'BURROW_OPENAI_KEY' | 'BURROW_ANTHROPIC_KEY';
  url: string;
  request: (prompt: string, key: string) => RequestInit;
  decode: (response: Response) => Promise<ProviderOutcome>;
};

export type AiProviderRegistry = Record<string, AiProvider>;

const jsonHeaders = (headers: Record<string, string>): Headers => {
  const out = new Headers(headers);
  out.set('content-type', 'application/json');
  return out;
};

const bytesFromBase64 = (data: unknown): Uint8Array | null => {
  if (typeof data !== 'string' || data.length === 0) return null;
  try {
    const encoded = data.replace(/\s+/g, '');
    if (
      encoded.length === 0 ||
      encoded.length % 4 === 1 ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)
    ) {
      return null;
    }
    const bytes = Buffer.from(encoded, 'base64');
    if (bytes.length === 0) return null;
    const canonical = bytes.toString('base64').replace(/=+$/, '');
    if (canonical !== encoded.replace(/=+$/, '')) return null;
    return new Uint8Array(bytes);
  } catch {
    return null;
  }
};

const google: AiProvider = {
  kind: 'image',
  keyEnv: 'BURROW_GEMINI_KEY',
  url:
    'https://generativelanguage.googleapis.com/v1beta/models/' +
    'gemini-3.1-flash-image-preview:generateContent',
  request: (prompt, key) => ({
    method: 'POST',
    headers: jsonHeaders({ 'x-goog-api-key': key }),
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
  }),
  decode: async (response) => {
    const payload = (await response.json()) as {
      candidates?: {
        content?: {
          parts?: {
            text?: unknown;
            inlineData?: { mimeType?: unknown; data?: unknown };
          }[];
        };
      }[];
      promptFeedback?: { blockReason?: unknown };
    };
    const parts = payload.candidates?.[0]?.content?.parts ?? [];
    const image = parts.find((part) => part.inlineData)?.inlineData;
    const bytes = bytesFromBase64(image?.data);
    if (bytes) {
      return {
        kind: 'image',
        bytes,
        mimeType:
          typeof image?.mimeType === 'string' ? image.mimeType : 'application/octet-stream',
      };
    }
    const detail = parts
      .map((part) => (typeof part.text === 'string' ? part.text : ''))
      .filter(Boolean)
      .join('\n');
    const blockReason =
      typeof payload.promptFeedback?.blockReason === 'string'
        ? payload.promptFeedback.blockReason
        : '';
    return {
      kind: 'failed',
      reason: 'response',
      detail:
        detail ||
        (blockReason
          ? `Google returned no inline image data (${blockReason})`
          : 'Google returned no inline image data'),
    };
  },
};

const openai: AiProvider = {
  kind: 'image',
  keyEnv: 'BURROW_OPENAI_KEY',
  url: 'https://api.openai.com/v1/images/generations',
  request: (prompt, key) => ({
    method: 'POST',
    headers: jsonHeaders({ authorization: `Bearer ${key}` }),
    body: JSON.stringify({
      model: 'gpt-image-2.6-sunburst',
      prompt,
      size: '1024x1024',
    }),
  }),
  decode: async (response) => {
    const payload = (await response.json()) as { data?: { b64_json?: unknown }[] };
    const bytes = bytesFromBase64(payload.data?.[0]?.b64_json);
    if (!bytes) {
      return {
        kind: 'failed',
        reason: 'response',
        detail: 'OpenAI returned no base64 image data',
      };
    }
    return { kind: 'image', bytes, mimeType: 'image/png' };
  },
};

function validQuestions(value: unknown): value is { questions: Question[] } {
  if (!value || typeof value !== 'object') return false;
  const object = value as Record<string, unknown>;
  if (Object.keys(object).length !== 1 || !Array.isArray(object.questions)) return false;
  return object.questions.every((question) => {
    if (!question || typeof question !== 'object') return false;
    const row = question as Record<string, unknown>;
    const keys = Object.keys(row).sort();
    return (
      keys.length === 2 &&
      keys[0] === 'answer' &&
      keys[1] === 'prompt' &&
      typeof row.prompt === 'string' &&
      typeof row.answer === 'string'
    );
  });
}

const anthropic: AiProvider = {
  kind: 'questions',
  keyEnv: 'BURROW_ANTHROPIC_KEY',
  url: 'https://api.anthropic.com/v1/messages',
  request: (prompt, key) => ({
    method: 'POST',
    headers: jsonHeaders({
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    }),
    body: JSON.stringify({
      model: 'claude-opus-5',
      max_tokens: 2048,
      output_config: {
        format: {
          type: 'json_schema',
          schema: Q_SCHEMA,
        },
      },
      messages: [{ role: 'user', content: prompt }],
    }),
  }),
  decode: async (response) => {
    const payload = (await response.json()) as {
      stop_reason?: unknown;
      content?: { type?: unknown; text?: unknown }[];
    };
    if (payload.stop_reason === 'refusal') {
      return { kind: 'unavailable', reason: 'refusal', detail: 'Anthropic refusal' };
    }
    const textBlocks = (payload.content ?? []).filter(
      (block) => block.type === 'text' && typeof block.text === 'string',
    );
    if (textBlocks.length !== 1) {
      return {
        kind: 'failed',
        reason: 'response',
        detail: `Anthropic returned ${textBlocks.length} text blocks`,
      };
    }
    try {
      const value: unknown = JSON.parse(textBlocks[0]!.text as string);
      if (!validQuestions(value)) throw new Error('question schema mismatch');
      return { kind: 'questions', questions: value.questions };
    } catch (error) {
      return {
        kind: 'failed',
        reason: 'response',
        detail: error instanceof Error ? error.message : 'invalid question JSON',
      };
    }
  },
};

export const AI_PROVIDERS: AiProviderRegistry = Object.freeze({
  'nano-banana-2': google,
  'gpt-image-2.6-sunburst': openai,
  claude: anthropic,
});

let aiFetch: AiFetch = (input, init) => fetch(input, init);
let providers: AiProviderRegistry = AI_PROVIDERS;
const imageActorTails = new Map<string, Promise<void>>();

/** Test seam: one fake sees every outbound request without contacting a provider. */
export function setAiFetch(next: AiFetch): void {
  aiFetch = next;
}

export function resetAiFetch(): void {
  aiFetch = (input, init) => fetch(input, init);
}

/** Registry injection keeps provider selection data-driven, including in tests. */
export function setAiProviders(next: AiProviderRegistry): void {
  providers = next;
}

export function resetAiProviders(): void {
  providers = AI_PROVIDERS;
}

async function withImageActorLock<T>(actor: Actor, work: () => Promise<T>): Promise<T> {
  const key = actorRef(actor);
  const prior = imageActorTails.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = prior.then(() => current);
  imageActorTails.set(key, tail);

  await prior;
  try {
    return await work();
  } finally {
    release();
    if (imageActorTails.get(key) === tail) imageActorTails.delete(key);
  }
}

export function imageModelAvailability(): Record<ImageModel, boolean> {
  const available = (id: ImageModel): boolean => {
    const provider = providers[id];
    return !!provider && provider.kind === 'image' && !!process.env[provider.keyEnv];
  };
  return {
    'house-painter': aiDoor() !== null,
    'nano-banana-2': available('nano-banana-2'),
    'gpt-image-2.6-sunburst': available('gpt-image-2.6-sunburst'),
  };
}

function imageCap(db: DB): number {
  const raw = db
    .query<{ value: string }, [string]>('SELECT value FROM ai_settings WHERE key = ?')
    .get('image_daily_cap')?.value;
  const cap = Number(raw ?? 20);
  return Number.isFinite(cap) && cap >= 0 ? Math.floor(cap) : 20;
}

export function aiImageUsage(
  db: DB,
  actor: Actor,
  at = new Date(),
): { spent: number; cap: number; remaining: number } {
  const today = dayKey(at);
  const spent = db
    .query<{ at: string }, [string]>(
      "SELECT at FROM audit_log WHERE actor = ? AND action = 'ai.image.ok'",
    )
    .all(actorRef(actor))
    .filter((row) => dayKey(row.at) === today).length;
  const cap = imageCap(db);
  return { spent, cap, remaining: Math.max(0, cap - spent) };
}

async function callProvider(
  provider: AiProvider,
  prompt: string,
  suppliedKey?: string,
): Promise<ProviderOutcome> {
  const key = suppliedKey ?? process.env[provider.keyEnv];
  if (!key) return { kind: 'unavailable', reason: 'key', detail: `${provider.keyEnv} is missing` };

  try {
    // A submitted generation may bill. This call is deliberately singular: no retry loop.
    const response = await aiFetch(provider.url, provider.request(prompt, key));
    if (!response.ok) {
      return {
        kind: 'failed',
        reason: 'provider',
        detail: `provider returned HTTP ${response.status}`,
      };
    }
    const decoded = await provider.decode(response);
    if (decoded.kind !== 'image') return decoded;

    const media = classifyMedia(decoded.bytes);
    if (!media || media.kind !== 'image') {
      return {
        kind: 'failed',
        reason: 'response',
        detail: 'provider returned bytes that are not an image',
      };
    }
    return { ...decoded, mimeType: media.mime };
  } catch {
    return {
      kind: 'failed',
      reason: 'provider',
      // Fetch exceptions are deliberately not echoed: some runtimes include a
      // request dump, and request headers hold the provider key.
      detail: 'provider request failed',
    };
  }
}

function auditMeta(
  model: string,
  prompt: string,
  raw: boolean,
  outcome: ProviderOutcome | NonOkOutcome,
): Record<string, unknown> {
  const reason =
    outcome.kind === 'image' || outcome.kind === 'questions'
      ? undefined
      : 'detail' in outcome && outcome.detail
        ? outcome.detail
        : 'reason' in outcome
          ? outcome.reason
          : 'declined';
  return { model, prompt, raw, ...(reason ? { reason } : {}) };
}

// ── the house painter (ai-door image queue) ──────────────────────────────────

/** Jobs still painting, by actor + prompt: asking again picks the job up instead of queueing another. */
const doorImageJobs = new Map<string, { id: string; at: number }>();
const DOOR_JOB_TTL_MS = 24 * 3600 * 1000; // the door keeps a job a day
let doorImageTiming = { waitMs: 80_000, pollMs: 3_000 };

/**
 * How long one request waits for the painter. 80 s stays under Cloudflare's
 * 100 s; a picture takes 60-160 s, so a slow one answers 'pending' and the
 * next ask with the same prompt collects it.
 */
export function setDoorImageTiming(next: { waitMs: number; pollMs: number }): void {
  doorImageTiming = next;
}

export function resetDoorImageTiming(): void {
  doorImageTiming = { waitMs: 80_000, pollMs: 3_000 };
  doorImageJobs.clear();
}

type DoorImageOutcome = ProviderOutcome | { kind: 'pending' };

async function doorImage(
  door: { url: string; key: string },
  jobKey: string,
  prompt: string,
  urgent: boolean,
): Promise<DoorImageOutcome> {
  const auth = { authorization: `Bearer ${door.key}` };
  try {
    const now = Date.now();
    for (const [k, job] of doorImageJobs) if (now - job.at > DOOR_JOB_TTL_MS) doorImageJobs.delete(k);
    let id = doorImageJobs.get(jobKey)?.id;
    if (!id) {
      const response = await aiFetch(`${door.url}/images/jobs`, {
        method: 'POST',
        headers: jsonHeaders(auth),
        body: JSON.stringify({ prompt, width: 1024, height: 1024, urgent }),
      });
      if (!response.ok) {
        return { kind: 'failed', reason: 'provider', detail: `ai-door returned HTTP ${response.status}` };
      }
      const job = (await response.json()) as { id?: unknown };
      if (typeof job.id !== 'string') {
        return { kind: 'failed', reason: 'response', detail: 'ai-door returned no job id' };
      }
      id = job.id;
      doorImageJobs.set(jobKey, { id, at: now });
    }
    const end = Date.now() + doorImageTiming.waitMs;
    for (;;) {
      const response = await aiFetch(`${door.url}/images/jobs/${id}`, { headers: jsonHeaders(auth) });
      if (!response.ok) {
        doorImageJobs.delete(jobKey);
        return { kind: 'failed', reason: 'provider', detail: `ai-door returned HTTP ${response.status}` };
      }
      const job = (await response.json()) as { status?: unknown; b64_json?: unknown; error?: unknown };
      if (job.status === 'done') {
        doorImageJobs.delete(jobKey);
        const bytes = bytesFromBase64(job.b64_json);
        return bytes
          ? { kind: 'image', bytes, mimeType: 'image/png' }
          : { kind: 'failed', reason: 'response', detail: 'ai-door returned no image data' };
      }
      if (job.status === 'failed') {
        doorImageJobs.delete(jobKey);
        return { kind: 'failed', reason: 'provider', detail: `painter: ${String(job.error ?? 'failed')}` };
      }
      if (Date.now() >= end) return { kind: 'pending' };
      await new Promise((resolve) => setTimeout(resolve, doorImageTiming.pollMs));
    }
  } catch {
    // Not echoed: request headers hold the door key.
    return { kind: 'failed', reason: 'provider', detail: 'ai-door request failed' };
  }
}

async function requestHouseImage(
  db: DB,
  actor: Actor,
  input: { prompt: string; raw: boolean; urgent: boolean },
): Promise<ImageOutcome> {
  const model = 'house-painter';
  const door = aiDoor();
  if (!door) {
    const result: ProviderOutcome = { kind: 'unavailable', reason: 'key', detail: 'BURROW_AI_DOOR_URL/KEY missing' };
    audit(db, actor, 'ai.image.fail', null, auditMeta(model, input.prompt, input.raw, result));
    return { kind: 'unavailable', reason: 'key' };
  }
  return withImageActorLock(actor, async () => {
    if (aiImageUsage(db, actor).remaining <= 0) {
      const outcome: ImageOutcome = { kind: 'failed', reason: 'cap' };
      audit(db, actor, 'ai.image.fail', null, auditMeta(model, input.prompt, input.raw, outcome));
      return outcome;
    }
    const prompt = input.raw ? input.prompt : `${HOUSE_STYLE}${input.prompt}`;
    const result = await doorImage(door, `${actorRef(actor)}|${input.urgent}|${prompt}`, prompt, input.urgent);
    if (result.kind === 'pending') return result; // not audited: the job is still one call
    let final: ProviderOutcome = result;
    if (result.kind === 'image') {
      const media = classifyMedia(result.bytes);
      final = media && media.kind === 'image'
        ? { ...result, mimeType: media.mime }
        : { kind: 'failed', reason: 'response', detail: 'painter returned bytes that are not an image' };
    }
    const outcome: ImageOutcome =
      final.kind === 'image'
        ? { kind: 'ok', bytes: final.bytes, mimeType: final.mimeType }
        : final.kind === 'questions'
          ? { kind: 'failed', reason: 'response' }
          : final.kind === 'declined'
            ? { kind: 'declined' }
            : { kind: final.kind, reason: final.reason };
    audit(db, actor, outcome.kind === 'ok' ? 'ai.image.ok' : 'ai.image.fail', null,
      { ...auditMeta(model, input.prompt, input.raw, final), urgent: input.urgent });
    return outcome;
  });
}

export async function requestImage(
  db: DB,
  actor: Actor,
  input: { model: ImageModel; prompt: string; raw?: boolean; urgent?: boolean },
): Promise<ImageOutcome> {
  const raw = input.raw === true;
  if (input.model === 'house-painter') {
    return requestHouseImage(db, actor, { prompt: input.prompt, raw, urgent: input.urgent === true });
  }
  const provider = providers[input.model];
  if (!provider || provider.kind !== 'image') {
    const outcome: ImageOutcome = { kind: 'unavailable', reason: 'model' };
    audit(db, actor, 'ai.image.fail', null, auditMeta(input.model, input.prompt, raw, outcome));
    return outcome;
  }

  const key = process.env[provider.keyEnv];
  if (!key) {
    const result: ProviderOutcome = {
      kind: 'unavailable',
      reason: 'key',
      detail: `${provider.keyEnv} is missing`,
    };
    const outcome: ImageOutcome = { kind: 'unavailable', reason: 'key' };
    audit(db, actor, 'ai.image.fail', null, auditMeta(input.model, input.prompt, raw, result));
    return outcome;
  }

  return withImageActorLock(actor, async () => {
    if (aiImageUsage(db, actor).remaining <= 0) {
      const outcome: ImageOutcome = { kind: 'failed', reason: 'cap' };
      audit(db, actor, 'ai.image.fail', null, auditMeta(input.model, input.prompt, raw, outcome));
      return outcome;
    }

    const prompt = raw ? input.prompt : `${HOUSE_STYLE}${input.prompt}`;
    const result = await callProvider(provider, prompt, key);
    const outcome: ImageOutcome =
      result.kind === 'image'
        ? { kind: 'ok', bytes: result.bytes, mimeType: result.mimeType }
        : result.kind === 'questions'
          ? { kind: 'failed', reason: 'response' }
          : result.kind === 'declined'
            ? { kind: 'declined' }
            : { kind: result.kind, reason: result.reason };
    audit(
      db,
      actor,
      outcome.kind === 'ok' ? 'ai.image.ok' : 'ai.image.fail',
      null,
      auditMeta(input.model, input.prompt, raw, result),
    );
    return outcome;
  });
}

export type StructuredOutcome = { kind: 'ok'; value: unknown } | NonOkOutcome;

/**
 * The house's ai-door (homelab docs/AI.md): one OpenAI-compatible endpoint per
 * app, `Authorization: Bearer <app key>`, `X-AI-Task: <task>`. The door picks
 * the model from the task's tier and privacy class (Claude on the family plan,
 * then Codex, then the local GPUs), so Burrow names none. When both
 * BURROW_AI_DOOR_URL and BURROW_AI_DOOR_KEY are set, the questions and
 * structured asks go there instead of Anthropic's API; images never do.
 */
export function aiDoor(): { url: string; key: string } | null {
  const url = process.env.BURROW_AI_DOOR_URL?.trim();
  const key = process.env.BURROW_AI_DOOR_KEY?.trim();
  return url && key ? { url: url.replace(/\/+$/, ''), key } : null;
}

type DoorOutcome =
  | { kind: 'ok'; value: unknown }
  | { kind: 'unavailable'; reason: string; detail: string }
  | { kind: 'failed'; reason: string; detail: string };

/** One structured-JSON ask through the door. Singular like every other call: no retry. */
async function doorJson(
  door: { url: string; key: string },
  task: string,
  prompt: string,
  schema: object,
  maxTokens: number,
): Promise<DoorOutcome> {
  try {
    const response = await aiFetch(`${door.url}/chat/completions`, {
      method: 'POST',
      headers: jsonHeaders({ authorization: `Bearer ${door.key}`, 'x-ai-task': task }),
      body: JSON.stringify({
        max_tokens: maxTokens,
        response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } },
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (response.status === 422) {
      // The door: every model refused this request.
      return { kind: 'unavailable', reason: 'refusal', detail: 'every model refused' };
    }
    if (!response.ok) {
      return { kind: 'failed', reason: 'provider', detail: `ai-door returned HTTP ${response.status}` };
    }
    const payload = (await response.json()) as {
      choices?: { message?: { content?: unknown } }[];
    };
    const text = payload.choices?.[0]?.message?.content;
    if (typeof text !== 'string') {
      return { kind: 'failed', reason: 'response', detail: 'ai-door returned no text' };
    }
    try {
      return { kind: 'ok', value: JSON.parse(text) };
    } catch {
      return { kind: 'failed', reason: 'response', detail: 'invalid structured JSON' };
    }
  } catch {
    // Not echoed: request headers hold the door key.
    return { kind: 'failed', reason: 'provider', detail: 'ai-door request failed' };
  }
}

/**
 * One structured-JSON ask of the questions model, for callers whose shape is
 * not the Remembrall's prompt/answer pairs (The Daily Bread's questions and
 * plans, #54). Additive beside requestQuestions on purpose: the existing
 * callers and their tests are untouched, while this rides the same test seam
 * (`setAiFetch`), the same key, and the same no-retry, audit-everything rules.
 * The CALLER validates the decoded value — only it knows its schema.
 */
export async function requestStructured(
  db: DB,
  actor: Actor,
  input: { prompt: string; schema: object; action: string; maxTokens?: number },
): Promise<StructuredOutcome> {
  const key = process.env.BURROW_ANTHROPIC_KEY;
  const door = aiDoor();
  const finish = (result: StructuredOutcome, detail?: string): StructuredOutcome => {
    audit(db, actor, result.kind === 'ok' ? `${input.action}.ok` : `${input.action}.fail`, null, {
      model: door ? 'ai-door' : 'claude',
      prompt: input.prompt,
      ...(result.kind === 'ok'
        ? {}
        : { reason: detail ?? ('reason' in result ? result.reason : result.kind) }),
    });
    return result;
  };
  if (door) {
    const result = await doorJson(door, 'structured', input.prompt, input.schema, input.maxTokens ?? 4096);
    return result.kind === 'ok'
      ? finish(result)
      : finish({ kind: result.kind, reason: result.reason }, result.detail);
  }
  if (!key) {
    return finish(
      { kind: 'unavailable', reason: 'key' },
      'BURROW_ANTHROPIC_KEY is missing',
    );
  }

  try {
    // A submitted generation may bill. Deliberately singular: no retry loop.
    const response = await aiFetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: jsonHeaders({ 'x-api-key': key, 'anthropic-version': '2023-06-01' }),
      body: JSON.stringify({
        model: 'claude-opus-5',
        max_tokens: input.maxTokens ?? 4096,
        output_config: { format: { type: 'json_schema', schema: input.schema } },
        messages: [{ role: 'user', content: input.prompt }],
      }),
    });
    if (!response.ok) {
      return finish(
        { kind: 'failed', reason: 'provider' },
        `provider returned HTTP ${response.status}`,
      );
    }
    const payload = (await response.json()) as {
      stop_reason?: unknown;
      content?: { type?: unknown; text?: unknown }[];
    };
    if (payload.stop_reason === 'refusal') {
      return finish({ kind: 'unavailable', reason: 'refusal' }, 'Anthropic refusal');
    }
    const textBlocks = (payload.content ?? []).filter(
      (block) => block.type === 'text' && typeof block.text === 'string',
    );
    if (textBlocks.length !== 1) {
      return finish(
        { kind: 'failed', reason: 'response' },
        `Anthropic returned ${textBlocks.length} text blocks`,
      );
    }
    try {
      return finish({ kind: 'ok', value: JSON.parse(textBlocks[0]!.text as string) });
    } catch {
      return finish({ kind: 'failed', reason: 'response' }, 'invalid structured JSON');
    }
  } catch {
    // Fetch exceptions are deliberately not echoed: request headers hold the key.
    return finish({ kind: 'failed', reason: 'provider' }, 'provider request failed');
  }
}

export async function requestQuestions(
  db: DB,
  actor: Actor,
  input: { prompt: string },
): Promise<QuestionsOutcome> {
  const door = aiDoor();
  if (door) {
    const asked = await doorJson(door, 'questions', input.prompt, Q_SCHEMA, 2048);
    const result: ProviderOutcome =
      asked.kind !== 'ok'
        ? asked
        : validQuestions(asked.value)
          ? { kind: 'questions', questions: asked.value.questions }
          : { kind: 'failed', reason: 'response', detail: 'question schema mismatch' };
    const outcome: QuestionsOutcome =
      result.kind === 'questions'
        ? { kind: 'ok', questions: result.questions }
        : result.kind === 'unavailable' || result.kind === 'failed'
          ? { kind: result.kind, reason: result.reason }
          : { kind: 'failed', reason: 'response' };
    audit(
      db,
      actor,
      outcome.kind === 'ok' ? 'ai.questions.ok' : 'ai.questions.fail',
      null,
      auditMeta('ai-door', input.prompt, false, result),
    );
    return outcome;
  }
  const provider = providers.claude;
  if (!provider || provider.kind !== 'questions') {
    const outcome: QuestionsOutcome = { kind: 'unavailable', reason: 'model' };
    audit(db, actor, 'ai.questions.fail', null, auditMeta('claude', input.prompt, false, outcome));
    return outcome;
  }

  const result = await callProvider(provider, input.prompt);
  const outcome: QuestionsOutcome =
    result.kind === 'questions'
      ? { kind: 'ok', questions: result.questions }
      : result.kind === 'image'
        ? { kind: 'failed', reason: 'response' }
        : result.kind === 'declined'
          ? { kind: 'declined' }
          : { kind: result.kind, reason: result.reason };
  audit(
    db,
    actor,
    outcome.kind === 'ok' ? 'ai.questions.ok' : 'ai.questions.fail',
    null,
    auditMeta('claude', input.prompt, false, result),
  );
  return outcome;
}
