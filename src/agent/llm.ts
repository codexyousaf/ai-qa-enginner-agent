import { GoogleGenAI, ThinkingLevel } from "@google/genai";

let cachedClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return cachedClient;
}

function getModelName(): string {
  const configured = process.env.MODEL_NAME?.trim();
  if (configured && !configured.startsWith("claude")) {
    return configured;
  }
  return "gemini-4-hydrogen";
}

function stripJsonFences(raw: string): string {
  let text = raw.trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    text = fenced[1].trim();
  }
  return text;
}

async function callAnthropic(system: string, user: string, imageBase64?: string | null): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("Missing GEMINI_API_KEY or ANTHROPIC_API_KEY environment variable.");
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

  const model = process.env.MODEL_NAME?.trim() || "claude-sonnet-4-6";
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
  const gemini = getGeminiClient();
  if (gemini) {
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
      model: getModelName(),
      contents: { parts },
      config: {
        systemInstruction: system,
        responseMimeType: "application/json",
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    return response.text ?? "";
  }

  if (process.env.ANTHROPIC_API_KEY?.trim()) {
    return callAnthropic(system, user, imageBase64);
  }

  throw new Error(
    "No LLM API key configured. Please set GEMINI_API_KEY (or ANTHROPIC_API_KEY) in Settings > Secrets."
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
