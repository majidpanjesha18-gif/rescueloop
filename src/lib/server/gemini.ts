import { GoogleGenerativeAI } from "@google/generative-ai";
import { z } from "zod";

const PLACEHOLDER_KEYS = new Set([
  "",
  "your_gemini_api_key_here",
  "YOUR_GEMINI_API_KEY",
]);

export function getConfiguredGeminiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || PLACEHOLDER_KEYS.has(key)) return null;
  return key;
}

export function isGeminiConfigured(): boolean {
  return getConfiguredGeminiKey() !== null;
}

export function getConfiguredGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || "gemini-2.0-flash";
}

export function isMapsConfigured(): boolean {
  const key = process.env.GOOGLE_MAPS_API_KEY?.trim();
  return Boolean(key && key !== "your_google_maps_api_key_here");
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("```")) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
  }
  return trimmed;
}

export async function callGeminiStructured<T>(
  prompt: string,
  systemInstruction: string,
  schema: z.ZodType<T>,
  timeoutMs: number = 10000
): Promise<{ ok: true; data: T; model: string } | { ok: false; reason: string }> {
  const apiKey = getConfiguredGeminiKey();
  if (!apiKey) {
    return { ok: false, reason: "GEMINI_API_KEY is not configured." };
  }

  const modelName = getConfiguredGeminiModel();
  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({
    model: modelName,
    systemInstruction,
    generationConfig: {
      responseMimeType: "application/json",
      temperature: 0.2,
      maxOutputTokens: 800,
    },
  });

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(
        () => reject(new Error(`Gemini API request timed out after ${timeoutMs}ms`)),
        timeoutMs
      );
    });

    const result = await Promise.race([model.generateContent(prompt), timeoutPromise]);
    const rawText = result.response.text();
    const cleaned = stripJsonCodeFences(rawText);
    const parsedJson: unknown = JSON.parse(cleaned);
    const validated = schema.safeParse(parsedJson);

    if (!validated.success) {
      return { ok: false, reason: "Gemini response failed schema validation." };
    }

    return { ok: true, data: validated.data, model: modelName };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown Gemini error";
    return { ok: false, reason: msg };
  } finally {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
    }
  }
}
