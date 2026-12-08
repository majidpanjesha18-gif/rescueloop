# RescueLoop AI

> **Tagline:** Predict surplus. Coordinate rescue. Verify impact.  
> **Vertical:** Industrial / Business — Commercial Food Surplus Intelligence & Autonomous Rescue Coordination Platform.

---

## 1. Industrial / Business Problem

Commercial kitchens, restaurants, caterers, and supermarkets regularly prepare perishable inventory against uncertain daily demand. When actual sales fall short of production, edible surplus must be safely transferred within narrow cold-chain or hot-hold windows before spoilage rules force disposal. Meanwhile, shelters, soup kitchens, and food pantries operate with strict intake capacities, storage limitations, dietary constraints, and fixed collection hours.

## 2. Why This Problem Matters

- **Economic & Operational Waste:** Uncoordinated surplus leads to avoidable disposal costs, lost inventory value, and manual phone-tree dispatch delays.
- **Food Safety Risk:** Temperature-sensitive batches (`refrigerated`, `frozen`, `hot_hold`) and dietary restrictions cannot be matched through ad-hoc spreadsheets or unconstrained AI text suggestions.
- **Accountability Gaps:** Without strict chain-of-custody tracking, proposed or cancelled pickups are frequently misreported as rescued food.

## 3. RescueLoop AI Solution

**RescueLoop AI** is a **stateful, failure-aware rescue coordination system** that pairs deterministic food-safety gates and mathematical ranking with Google Gemini operational reasoning and optional Google Maps route distance verification.

---

## 4. System Architecture

- **Framework & Language:** Next.js 14 (App Router), React 18, TypeScript (`strict: true`)
- **UI & Visualization:** Tailwind CSS, Lucide React, Recharts
- **Domain & Deterministic Engine (`src/lib/`):**
  - `forecasting/engine.ts` — Day-of-week weighted demand estimation & surplus projection
  - `matching/eligibility.ts` — Deterministic safety, capacity, dietary, lead-time, and collection-window overlap gate
  - `matching/scoring.ts` — Normalized 6-factor scoring with deterministic tie-breaking
  - `missions/lifecycle.ts` — Enforced chain-of-custody state machine
  - `agent/engine.ts` — Stateful orchestration, human-approval allocation, and multi-hop rejection recovery
  - `analytics/calculator.ts` — Grounded impact reporting & walk-forward forecast accuracy
  - `validation/schemas.ts` — Bounded Zod runtime schemas
  - `persistence/storage.ts` & `AppContext.tsx` — Schema-validated `localStorage` persistence with deterministic state commits
- **Server API Routes (`src/app/api/`):**
  - `POST /api/gemini/explain` — Structured match rationale & trade-off analysis (`@google/generative-ai` + deterministic fallback)
  - `POST /api/gemini/briefing` — Operational risk & bottleneck briefing (`@google/generative-ai` + deterministic fallback)
  - `GET /api/gemini/status` — Safe capability check (`configured`, `model`, `mapsConfigured`; never returns keys)
  - `POST /api/maps/distance` — Google Maps Distance Matrix API lookup with Haversine and manual fallback
  - `GET /api/health` — Operational readiness probe reporting server health and non-secret service flags

---

## 5. Core Operational Workflows

1. **Overview Dashboard (`/`)**: Grounded KPIs, historical surplus trend chart, urgent <12h batches, trace log, and 1-Click Autonomous Walkthrough.
2. **Surplus Inventory (`/inventory`)**: Zod-validated listing creation/editing, local-timezone deadline entry, storage types, and dietary flags.
3. **Recipient Directory (`/recipients`)**: Certified partner management, capacity tracking, dietary/storage capabilities, verification/availability toggles, and Google Maps route distance lookup.
4. **AI Agent Control (`/agent`)**: Batch matching, human-in-the-loop plan approval/decline, Gemini plan re-analysis, operational risk briefing, rejection simulation, and JSON-exportable audit trace.
5. **Rescue Missions (`/missions`)**: Chain-of-custody progression (`approved` -> `pickup_confirmed` -> `delivery_confirmed`), rejection recovery simulation, and per-mission history modal.
6. **Analytics & Impact (`/analytics`)**: Verified rescued meals, USDA/FAO standard waste avoided (`0.45 kg/meal`), terminal completion rate, and walk-forward forecast accuracy.

---

## 6. Surplus Estimation Methodology

- `estimateSurplus` (`src/lib/forecasting/engine.ts`) filters historical sales records by `FoodCategory`.
- **Same-Day Weighted Average:** When >= 2 records exist for the target day of week, recent records receive linearly higher weights.
- **Rolling Category Fallback:** When < 2 same-day records exist, uses the category-wide historical average.
- **Zero-History Baseline:** When no category history exists, applies a transparent 70% baseline demand assumption (`isBaselineFallback: true`).
- **Walk-Forward Accuracy (`src/lib/analytics/calculator.ts`):** Evaluates `estimateSurplus` on each historical record using strictly prior records for that category (`1 - |predicted - sold| / sold`), reporting `"Insufficient data"` when < 3 evaluable records exist.

---

## 7. Recipient Eligibility & Ranking Logic

### Deterministic Eligibility Gate (`checkRecipientEligibility`)
Ineligible recipients are rejected **before** scoring:
1. `isVerified === true` and `isAvailable === true`
2. Valid future `safeCollectionDeadline` satisfying `minCollectionLeadMinutes` (30 min default)
3. Remaining capacity (`capacityMeals - currentAllocatedMeals`) >= listing `quantity`
4. Category compatibility (`acceptedCategories`) and storage compatibility (`storageCapabilities`)
5. Dietary compatibility (`dietaryFlags` overlap with `dietaryCapabilities` when flags are specified)
6. Collection window interval overlap (`computeCollectionWindowOverlapMinutes`, supporting overnight windows) >= required lead time

### Normalized Transparent Ranking (`scoreRecipientMatch`)
Eligible recipients are scored `[0, 100]` using normalized weights across:
- `collectionFeasibility` (overlap duration before deadline/window close)
- `capacityFit` (optimal ~75% utilization of remaining intake capacity)
- `routeSuitability` (distance attenuation up to 20 km)
- `timeUrgency` (proximity to `safeCollectionDeadline`)
- `foodCompatibility` (category + dietary flag overlap ratio)
- `recipientReliability` (grounded historical completion ratio, defaulting to neutral `0.5` when unrecorded)

Deterministic tie-breaking: `totalScore` -> `capacityFit` -> `routeSuitability` -> alphabetical `recipientId`.

---

## 8. Autonomous Rejection Recovery

When an active mission is rejected (`recoverFromRecipientRejection`):
1. Transitions mission `approved`/`pickup_confirmed` -> `rejected` -> `needs_reassignment` via `transitionMissionState`, preserving full chronological history.
2. Releases the rejecting recipient's `currentAllocatedMeals` and updates `rejectedMissionsCount` & `recordedReliabilityScore`.
3. Excludes **all** recipients that previously rejected or failed on the same `listingId` (preventing re-selection loops) and enforces `MAX_RECOVERY_ATTEMPTS = 3`.
4. Re-runs deterministic eligibility and ranking across remaining candidates and proposes an alternative plan awaiting human approval (or returns the listing to `available`/`expired` if candidates are exhausted).

---

## 9. Chain-of-Custody State Machine

`transitionMissionState` (`src/lib/missions/lifecycle.ts`) enforces:
- `proposed` -> `approved` | `rejected` | `cancelled` | `expired`
- `approved` -> `pickup_confirmed` | `rejected` | `needs_reassignment` | `cancelled` | `expired`
- `pickup_confirmed` -> `delivery_confirmed` | `rejected` | `needs_reassignment` | `cancelled` | `expired`
- `delivery_confirmed`, `expired`, `cancelled` are terminal states.
- **Strict Guards:** Delivery confirmation is rejected unless current status is `pickup_confirmed`; duplicate self-transitions and double confirmations are blocked.

---

## 10. Google Services Actually Integrated

- **Google Gemini API (`@google/generative-ai`)**: Used strictly server-side in `/api/gemini/explain` and `/api/gemini/briefing` (`responseMimeType: "application/json"`, `temperature: 0.2`, 10s timeout with cleanup, Zod output schema validation, and deterministic fallback using actual request payloads when `GEMINI_API_KEY` is unconfigured).
- **Google Maps Distance Matrix API (Optional)**: Used server-side in `/api/maps/distance` when `GOOGLE_MAPS_API_KEY` is configured to compute real driving distance and duration between donor and recipient addresses, falling back cleanly to Haversine coordinates or manual distance when unconfigured.

---

## 11. Security Implementation

- **No Client-Side Credentials:** `GEMINI_API_KEY` and `GOOGLE_MAPS_API_KEY` are accessed exclusively in Next.js server routes (`src/app/api/**`) and excluded from client state/bundles.
- **Zod Input & Output Validation:** Bounded Zod schemas (`.max()` limits on strings and collections) validate API payloads, Gemini JSON outputs, form inputs, and `localStorage` hydration (`storage.ts`).
- **Rate Limiting & Prompt Sanitization:** In-memory fixed-window rate limiting (`429` + `Retry-After`) and control-character/fence stripping (`src/lib/server/security.ts`) protect AI and Maps endpoints.
- **Authoritative Deterministic Transitions:** Model outputs cannot mutate missions, bypass eligibility gates, or confirm deliveries.
- **HTTP Security Headers (`next.config.mjs`):** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and `poweredByHeader: false`.

---

## 12. Testing Methodology & Results

Vitest (`npm test`) executes 35 automated unit, integration, edge-case, and API route tests across:
- `src/tests/rescueloop.test.ts` (14 core engine verification tests)
- `src/tests/business-and-api.test.ts` (21 unit, batch allocation, expiration reconciliation, multi-hop recovery, forecasting accuracy, `localStorage` Zod sanitization, payload-size/rate-limit security, and API route tests)

Run locally:
```bash
npm test
npx tsc --noEmit
npm run lint
npm run build
```

---

## 13. Environment Setup

```bash
cp .env.example .env.local
```

Configure optional server-side Google keys in `.env.local`:
```env
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-2.0-flash
GOOGLE_MAPS_API_KEY=your_google_maps_api_key_here
```

Install and run:
```bash
npm install
npm run dev
```

---

## 14. Deployment Instructions

1. Ensure `.env.local` is not committed (covered by `.gitignore`).
2. Set `GEMINI_API_KEY`, `GEMINI_MODEL` (optional), and `GOOGLE_MAPS_API_KEY` (optional) as server environment variables on your hosting provider (e.g., Vercel or Cloud Run).
3. Build and start:
   ```bash
   npm run build
   npm run start
   ```

---

## 15. Known Limitations & Assumptions

- **Persistence Scope:** Operational state is persisted per-browser in `localStorage` for zero-infrastructure hackathon demonstration; multi-dispatcher shared state would require migrating `storage.ts` / `AppContext.tsx` to a shared database (e.g., Cloud Firestore or PostgreSQL) with authentication.
- **Rate Limiter Scope:** API route rate limiting uses process-local memory (`Map`), which resets on serverless cold starts and is per-instance.
- **Waste Conversion Assumption:** Food waste avoided uses the documented ~`0.45 kg/meal` conversion factor applied strictly to `delivery_confirmed` missions.
- **External API Dependencies:** Live Gemini explanations/briefings and Google Maps driving distances require valid server-side API keys; without keys, the system operates deterministically with explicit attribution.
