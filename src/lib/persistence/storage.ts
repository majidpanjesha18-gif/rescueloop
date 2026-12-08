import { AppState } from "@/types";
import { getInitialDemoState } from "./demo-data";
import {
  AgentRunSchema,
  AgentTraceEventSchema,
  ApplicationSettingsSchema,
  FoodListingSchema,
  HistoricalSalesRecordSchema,
  ProposedPlanSchema,
  RecipientSchema,
  RescueMissionSchema,
} from "../validation/schemas";

const STORAGE_KEY = "rescueloop_app_state_v1";

/**
 * Loads the current application state from localStorage safely.
 * Validates all persisted collections against Zod schemas and falls back safely if corrupt.
 */
export function loadAppState(): AppState {
  if (typeof window === "undefined") {
    return getInitialDemoState();
  }

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const initial = getInitialDemoState();
      saveAppState(initial);
      return initial;
    }

    const parsed = JSON.parse(raw) as Partial<AppState>;
    // Validate minimal structure
    if (
      !Array.isArray(parsed.listings) ||
      !Array.isArray(parsed.recipients) ||
      !Array.isArray(parsed.missions)
    ) {
      console.warn("Corrupt stored state found. Re-initializing demo state.");
      const fallback = getInitialDemoState();
      saveAppState(fallback);
      return fallback;
    }

    const defaults = getInitialDemoState();
    const fallbackTimestamp = new Date().toISOString();

    const validListings = parsed.listings
      .map((item) => FoodListingSchema.safeParse(item))
      .filter((r) => r.success)
      .map((r) => ({
        ...r.data,
        createdAt: r.data.createdAt ?? fallbackTimestamp,
        updatedAt: r.data.updatedAt ?? fallbackTimestamp,
      }));

    const validRecipients = parsed.recipients
      .map((item) => RecipientSchema.safeParse(item))
      .filter((r) => r.success)
      .map((r) => r.data);

    const validMissions = parsed.missions
      .map((item) => RescueMissionSchema.safeParse(item))
      .filter((r) => r.success)
      .map((r) => r.data);

    const validSalesHistory = Array.isArray(parsed.salesHistory)
      ? parsed.salesHistory
          .map((item) => HistoricalSalesRecordSchema.safeParse(item))
          .filter((r) => r.success)
          .map((r) => r.data)
      : defaults.salesHistory;

    const validProposedPlans = Array.isArray(parsed.proposedPlans)
      ? parsed.proposedPlans
          .map((item) => ProposedPlanSchema.safeParse(item))
          .filter((r) => r.success)
          .map((r) => r.data)
      : [];

    const validAgentRuns = Array.isArray(parsed.agentRuns)
      ? parsed.agentRuns
          .map((item) => AgentRunSchema.safeParse(item))
          .filter((r) => r.success)
          .map((r) => r.data)
      : [];

    const validTraceEvents = Array.isArray(parsed.traceEvents)
      ? parsed.traceEvents
          .map((item) => AgentTraceEventSchema.safeParse(item))
          .filter((r) => r.success)
          .map((r) => r.data)
      : [];

    const validSettingsResult = ApplicationSettingsSchema.safeParse(parsed.settings);
    const settings = validSettingsResult.success
      ? validSettingsResult.data
      : defaults.settings;

    return {
      listings: validListings,
      recipients: validRecipients,
      salesHistory: validSalesHistory,
      missions: validMissions,
      proposedPlans: validProposedPlans,
      agentRuns: validAgentRuns,
      traceEvents: validTraceEvents,
      settings,
    };
  } catch (err) {
    console.error("Failed to load state from localStorage:", err);
    const fallback = getInitialDemoState();
    saveAppState(fallback);
    return fallback;
  }
}

/**
 * Saves state to localStorage safely.
 */
export function saveAppState(state: AppState): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.error("Failed to persist app state:", err);
  }
}

/**
 * Explicit reset demo data action with fresh seed data.
 */
export function resetToDemoState(): AppState {
  const fresh = getInitialDemoState();
  saveAppState(fresh);
  return fresh;
}
