import { GoogleGenAI, ThinkingLevel } from "@google/genai";

let cachedGeminiClient: GoogleGenAI | null = null;
let cachedGeminiKey: string | null = null;
let geminiCooldownUntil = 0;

const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";
const DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile";
const DEFAULT_ANTHROPIC_MODEL = "claude-sonnet-4-6";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientLlmError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|rate limit|temporarily unavailable/i.test(
    msg
  );
}

function isGroqModelName(model: string): boolean {
  return /^(llama|mixtral|gemma|qwen|deepseek|openai\/gpt-oss|moonshotai)/i.test(model.trim());
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedGeminiClient || cachedGeminiKey !== apiKey) {
    cachedGeminiKey = apiKey;
    cachedGeminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return cachedGeminiClient;
}

function getGeminiModelName(): string {
  const configured = process.env.MODEL_NAME?.trim();
  if (configured && configured.toLowerCase().startsWith("gemini")) {
    return configured;
  }
  return DEFAULT_GEMINI_MODEL;
}

function getGroqModelName(): string {
  const explicitGroq = process.env.GROQ_MODEL?.trim();
  if (explicitGroq) return explicitGroq;
  const configured = process.env.MODEL_NAME?.trim();
  if (configured && isGroqModelName(configured)) {
    return configured;
  }
  return DEFAULT_GROQ_MODEL;
}

function stripJsonFences(raw: string): string {
  let text = raw.trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    text = fenced[1].trim();
  }
  return text;
}

async function callGemini(system: string, user: string, imageBase64?: string | null): Promise<string> {
  const gemini = getGeminiClient();
  if (!gemini) {
    throw new Error("Missing GEMINI_API_KEY environment variable.");
  }

  const parts: Array<Record<string, unknown>> = [];
  if (imageBase64) {
    parts.push({
      inlineData: {
        mimeType: "image/png",
        data: imageBase64,
      },
    });
  }
  parts.push({ text: user });

  const response = await gemini.models.generateContent({
    model: getGeminiModelName(),
    contents: { parts },
    config: {
      systemInstruction: system,
      responseMimeType: "application/json",
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  return response.text ?? "";
}

async function callGroq(system: string, user: string, imageBase64?: string | null): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("Missing GROQ_API_KEY environment variable.");
  }

  const model = getGroqModelName();
  // Groq requires the prompt to mention JSON when response_format=json_object is enabled.
  const systemMsg = /json/i.test(system) ? system : `${system}\n\nRespond with valid JSON only.`;

  const userContent =
    imageBase64 && /vision|scout|maverick/i.test(model)
      ? [
          { type: "text", text: user },
          { type: "image_url", image_url: { url: `data:image/png;base64,${imageBase64}` } },
        ]
      : user;

  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 4096,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemMsg },
          { role: "user", content: userContent },
        ],
      }),
    });

    if (resp.ok) {
      const data = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string | null } }>;
      };
      return data.choices?.[0]?.message?.content ?? "";
    }

    const errText = await resp.text();
    if ((resp.status === 429 || resp.status === 503) && attempt < maxAttempts) {
      const retryAfterSec = Number(resp.headers.get("retry-after"));
      const delayMs =
        Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? Math.min(8000, retryAfterSec * 1000)
          : 1000 * attempt;
      await sleep(delayMs);
      continue;
    }

    throw new Error(`Groq API error (${resp.status}): ${errText}`);
  }

  throw new Error("Groq API request failed after retries.");
}

async function callAnthropic(system: string, user: string, imageBase64?: string | null): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("Missing ANTHROPIC_API_KEY environment variable.");
  }

  const content: Array<Record<string, unknown>> = [];
  if (imageBase64) {
    content.push({
      type: "image",
      source: {
        type: "base64",
        media_type: "image/png",
        data: imageBase64,
      },
    });
  }
  content.push({ type: "text", text: user });

  const configured = process.env.MODEL_NAME?.trim();
  const model = configured && configured.startsWith("claude") ? configured : DEFAULT_ANTHROPIC_MODEL;
  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      system,
      messages: [{ role: "user", content }],
    }),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Anthropic API error (${resp.status}): ${errText}`);
  }

  const data = (await resp.json()) as { content?: Array<{ type: string; text?: string }> };
  const textBlock = data.content?.find((b) => b.type === "text");
  return textBlock?.text ?? "";
}

async function callLlmRaw(system: string, user: string, imageBase64?: string | null): Promise<string> {
  const providerOverride = process.env.LLM_PROVIDER?.trim().toLowerCase();
  const configuredModel = process.env.MODEL_NAME?.trim() ?? "";
  const hasGroq = Boolean(process.env.GROQ_API_KEY?.trim());
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
  const hasAnthropic = Boolean(process.env.ANTHROPIC_API_KEY?.trim());

  // Direct Groq selection if explicitly requested, if a Groq model is configured, or if only GROQ_API_KEY is set
  if (
    hasGroq &&
    (providerOverride === "groq" ||
      isGroqModelName(configuredModel) ||
      (!hasGemini && providerOverride !== "anthropic"))
  ) {
    return callGroq(system, user, imageBase64);
  }

  // Gemini primary path (with short retry on transient 503/429 and automatic Groq fallback if available)
  if (hasGemini && providerOverride !== "anthropic") {
    if (hasGroq && Date.now() < geminiCooldownUntil) {
      return callGroq(system, user, imageBase64);
    }

    try {
      return await callGemini(system, user, imageBase64);
    } catch (err) {
      if (isTransientLlmError(err)) {
        if (hasGroq) {
          // Pause Gemini briefly after a 503/429 spike so remaining tests run fast on Groq
          geminiCooldownUntil = Date.now() + 2 * 60 * 1000;
          return callGroq(system, user, imageBase64);
        }
        await sleep(1200);
        return await callGemini(system, user, imageBase64);
      }
      throw err;
    }
  }

  if (hasGroq) {
    return callGroq(system, user, imageBase64);
  }

  if (hasAnthropic) {
    return callAnthropic(system, user, imageBase64);
  }

  throw new Error(
    "No LLM API key configured. Please set GROQ_API_KEY, GEMINI_API_KEY, or ANTHROPIC_API_KEY in Settings > Secrets."
  );
}

/**
 * Call the configured LLM and parse a JSON response defensively.
 * Retries once if the first response cannot be parsed as JSON.
 */
export async function askJson<T>(
  system: string,
  user: string,
  options: { retries?: number; imageBase64?: string | null } = {}
): Promise<T> {
  const retries = options.retries ?? 1;
  let lastError: unknown = null;
  let prompt = user;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const raw = await callLlmRaw(system, prompt, options.imageBase64);
    const cleaned = stripJsonFences(raw);
    try {
      return JSON.parse(cleaned) as T;
    } catch (err) {
      lastError = err;
      prompt = `${user}\n\nPrevious response was invalid JSON (${String(err)}). Return valid JSON only with no markdown or commentary.`;
    }
  }

  throw new Error(`LLM failed to return valid JSON: ${String(lastError)}`);
}
