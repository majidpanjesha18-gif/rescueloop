import { NextRequest, NextResponse } from "next/server";
import {
  GeminiBriefingRequestSchema,
  GeminiBriefingResponseSchema,
} from "@/lib/validation/schemas";
import { callGeminiStructured, isGeminiConfigured } from "@/lib/server/gemini";
import {
  checkRateLimit,
  getClientIdentifier,
  parseBoundedJsonBody,
  sanitizePromptText,
} from "@/lib/server/security";

/**
 * Server-side API Route for Operational Risk & Dispatch Briefing.
 * Provides Gemini-synthesized risk analysis with deterministic fallback.
 */
export async function POST(req: NextRequest) {
  const clientId = getClientIdentifier(req);
  const rate = checkRateLimit(`gemini_briefing:${clientId}`, 15, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please retry shortly." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  const bodyParse = await parseBoundedJsonBody(req);
  if (!bodyParse.ok) {
    return NextResponse.json({ error: bodyParse.error }, { status: bodyParse.status });
  }
  const rawBody = bodyParse.data;

  const parsed = GeminiBriefingRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const deterministic = buildDeterministicBriefing(input);

  if (!isGeminiConfigured()) {
    return NextResponse.json({ ...deterministic, source: "deterministic" });
  }

  const systemInstruction =
    "You are an operations risk analyst for a commercial food rescue dispatch hub. Analyze only the supplied metrics. Never invent deliveries or recipient statuses. Output strict JSON.";

  const urgentSummary = input.urgentListings
    .map(
      (u) =>
        `- "${sanitizePromptText(u.title, 120)}" (${u.quantity} meals, ${u.storageRequirement}, ${u.hoursRemaining.toFixed(1)}h remaining)`
    )
    .join("\n");

  const prompt = `Generate a concise operational risk briefing as JSON with keys: "operationalStatus" ("nominal" | "elevated_risk" | "critical"), "headline", "priorityActions" (array of 1-4 short strings), "bottleneckWatch".

CURRENT OPERATIONS SNAPSHOT:
- Urgent Unassigned Listings (${input.urgentListings.length}):
${urgentSummary || "None"}
- Active Dispatched Missions: ${input.activeMissionsCount}
- Pending Coordinator Approvals: ${input.pendingPlansCount}
- Recent Recipient Rejections: ${input.recentRejectionsCount}
- Verified Available Recipients: ${input.availableRecipientsCount}`;

  const aiResult = await callGeminiStructured(
    prompt,
    systemInstruction,
    GeminiBriefingResponseSchema,
    10000
  );

  if (!aiResult.ok) {
    console.warn("Gemini briefing fallback used:", aiResult.reason);
    return NextResponse.json({ ...deterministic, source: "deterministic" });
  }

  return NextResponse.json({
    ...aiResult.data,
    source: "gemini",
    model: aiResult.model,
  });
}

function buildDeterministicBriefing(input: {
  urgentListings: { title: string; quantity: number; storageRequirement: string; hoursRemaining: number }[];
  activeMissionsCount: number;
  pendingPlansCount: number;
  recentRejectionsCount: number;
  availableRecipientsCount: number;
}) {
  const criticalListings = input.urgentListings.filter((u) => u.hoursRemaining <= 4);
  const totalUrgentMeals = input.urgentListings.reduce((sum, u) => sum + u.quantity, 0);

  let operationalStatus: "nominal" | "elevated_risk" | "critical" = "nominal";
  if (criticalListings.length > 0 || input.availableRecipientsCount === 0) {
    operationalStatus = "critical";
  } else if (input.urgentListings.length > 0 || input.pendingPlansCount > 0 || input.recentRejectionsCount > 0) {
    operationalStatus = "elevated_risk";
  }

  const priorityActions: string[] = [];
  if (input.pendingPlansCount > 0) {
    priorityActions.push(`Review and approve ${input.pendingPlansCount} pending rescue plan(s) awaiting coordinator sign-off.`);
  }
  if (criticalListings.length > 0) {
    priorityActions.push(
      `Prioritize "${criticalListings[0].title}" (${criticalListings[0].quantity} meals, ${criticalListings[0].hoursRemaining.toFixed(1)}h remaining) with ${criticalListings[0].storageRequirement} transport.`
    );
  }
  if (input.recentRejectionsCount > 0) {
    priorityActions.push(`Monitor fallback re-dispatch for ${input.recentRejectionsCount} recent recipient rejection(s).`);
  }
  if (priorityActions.length === 0) {
    priorityActions.push("Operations nominal. Continue monitoring incoming surplus batches and cold-chain windows.");
  }

  const headline =
    totalUrgentMeals > 0
      ? `${totalUrgentMeals} meals across ${input.urgentListings.length} batch(es) require timely dispatch across ${input.availableRecipientsCount} active partners.`
      : `All current batches covered with ${input.activeMissionsCount} active rescue mission(s) in flight.`;

  const bottleneckWatch =
    input.availableRecipientsCount <= 1
      ? "Low active verified partner count—verify recipient availability and cold-chain capacity."
      : `Watch temperature-sensitive (${input.urgentListings
          .map((u) => u.storageRequirement)
          .filter((v, i, a) => a.indexOf(v) === i)
          .join(", ") || "cold-chain"}) handoff margins.`;

  return {
    operationalStatus,
    headline,
    priorityActions,
    bottleneckWatch,
  };
}
