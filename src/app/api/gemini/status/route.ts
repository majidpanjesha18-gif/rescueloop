import { NextResponse } from "next/server";
import {
  getConfiguredGeminiModel,
  isGeminiConfigured,
  isMapsConfigured,
} from "@/lib/server/gemini";

export const dynamic = "force-dynamic";

/**
 * Safely reports non-sensitive Google service configuration status to the client.
 * Never returns API keys or environment secrets.
 */
export async function GET() {
  return NextResponse.json(
    {
      configured: isGeminiConfigured(),
      model: getConfiguredGeminiModel(),
      mapsConfigured: isMapsConfigured(),
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}
