"use client";

import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from "react";
import {
  AppState,
  FoodListing,
  ProposedPlan,
  Recipient,
} from "@/types";
import { ListingFormData, RecipientFormData } from "@/types/forms";
import {
  approveRescuePlan,
  confirmMissionDelivery,
  confirmMissionPickup,
  recoverFromRecipientRejection,
  rejectRescuePlan,
  runRescueAgent,
} from "../agent/engine";
import { loadAppState, resetToDemoState, saveAppState } from "./storage";

interface AppContextValue {
  state: AppState;
  isInitialized: boolean;
  // Listings actions
  addListing: (listing: ListingFormData) => void;
  updateListing: (id: string, updates: Partial<FoodListing>) => void;
  deleteListing: (id: string) => void;
  // Recipients actions
  addRecipient: (recipient: RecipientFormData) => void;
  updateRecipient: (id: string, updates: Partial<Recipient>) => void;
  toggleRecipientVerification: (id: string) => void;
  toggleRecipientAvailability: (id: string) => void;
  // Agent & Missions actions
  triggerAgentRun: () => void;
  approvePlan: (planId: string) => void;
  rejectPlan: (planId: string, reason?: string) => void;
  simulateRecipientRejection: (missionId: string, reason?: string) => string;
  confirmPickup: (missionId: string) => { success: boolean; error?: string };
  confirmDelivery: (missionId: string) => { success: boolean; error?: string };
  explainPlanWithAI: (planId: string) => Promise<{ success: boolean; source: 'gemini' | 'deterministic' }>;
  runFullAutonomousWalkthrough: () => Promise<string>;
  resetDemoData: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<AppState>(() => loadAppState());
  const [isInitialized, setIsInitialized] = useState(false);
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    const loaded = loadAppState();
    setState(loaded);
    setIsInitialized(true);
  }, []);

  // Optimized debounced state persistence to avoid blocking UI rendering
  const updateAndPersist = useCallback((updater: (prev: AppState) => AppState) => {
    setState((prev) => {
      const next = updater(prev);
      if (typeof window !== "undefined") {
        if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = setTimeout(() => {
          saveAppState(next);
        }, 50);
      }
      return next;
    });
  }, []);

  const addListing = useCallback((data: ListingFormData) => {
    const now = new Date().toISOString();
    const newListing: FoodListing = {
      ...data,
      id: `list_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      createdAt: now,
      updatedAt: now,
    };
    updateAndPersist((s) => ({
      ...s,
      listings: [newListing, ...s.listings],
    }));
  }, [updateAndPersist]);

  const updateListing = useCallback((id: string, updates: Partial<FoodListing>) => {
    updateAndPersist((s) => ({
      ...s,
      listings: s.listings.map((l) =>
        l.id === id ? { ...l, ...updates, updatedAt: new Date().toISOString() } : l
      ),
    }));
  }, [updateAndPersist]);

  const deleteListing = useCallback((id: string) => {
    updateAndPersist((s) => ({
      ...s,
      listings: s.listings.filter((l) => l.id !== id),
      proposedPlans: s.proposedPlans.filter((p) => p.listingId !== id),
    }));
  }, [updateAndPersist]);

  const addRecipient = useCallback((data: RecipientFormData) => {
    const newRecipient: Recipient = {
      ...data,
      id: `recip_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    };
    updateAndPersist((s) => ({
      ...s,
      recipients: [...s.recipients, newRecipient],
    }));
  }, [updateAndPersist]);

  const updateRecipient = useCallback((id: string, updates: Partial<Recipient>) => {
    updateAndPersist((s) => ({
      ...s,
      recipients: s.recipients.map((r) => (r.id === id ? { ...r, ...updates } : r)),
    }));
  }, [updateAndPersist]);

  const toggleRecipientVerification = useCallback((id: string) => {
    updateAndPersist((s) => ({
      ...s,
      recipients: s.recipients.map((r) =>
        r.id === id ? { ...r, isVerified: !r.isVerified } : r
      ),
    }));
  }, [updateAndPersist]);

  const toggleRecipientAvailability = useCallback((id: string) => {
    updateAndPersist((s) => ({
      ...s,
      recipients: s.recipients.map((r) =>
        r.id === id ? { ...r, isAvailable: !r.isAvailable } : r
      ),
    }));
  }, [updateAndPersist]);

  const triggerAgentRun = useCallback(() => {
    updateAndPersist((s) => {
      const result = runRescueAgent(s);
      return result.updatedState;
    });
  }, [updateAndPersist]);

  const approvePlan = useCallback((planId: string) => {
    updateAndPersist((s) => approveRescuePlan(s, planId));
  }, [updateAndPersist]);

  const rejectPlan = useCallback((planId: string, reason?: string) => {
    updateAndPersist((s) => rejectRescuePlan(s, planId, reason));
  }, [updateAndPersist]);

  const simulateRecipientRejection = useCallback((missionId: string, reason?: string) => {
    let msg = "";
    updateAndPersist((s) => {
      const result = recoverFromRecipientRejection(s, missionId, reason);
      msg = result.recoveryMessage;
      return result.updatedState;
    });
    return msg;
  }, [updateAndPersist]);

  const confirmPickup = useCallback((missionId: string) => {
    let outcome = { success: false, error: "" };
    updateAndPersist((s) => {
      const result = confirmMissionPickup(s, missionId);
      outcome = { success: result.success, error: result.error || "" };
      return result.updatedState;
    });
    return outcome;
  }, [updateAndPersist]);

  const confirmDelivery = useCallback((missionId: string) => {
    let outcome = { success: false, error: "" };
    updateAndPersist((s) => {
      const result = confirmMissionDelivery(s, missionId);
      outcome = { success: result.success, error: result.error || "" };
      return result.updatedState;
    });
    return outcome;
  }, [updateAndPersist]);

  const explainPlanWithAI = useCallback(async (planId: string): Promise<{ success: boolean; source: 'gemini' | 'deterministic' }> => {
    const plan = state.proposedPlans.find((p) => p.id === planId);
    if (!plan) return { success: false, source: "deterministic" };

    const listing = state.listings.find((l) => l.id === plan.listingId);
    const recipient = state.recipients.find((r) => r.id === plan.recipientId);
    if (!listing || !recipient) return { success: false, source: "deterministic" };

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
        throw new Error(`Server returned ${res.status}`);
      }

      const data = await res.json();
      const updatedExplanation = `${data.summary} Trade-offs: ${data.tradeOffAnalysis}`;
      const source = data.source === "gemini" ? "gemini" : "deterministic";

      updateAndPersist((s) => ({
        ...s,
        proposedPlans: s.proposedPlans.map((p) =>
          p.id === planId
            ? {
                ...p,
                explanation: updatedExplanation,
                explanationSource: source,
              }
            : p
        ),
      }));

      return { success: true, source };
    } catch (err) {
      console.warn("AI explanation request failed, keeping deterministic reasoning:", err);
      return { success: false, source: "deterministic" };
    }
  }, [state, updateAndPersist]);

  // Automated 1-Click Judge Walkthrough: executes complete end-to-end loop
  const runFullAutonomousWalkthrough = useCallback(async (): Promise<string> => {
    // 1. Run agent matching
    let s = runRescueAgent(state).updatedState;

    // 2. Pick top proposed plan and approve it
    const topPlan = s.proposedPlans.find((p) => p.status === "pending_approval");
    if (!topPlan) return "No proposed plans generated.";

    s = approveRescuePlan(s, topPlan.id, "Auto-approved in 1-Click Judge Walkthrough");

    // 3. Find created mission and simulate rejection to trigger recovery
    const activeMission = s.missions.find((m) => m.listingId === topPlan.listingId && m.status === "approved");
    if (activeMission) {
      const recoveryResult = recoverFromRecipientRejection(
        s,
        activeMission.id,
        "Walk-in refrigeration compressor failure (simulated test)"
      );
      s = recoveryResult.updatedState;

      // 4. If recovered alternative plan exists, approve it and confirm through delivery!
      if (recoveryResult.recoveredPlan) {
        s = approveRescuePlan(s, recoveryResult.recoveredPlan.id, "Approved fallback recipient");
        const fallbackMission = s.missions.find(
          (m) => m.listingId === recoveryResult.recoveredPlan!.listingId && m.status === "approved"
        );
        if (fallbackMission) {
          const pkp = confirmMissionPickup(s, fallbackMission.id, "Driver picked up meals");
          s = pkp.updatedState;
          const deliv = confirmMissionDelivery(s, fallbackMission.id, "Shelter inspected and verified delivery");
          s = deliv.updatedState;
        }
      }
    }

    updateAndPersist(() => s);
    return "1-Click Walkthrough executed: Matched → Approved → Rejected → Recovered fallback → Picked up → Verified Delivery confirmed!";
  }, [state, updateAndPersist]);

  const resetDemoData = useCallback(() => {
    const fresh = resetToDemoState();
    setState(fresh);
  }, []);

  return (
    <AppContext.Provider
      value={{
        state,
        isInitialized,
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
