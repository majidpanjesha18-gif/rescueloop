import { NextRequest, NextResponse } from "next/server";
import { MapsDistanceRequestSchema } from "@/lib/validation/schemas";
import {
  checkRateLimit,
  getClientIdentifier,
  parseBoundedJsonBody,
} from "@/lib/server/security";

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

/**
 * Server-side route distance calculator using Google Maps Distance Matrix API when configured,
 * with Haversine coordinate or manual fallback when GOOGLE_MAPS_API_KEY is absent.
 */
export async function POST(req: NextRequest) {
  const clientId = getClientIdentifier(req);
  const rate = checkRateLimit(`maps_distance:${clientId}`, 30, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  const bodyParse = await parseBoundedJsonBody(req);
  if (!bodyParse.ok) {
    return NextResponse.json({ error: bodyParse.error }, { status: bodyParse.status });
  }
  const rawBody = bodyParse.data;

  const parsed = MapsDistanceRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const {
    originAddress,
    destinationAddress,
    originLat,
    originLng,
    destLat,
    destLng,
    fallbackDistanceKm,
  } = parsed.data;

  const mapsKey = process.env.GOOGLE_MAPS_API_KEY?.trim();
  if (mapsKey && mapsKey !== "your_google_maps_api_key_here") {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const url = new URL("https://maps.googleapis.com/maps/api/distancematrix/json");
      url.searchParams.set("origins", originAddress);
      url.searchParams.set("destinations", destinationAddress);
      url.searchParams.set("mode", "driving");
      url.searchParams.set("units", "metric");
      url.searchParams.set("key", mapsKey);

      const res = await fetch(url.toString(), { signal: controller.signal });
      if (res.ok) {
        const json = await res.json();
        const element = json?.rows?.[0]?.elements?.[0];
        if (element?.status === "OK" && typeof element?.distance?.value === "number") {
          const distanceKm = Math.round((element.distance.value / 1000) * 10) / 10;
          const durationMinutes =
            typeof element?.duration?.value === "number"
              ? Math.max(1, Math.round(element.duration.value / 60))
              : null;
          return NextResponse.json({
            distanceKm,
            durationMinutes,
            source: "google_maps",
          });
        }
      }
    } catch (err) {
      console.warn("Google Maps Distance Matrix request failed, falling back:", err);
    } finally {
      clearTimeout(timer);
    }
  }

  if (
    originLat !== undefined &&
    originLng !== undefined &&
    destLat !== undefined &&
    destLng !== undefined
  ) {
    const distanceKm = haversineKm(originLat, originLng, destLat, destLng);
    return NextResponse.json({
      distanceKm,
      durationMinutes: Math.max(5, Math.round((distanceKm / 28) * 60)),
      source: "haversine",
    });
  }

  return NextResponse.json({
    distanceKm: fallbackDistanceKm ?? 4.0,
    durationMinutes: null,
    source: "manual",
  });
}
