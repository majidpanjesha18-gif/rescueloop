import { NextRequest, NextResponse } from "next/server";
import {
  GeminiExplainRequestSchema,
  GeminiExplainResponseSchema,
} from "@/lib/validation/schemas";
import { callGeminiStructured, isGeminiConfigured } from "@/lib/server/gemini";
import {
  checkRateLimit,
  getClientIdentifier,
  parseBoundedJsonBody,
  sanitizePromptText,
} from "@/lib/server/security";

interface StructuredDeterministicResponse {
  summary: string;
  primaryRecommendationReason: string;
  tradeOffAnalysis: string;
  riskMitigation: string;
}

/**
 * Server-side API Route for Google Gemini Plan Explanation and Trade-off Analysis.
 * Enforces rate limiting, Zod validation, prompt sanitization, safe timeouts,
 * and deterministic fallback grounded in the actual request payload.
 */
export async function POST(req: NextRequest) {
  const clientId = getClientIdentifier(req);
  const rate = checkRateLimit(`gemini_explain:${clientId}`, 20, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please retry shortly." },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSeconds) },
      }
    );
  }

  const bodyParse = await parseBoundedJsonBody(req);
  if (!bodyParse.ok) {
    return NextResponse.json({ error: bodyParse.error }, { status: bodyParse.status });
  }
  const rawBody = bodyParse.data;

  const parseResult = GeminiExplainRequestSchema.safeParse(rawBody);
  if (!parseResult.success) {
    return NextResponse.json(
      { error: "Invalid request payload", details: parseResult.error.flatten() },
      { status: 400 }
    );
  }

  const { listing, matchedRecipient, matchScore, factors, fallbacks } = parseResult.data;

  const deterministicResponse = buildDeterministicExplanation(
    listing,
    matchedRecipient,
    matchScore,
    factors,
    fallbacks
  );

  if (!isGeminiConfigured()) {
    return NextResponse.json(
      {
        ...deterministicResponse,
        source: "deterministic",
      },
      { headers: { "Cache-Control": "private, max-age=60" } }
    );
  }

  const systemInstruction =
    "You are a food rescue logistics coordinator assistant. Analyze only the verified match inputs provided. Never invent capacity, verification, safety, or delivery facts. Output strict JSON matching the requested schema.";

  const safeTitle = sanitizePromptText(listing.title, 160);
  const safeRecipient = sanitizePromptText(matchedRecipient.name, 160);
  const safeFallbacks = fallbacks
    .map(
      (f) =>
        `- ${sanitizePromptText(f.recipientName, 120)} (Score: ${f.score}): ${sanitizePromptText(f.reason, 240)}`
    )
    .join("\n  ");

  const prompt = `Explain the following pre-verified food rescue match and analyze trade-offs against fallback recipients.
Return strictly a JSON object with keys: "summary", "primaryRecommendationReason", "tradeOffAnalysis", "riskMitigation".

VERIFIED MATCH DATA:
- Food Listing: "${safeTitle}" (${listing.quantity} meals, category: ${listing.category}, storage: ${listing.storageRequirement}, deadline: ${listing.safeCollectionDeadline})
- Recommended Recipient: ${safeRecipient} (type: ${matchedRecipient.type}, distance: ${matchedRecipient.distanceKm} km, capacity: ${matchedRecipient.capacityMeals} meals, window: ${matchedRecipient.collectionWindow.start}-${matchedRecipient.collectionWindow.end})
- Computed Match Score: ${matchScore}/100
- Normalized Match Factors (0-1):
  - Collection Feasibility: ${factors.collectionFeasibility}
  - Capacity Fit: ${factors.capacityFit}
  - Route Suitability: ${factors.routeSuitability}
  - Time Urgency: ${factors.timeUrgency}
  - Food Compatibility: ${factors.foodCompatibility}
  - Recipient Reliability: ${factors.recipientReliability}
- Fallback Options Evaluated:
  ${safeFallbacks || "None"}`;

  const aiResult = await callGeminiStructured(
    prompt,
    systemInstruction,
    GeminiExplainResponseSchema,
    10000
  );

  if (!aiResult.ok) {
    console.warn("Gemini explain fallback used:", aiResult.reason);
    return NextResponse.json({
      ...deterministicResponse,
      source: "deterministic",
      fallbackReason: "AI explanation unavailable; deterministic rationale applied.",
    });
  }

  return NextResponse.json(
    {
      ...aiResult.data,
      source: "gemini",
      model: aiResult.model,
    },
    { headers: { "Cache-Control": "private, max-age=60" } }
  );
}

function buildDeterministicExplanation(
  listing: { title: string; quantity: number; storageRequirement?: string },
  matchedRecipient: { name: string; distanceKm: number; capacityMeals: number },
  score: number,
  factors: { capacityFit: number; routeSuitability: number; collectionFeasibility: number },
  fallbacks: { recipientName: string; score: number }[]
): StructuredDeterministicResponse {
  const topReason =
    factors.capacityFit >= 0.8
      ? `Strong capacity fit (${listing.quantity} meals against ${matchedRecipient.capacityMeals} capacity) with ${matchedRecipient.distanceKm} km transit.`
      : `Short transit distance (${matchedRecipient.distanceKm} km) and ${Math.round(
          factors.collectionFeasibility * 100
        )}% collection window feasibility.`;

  const tradeOff =
    fallbacks.length > 0
      ? `Selected over ${fallbacks[0].recipientName} (${fallbacks[0].score}/100) due to higher composite score (${score}/100) and better operational fit.`
      : `Top eligible verified recipient meeting storage (${listing.storageRequirement || "required"}), deadline, and capacity rules.`;

  return {
    summary: `${matchedRecipient.name} was selected with a deterministic match score of ${score}/100 for "${listing.title}" (${listing.quantity} meals).`,
    primaryRecommendationReason: topReason,
    tradeOffAnalysis: tradeOff,
    riskMitigation: `Confirm pickup prior to safe deadline and verify ${
      listing.storageRequirement || "cold-chain"
    } handling at transfer.`,
  };
}
