import { NextResponse } from "next/server";
import {
  getConfiguredGeminiModel,
  isGeminiConfigured,
  isMapsConfigured,
} from "@/lib/server/gemini";

export const dynamic = "force-dynamic";

/**
 * Operational health check endpoint for uptime probes and deployment verification.
 */
export async function GET() {
  return NextResponse.json(
    {
      status: "ok",
      timestamp: new Date().toISOString(),
      services: {
        geminiConfigured: isGeminiConfigured(),
        geminiModel: getConfiguredGeminiModel(),
        mapsConfigured: isMapsConfigured(),
      },
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}
