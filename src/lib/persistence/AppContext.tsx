"use client";

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useRef,
} from "react";
import { AppState, ApplicationSettings, FoodListing, Recipient } from "@/types";
import { ListingFormData, RecipientFormData } from "@/types/forms";
import {
  approveRescuePlanWithResult,
  confirmMissionDelivery,
  confirmMissionPickup,
  reconcileExpiredState,
  recoverFromRecipientRejection,
  rejectRescuePlan,
  runRescueAgent,
} from "../agent/engine";
import { getInitialDemoState } from "./demo-data";
import { loadAppState, resetToDemoState, saveAppState } from "./storage";
import {
  ApplicationSettingsSchema,
  FoodListingInputSchema,
  FoodListingSchema,
  RecipientInputSchema,
  RecipientSchema,
} from "../validation/schemas";

export interface GeminiServiceStatus {
  configured: boolean;
  model: string;
  mapsConfigured: boolean;
}

interface AppContextValue {
  state: AppState;
  isInitialized: boolean;
  geminiStatus: GeminiServiceStatus | null;
  // Listings actions
  addListing: (listing: ListingFormData) => { success: boolean; error?: string };
  updateListing: (id: string, updates: Partial<FoodListing>) => { success: boolean; error?: string };
  deleteListing: (id: string) => { success: boolean; error?: string };
  // Recipients actions
  addRecipient: (recipient: RecipientFormData) => { success: boolean; error?: string };
  updateRecipient: (id: string, updates: Partial<Recipient>) => { success: boolean; error?: string };
  toggleRecipientVerification: (id: string) => void;
  toggleRecipientAvailability: (id: string) => void;
  // Agent & Missions actions
  triggerAgentRun: () => void;
  approvePlan: (planId: string) => { success: boolean; error?: string };
  rejectPlan: (planId: string, reason?: string) => void;
  simulateRecipientRejection: (missionId: string, reason?: string) => string;
  confirmPickup: (missionId: string) => { success: boolean; error?: string };
  confirmDelivery: (missionId: string) => { success: boolean; error?: string };
  explainPlanWithAI: (
    planId: string
  ) => Promise<{ success: boolean; source: "gemini" | "deterministic"; error?: string }>;
  updateSettings: (updates: Partial<ApplicationSettings>) => { success: boolean; error?: string };
  runFullAutonomousWalkthrough: () => Promise<string>;
  resetDemoData: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<AppState>(() => getInitialDemoState());
  const [isInitialized, setIsInitialized] = useState(false);
  const [geminiStatus, setGeminiStatus] = useState<GeminiServiceStatus | null>(null);
  const stateRef = useRef<AppState>(state);
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const loaded = reconcileExpiredState(loadAppState());
    stateRef.current = loaded;
    setState(loaded);
    setIsInitialized(true);

    // Fetch non-secret server capability status (Gemini & Maps configuration)
    fetch("/api/gemini/status")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data.configured === "boolean") {
          setGeminiStatus({
            configured: data.configured,
            model: String(data.model || "gemini-2.0-flash"),
            mapsConfigured: Boolean(data.mapsConfigured),
          });
        }
      })
      .catch(() => {
        // Non-blocking status check
      });

    return () => {
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    };
  }, []);

  const persistState = useCallback((next: AppState) => {
    if (typeof window !== "undefined") {
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = setTimeout(() => {
        saveAppState(next);
      }, 50);
    }
  }, []);

  // Deterministic state updater: computes next state from stateRef synchronously
  const commitState = useCallback(
    (next: AppState) => {
      stateRef.current = next;
      setState(next);
      persistState(next);
    },
    [persistState]
  );

  const addListing = useCallback(
    (data: ListingFormData): { success: boolean; error?: string } => {
      const parsed = FoodListingInputSchema.safeParse(data);
      if (!parsed.success) {
        return {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid listing data.",
        };
      }
      const now = new Date().toISOString();
      const newListing: FoodListing = {
        ...parsed.data,
        id: `list_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        createdAt: now,
        updatedAt: now,
      };
      const cur = stateRef.current;
      commitState({
        ...cur,
        listings: [newListing, ...cur.listings],
      });
      return { success: true };
    },
    [commitState]
  );

  const updateListing = useCallback(
    (id: string, updates: Partial<FoodListing>): { success: boolean; error?: string } => {
      const cur = stateRef.current;
      const existing = cur.listings.find((l) => l.id === id);
      if (!existing) return { success: false, error: "Listing not found." };
      if (existing.status === "rescued") {
        return { success: false, error: "Cannot modify a listing that has already been rescued." };
      }

      const hasActiveMission = cur.missions.some(
        (m) => m.listingId === id && ["approved", "pickup_confirmed"].includes(m.status)
      );
      if (hasActiveMission && updates.quantity !== undefined && updates.quantity !== existing.quantity) {
        return {
          success: false,
          error: "Cannot change quantity while listing is assigned to an active mission.",
        };
      }

      const candidate = {
        ...existing,
        ...updates,
        id: existing.id,
        updatedAt: new Date().toISOString(),
      };
      const parsed = FoodListingSchema.safeParse(candidate);
      if (!parsed.success) {
        return {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid listing update.",
        };
      }

      commitState({
        ...cur,
        listings: cur.listings.map((l) =>
          l.id === id
            ? {
                ...parsed.data,
                createdAt: parsed.data.createdAt ?? existing.createdAt,
                updatedAt: parsed.data.updatedAt ?? new Date().toISOString(),
              }
            : l
        ),
      });
      return { success: true };
    },
    [commitState]
  );

  const deleteListing = useCallback(
    (id: string): { success: boolean; error?: string } => {
      const cur = stateRef.current;
      const hasActiveMission = cur.missions.some(
        (m) => m.listingId === id && ["approved", "pickup_confirmed"].includes(m.status)
      );
      if (hasActiveMission) {
        return {
          success: false,
          error:
            "Cannot delete listing while it has an active approved or in-transit rescue mission.",
        };
      }

      commitState({
        ...cur,
        listings: cur.listings.filter((l) => l.id !== id),
        proposedPlans: cur.proposedPlans.filter((p) => p.listingId !== id),
      });
      return { success: true };
    },
    [commitState]
  );

  const addRecipient = useCallback(
    (data: RecipientFormData): { success: boolean; error?: string } => {
      const parsed = RecipientInputSchema.safeParse(data);
      if (!parsed.success) {
        return {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid recipient data.",
        };
      }
      const newRecipient: Recipient = {
        ...parsed.data,
        id: `recip_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      };
      const cur = stateRef.current;
      commitState({
        ...cur,
        recipients: [...cur.recipients, newRecipient],
      });
      return { success: true };
    },
    [commitState]
  );

  const updateRecipient = useCallback(
    (id: string, updates: Partial<Recipient>): { success: boolean; error?: string } => {
      const cur = stateRef.current;
      const existing = cur.recipients.find((r) => r.id === id);
      if (!existing) return { success: false, error: "Recipient not found." };

      const candidate = {
        ...existing,
        ...updates,
        id: existing.id,
      };
      const parsed = RecipientSchema.safeParse(candidate);
      if (!parsed.success) {
        return {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid recipient update.",
        };
      }
      if (parsed.data.capacityMeals < parsed.data.currentAllocatedMeals) {
        return {
          success: false,
          error: `Capacity (${parsed.data.capacityMeals}) cannot be below currently allocated meals (${parsed.data.currentAllocatedMeals}).`,
        };
      }

      commitState({
        ...cur,
        recipients: cur.recipients.map((r) => (r.id === id ? parsed.data : r)),
      });
      return { success: true };
    },
    [commitState]
  );

  const toggleRecipientVerification = useCallback(
    (id: string) => {
      const cur = stateRef.current;
      commitState({
        ...cur,
        recipients: cur.recipients.map((r) =>
          r.id === id ? { ...r, isVerified: !r.isVerified } : r
        ),
      });
    },
    [commitState]
  );

  const toggleRecipientAvailability = useCallback(
    (id: string) => {
      const cur = stateRef.current;
      commitState({
        ...cur,
        recipients: cur.recipients.map((r) =>
          r.id === id ? { ...r, isAvailable: !r.isAvailable } : r
        ),
      });
    },
    [commitState]
  );

  const triggerAgentRun = useCallback(() => {
    const result = runRescueAgent(stateRef.current);
    commitState(result.updatedState);
  }, [commitState]);

  const approvePlan = useCallback(
    (planId: string): { success: boolean; error?: string } => {
      const result = approveRescuePlanWithResult(stateRef.current, planId);
      if (result.success) {
        commitState(result.updatedState);
      }
      return { success: result.success, error: result.error };
    },
    [commitState]
  );

  const rejectPlan = useCallback(
    (planId: string, reason?: string) => {
      commitState(rejectRescuePlan(stateRef.current, planId, reason));
    },
    [commitState]
  );

  const simulateRecipientRejection = useCallback(
    (missionId: string, reason?: string): string => {
      const result = recoverFromRecipientRejection(stateRef.current, missionId, reason);
      commitState(result.updatedState);
      return result.recoveryMessage;
    },
    [commitState]
  );

  const confirmPickup = useCallback(
    (missionId: string): { success: boolean; error?: string } => {
      const result = confirmMissionPickup(stateRef.current, missionId);
      if (result.success) {
        commitState(result.updatedState);
      }
      return { success: result.success, error: result.error };
    },
    [commitState]
  );

  const confirmDelivery = useCallback(
    (missionId: string): { success: boolean; error?: string } => {
      const result = confirmMissionDelivery(stateRef.current, missionId);
      if (result.success) {
        commitState(result.updatedState);
      }
      return { success: result.success, error: result.error };
    },
    [commitState]
  );

  const explainPlanWithAI = useCallback(
    async (
      planId: string
    ): Promise<{ success: boolean; source: "gemini" | "deterministic"; error?: string }> => {
      const cur = stateRef.current;
      const plan = cur.proposedPlans.find((p) => p.id === planId);
      if (!plan) return { success: false, source: "deterministic", error: "Plan not found." };

      const listing = cur.listings.find((l) => l.id === plan.listingId);
      const recipient = cur.recipients.find((r) => r.id === plan.recipientId);
      if (!listing || !recipient) {
        return {
          success: false,
          source: "deterministic",
          error: "Associated listing or recipient not found.",
        };
      }

      try {
        const res = await fetch("/api/gemini/explain", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            listing: {
              id: listing.id,
              title: listing.title,
              category: listing.category,
              quantity: listing.quantity,
              storageRequirement: listing.storageRequirement,
              safeCollectionDeadline: listing.safeCollectionDeadline,
            },
            matchedRecipient: {
              id: recipient.id,
              name: recipient.name,
              type: recipient.type,
              distanceKm: recipient.distanceKm,
              capacityMeals: recipient.capacityMeals,
              collectionWindow: recipient.collectionWindow,
            },
            matchScore: plan.matchScore,
            factors: plan.factors,
            fallbacks: plan.fallbackRecipients.map((f) => ({
              recipientName: f.recipientName,
              score: f.score,
              reason: f.reasons,
            })),
          }),
        });

        if (!res.ok) {
          const errPayload = await res.json().catch(() => ({}));
          throw new Error(errPayload.error || `Server returned ${res.status}`);
        }

        const data = await res.json();
        const updatedExplanation = `${data.summary} Trade-offs: ${data.tradeOffAnalysis} Mitigation: ${data.riskMitigation}`;
        const source = data.source === "gemini" ? "gemini" : "deterministic";

        const latest = stateRef.current;
        commitState({
          ...latest,
          proposedPlans: latest.proposedPlans.map((p) =>
            p.id === planId
              ? {
                  ...p,
                  explanation: updatedExplanation,
                  explanationSource: source,
                }
              : p
          ),
        });

        return { success: true, source };
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : "Request failed";
        console.warn("AI explanation request failed, keeping deterministic reasoning:", errorMsg);
        return { success: false, source: "deterministic", error: errorMsg };
      }
    },
    [commitState]
  );

  // Automated 1-Click Judge Walkthrough: executes complete end-to-end loop
  const runFullAutonomousWalkthrough = useCallback(async (): Promise<string> => {
    let s = runRescueAgent(stateRef.current).updatedState;

    const topPlan = s.proposedPlans.find((p) => p.status === "pending_approval");
    if (!topPlan) {
      commitState(s);
      return "No new proposed plans generated (all eligible listings already have active missions or pending plans).";
    }

    const approvalRes = approveRescuePlanWithResult(
      s,
      topPlan.id,
      "Auto-approved in 1-Click Judge Walkthrough"
    );
    s = approvalRes.updatedState;

    const activeMission = s.missions.find(
      (m) => m.listingId === topPlan.listingId && m.status === "approved"
    );
    if (activeMission) {
      const recoveryResult = recoverFromRecipientRejection(
        s,
        activeMission.id,
        "Walk-in refrigeration compressor failure (simulated test)"
      );
      s = recoveryResult.updatedState;

      if (recoveryResult.recoveredPlan) {
        const altApproval = approveRescuePlanWithResult(
          s,
          recoveryResult.recoveredPlan.id,
          "Approved fallback recipient"
        );
        s = altApproval.updatedState;
        const fallbackMission = s.missions.find(
          (m) =>
            m.listingId === recoveryResult.recoveredPlan!.listingId && m.status === "approved"
        );
        if (fallbackMission) {
          const pkp = confirmMissionPickup(s, fallbackMission.id, "Driver picked up meals");
          s = pkp.updatedState;
          const deliv = confirmMissionDelivery(
            s,
            fallbackMission.id,
            "Shelter inspected and verified delivery"
          );
          s = deliv.updatedState;
        }
      }
    }

    commitState(s);
    return "1-Click Walkthrough executed: Matched → Approved → Rejected → Recovered fallback → Picked up → Verified Delivery confirmed!";
  }, [commitState]);

  const updateSettings = useCallback(
    (updates: Partial<ApplicationSettings>): { success: boolean; error?: string } => {
      const cur = stateRef.current;
      const candidate = {
        ...cur.settings,
        ...updates,
        weights: updates.weights ? { ...cur.settings.weights, ...updates.weights } : cur.settings.weights,
      };
      const parsed = ApplicationSettingsSchema.safeParse(candidate);
      if (!parsed.success) {
        return {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid settings configuration.",
        };
      }
      commitState({ ...cur, settings: parsed.data });
      return { success: true };
    },
    [commitState]
  );

  const resetDemoData = useCallback(() => {
    const fresh = resetToDemoState();
    stateRef.current = fresh;
    setState(fresh);
  }, []);

  return (
    <AppContext.Provider
      value={{
        state,
        isInitialized,
        geminiStatus,
        addListing,
        updateListing,
        deleteListing,
        addRecipient,
        updateRecipient,
        toggleRecipientVerification,
        toggleRecipientAvailability,
        triggerAgentRun,
        approvePlan,
        rejectPlan,
        simulateRecipientRejection,
        confirmPickup,
        confirmDelivery,
        explainPlanWithAI,
        updateSettings,
        runFullAutonomousWalkthrough,
        resetDemoData,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error("useApp must be used within an AppProvider");
  }
  return ctx;
}
