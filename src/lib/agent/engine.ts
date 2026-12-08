import {
  AgentRun,
  AgentTraceEvent,
  AppState,
  MissionHistoryEvent,
  ProposedPlan,
  RescueMission,
} from "@/types";
import { estimateSurplus } from "../forecasting/engine";
import { checkRecipientEligibility } from "../matching/eligibility";
import { rankRecipientsForListing } from "../matching/scoring";
import { transitionMissionState } from "../missions/lifecycle";

export const MAX_RECOVERY_ATTEMPTS = 3;

export interface AgentRunResult {
  updatedState: AppState;
  newPlans: ProposedPlan[];
  runReport: AgentRun;
}

export interface PlanApprovalResult {
  updatedState: AppState;
  success: boolean;
  error?: string;
}

let uniqueCounter = 0;
function makeId(prefix: string): string {
  uniqueCounter = (uniqueCounter + 1) % 100000;
  return `${prefix}_${Date.now()}_${uniqueCounter}_${Math.random().toString(36).substring(2, 6)}`;
}

/**
 * Reconciles expired food listings, pending plans, and uncollected missions against currentSimulatedTime.
 * Releases allocated recipient capacity for expired approved missions and logs audit events.
 */
export function reconcileExpiredState(
  state: AppState,
  currentSimulatedTime: Date = new Date()
): AppState {
  const nowMs = currentSimulatedTime.getTime();
  const nowIso = currentSimulatedTime.toISOString();

  let changed = false;
  const releasedMealsByRecipient = new Map<string, number>();
  const expirationTraces: AgentTraceEvent[] = [];

  const updatedMissions = state.missions.map((m) => {
    if (["proposed", "approved", "pickup_confirmed"].includes(m.status)) {
      const dlMs = new Date(m.pickupDeadline).getTime();
      if (!Number.isNaN(dlMs) && dlMs <= nowMs) {
        const res = transitionMissionState(
          m,
          "expired",
          "Pickup deadline elapsed before collection",
          "system"
        );
        if (res.success && res.updatedMission) {
          changed = true;
          if (m.status === "approved" || m.status === "pickup_confirmed") {
            releasedMealsByRecipient.set(
              m.recipientId,
              (releasedMealsByRecipient.get(m.recipientId) || 0) + m.mealQuantity
            );
          }
          expirationTraces.push({
            id: makeId("evt"),
            timestamp: nowIso,
            type: "RUN_FAILED",
            message: `Mission ${m.id} expired after pickup deadline passed.`,
            details: { missionId: m.id, listingId: m.listingId, recipientId: m.recipientId },
          });
          return res.updatedMission;
        }
      }
    }
    return m;
  });

  const expiredListingIds = new Set<string>();
  const updatedListings = state.listings.map((l) => {
    if (l.status === "available") {
      const dlMs = new Date(l.safeCollectionDeadline).getTime();
      if (!Number.isNaN(dlMs) && dlMs <= nowMs) {
        changed = true;
        expiredListingIds.add(l.id);
        return { ...l, status: "expired" as const, updatedAt: nowIso };
      }
    }
    return l;
  });

  const updatedPlans = state.proposedPlans.map((p) => {
    if (p.status === "pending_approval") {
      const dlMs = new Date(p.deadline).getTime();
      if (expiredListingIds.has(p.listingId) || (!Number.isNaN(dlMs) && dlMs <= nowMs)) {
        changed = true;
        return { ...p, status: "rejected" as const };
      }
    }
    return p;
  });

  if (!changed) return state;

  const updatedRecipients =
    releasedMealsByRecipient.size > 0
      ? state.recipients.map((r) => {
          const release = releasedMealsByRecipient.get(r.id) || 0;
          return release > 0
            ? { ...r, currentAllocatedMeals: Math.max(0, r.currentAllocatedMeals - release) }
            : r;
        })
      : state.recipients;

  return {
    ...state,
    listings: updatedListings,
    recipients: updatedRecipients,
    missions: updatedMissions,
    proposedPlans: updatedPlans,
    traceEvents: [...expirationTraces, ...state.traceEvents],
  };
}

/**
 * Runs the AI rescue coordination agent on all available surplus listings.
 * Analyzes demand, filters eligibility, computes rankings, generates proposed plans,
 * and records the execution trace.
 *
 * Time Complexity: O(L * (R log R)) where L = available listings, R = recipients.
 * Space Complexity: O(L + R + T)
 */
export function runRescueAgent(
  rawState: AppState,
  currentSimulatedTime: Date = new Date()
): AgentRunResult {
  const currentState = reconcileExpiredState(rawState, currentSimulatedTime);
  const runId = makeId("run");
  const runStartTime = currentSimulatedTime.toISOString();
  const traceEvents: AgentTraceEvent[] = [];

  const addEvent = (
    type: AgentTraceEvent["type"],
    message: string,
    details: Record<string, unknown> = {}
  ) => {
    traceEvents.push({
      id: makeId("evt"),
      timestamp: currentSimulatedTime.toISOString(),
      type,
      message,
      details,
    });
  };

  addEvent("RUN_STARTED", "RescueLoop Agent run initiated.", { runId });

  // 1. Identify listings that require rescue
  // Exclude listings already reserved, rescued, or expired, or already part of active missions/pending plans
  const activeMissionListingIds = new Set(
    currentState.missions
      .filter((m) => ["proposed", "approved", "pickup_confirmed"].includes(m.status))
      .map((m) => m.listingId)
  );

  const pendingPlanListingIds = new Set(
    currentState.proposedPlans
      .filter((p) => p.status === "pending_approval")
      .map((p) => p.listingId)
  );

  const eligibleListings = currentState.listings.filter((l) => {
    if (l.status !== "available") return false;
    if (activeMissionListingIds.has(l.id)) return false;
    if (pendingPlanListingIds.has(l.id)) return false;
    const deadline = new Date(l.safeCollectionDeadline);
    return !isNaN(deadline.getTime()) && deadline.getTime() > currentSimulatedTime.getTime();
  });

  addEvent(
    "LISTINGS_ANALYZED",
    `Analyzed ${currentState.listings.length} total listings. Found ${eligibleListings.length} available for rescue.`,
    {
      totalListings: currentState.listings.length,
      availableForRescue: eligibleListings.length,
    }
  );

  // 2. Track tentative batch allocations across existing pending plans and this run
  // so concurrent proposed plans distribute safely within recipient intake limits.
  const tentativeAllocatedMeals = new Map<string, number>();
  for (const plan of currentState.proposedPlans) {
    if (plan.status === "pending_approval") {
      tentativeAllocatedMeals.set(
        plan.recipientId,
        (tentativeAllocatedMeals.get(plan.recipientId) || 0) + plan.mealQuantity
      );
    }
  }

  let totalSurplusEstimated = 0;
  const newPlans: ProposedPlan[] = [];
  const minLeadMinutes = currentState.settings.minCollectionLeadMinutes ?? 0;

  for (const listing of eligibleListings) {
    const forecast = estimateSurplus(
      listing.category,
      listing.quantity,
      currentState.salesHistory,
      currentSimulatedTime.getDay()
    );
    totalSurplusEstimated += forecast.estimatedSurplusMeals;

    addEvent(
      "SURPLUS_ESTIMATED",
      `Surplus estimated for listing "${listing.title}": ${forecast.estimatedSurplusMeals} meals (baseline: ${
        forecast.isBaselineFallback ? "yes" : "no"
      }).`,
      { listingId: listing.id, category: listing.category, forecast }
    );

    const projectedRecipients = currentState.recipients.map((r) => ({
      ...r,
      currentAllocatedMeals:
        r.currentAllocatedMeals + (tentativeAllocatedMeals.get(r.id) || 0),
    }));

    const { eligibleMatches, ineligibleMatches } = rankRecipientsForListing(
      listing,
      projectedRecipients,
      currentState.settings.weights,
      currentSimulatedTime,
      minLeadMinutes
    );

    addEvent(
      "RECIPIENTS_FILTERED",
      `Recipient filtering for "${listing.title}": ${eligibleMatches.length} eligible, ${ineligibleMatches.length} ineligible.`,
      {
        listingId: listing.id,
        eligibleCount: eligibleMatches.length,
        ineligibleCount: ineligibleMatches.length,
        ineligibleReasons: ineligibleMatches.map((m) => ({
          name: m.recipientName,
          reasons: m.rejectionReasons,
        })),
      }
    );

    if (eligibleMatches.length > 0) {
      const topMatch = eligibleMatches[0];
      const fallbackMatches = eligibleMatches.slice(1, 4).map((m) => ({
        recipientId: m.recipientId,
        recipientName: m.recipientName,
        score: m.totalScore,
        reasons: m.reasoning,
      }));

      addEvent(
        "MATCHES_RANKED",
        `Top match for "${listing.title}": ${topMatch.recipientName} (Score: ${topMatch.totalScore}/100).`,
        {
          listingId: listing.id,
          topRecipient: topMatch.recipientName,
          topScore: topMatch.totalScore,
          fallbacksCount: fallbackMatches.length,
        }
      );

      const plan: ProposedPlan = {
        id: makeId(`plan_${listing.id}`),
        listingId: listing.id,
        listingTitle: listing.title,
        recipientId: topMatch.recipientId,
        recipientName: topMatch.recipientName,
        mealQuantity: listing.quantity,
        deadline: listing.safeCollectionDeadline,
        matchScore: topMatch.totalScore,
        factors: topMatch.factors,
        explanation: topMatch.reasoning,
        explanationSource: "deterministic",
        fallbackRecipients: fallbackMatches,
        status: "pending_approval",
        createdAt: currentSimulatedTime.toISOString(),
      };

      newPlans.push(plan);
      tentativeAllocatedMeals.set(
        topMatch.recipientId,
        (tentativeAllocatedMeals.get(topMatch.recipientId) || 0) + listing.quantity
      );

      addEvent(
        "PLAN_PROPOSED",
        `Proposed rescue plan created for "${listing.title}" → ${topMatch.recipientName}. Awaiting human approval.`,
        { planId: plan.id, listingId: listing.id, recipientId: topMatch.recipientId }
      );
    } else {
      addEvent(
        "MATCHES_RANKED",
        `No eligible recipients found for "${listing.title}". Listing remains flagged for manual review.`,
        { listingId: listing.id }
      );
    }
  }

  addEvent(
    "RUN_COMPLETED",
    `Rescue agent run completed. ${newPlans.length} rescue plan(s) proposed across ${eligibleListings.length} listings.`,
    { proposedPlansCount: newPlans.length }
  );

  const runReport: AgentRun = {
    id: runId,
    timestamp: runStartTime,
    status: "completed",
    listingsAnalyzed: eligibleListings.length,
    surplusEstimated: totalSurplusEstimated,
    plansProposed: newPlans.length,
    events: traceEvents,
    summary: `Analyzed ${eligibleListings.length} listings; proposed ${newPlans.length} rescue missions.`,
  };

  const updatedState: AppState = {
    ...currentState,
    proposedPlans: [...currentState.proposedPlans, ...newPlans],
    agentRuns: [runReport, ...currentState.agentRuns],
    traceEvents: [...traceEvents, ...currentState.traceEvents],
  };

  return {
    updatedState,
    newPlans,
    runReport,
  };
}

/**
 * Approves a proposed rescue plan with strict validation and returns detailed outcome.
 */
export function approveRescuePlanWithResult(
  state: AppState,
  planId: string,
  userNotes: string = "Approved by coordinator",
  currentSimulatedTime: Date = new Date()
): PlanApprovalResult {
  const planIndex = state.proposedPlans.findIndex((p) => p.id === planId);
  if (planIndex === -1) {
    return { updatedState: state, success: false, error: "Proposed plan not found." };
  }

  const plan = state.proposedPlans[planIndex];
  if (plan.status !== "pending_approval") {
    return {
      updatedState: state,
      success: false,
      error: `Plan '${plan.id}' is already in '${plan.status}' state and cannot be re-approved.`,
    };
  }

  const listingMap = new Map(state.listings.map((l) => [l.id, l]));
  const recipientMap = new Map(state.recipients.map((r) => [r.id, r]));

  const listing = listingMap.get(plan.listingId);
  const recipient = recipientMap.get(plan.recipientId);

  if (!listing || !recipient) {
    return {
      updatedState: state,
      success: false,
      error: "Associated food listing or recipient organization no longer exists.",
    };
  }

  // Prevent double allocation: check if already actively allocated
  const isAlreadyAllocated = state.missions.some(
    (m) => m.listingId === plan.listingId && ["approved", "pickup_confirmed"].includes(m.status)
  );
  if (isAlreadyAllocated) {
    return {
      updatedState: state,
      success: false,
      error: "Listing is already allocated to an active rescue mission.",
    };
  }

  // Re-verify deterministic safety & capacity constraints at approval time
  const eligibility = checkRecipientEligibility(
    listing,
    recipient,
    currentSimulatedTime,
    state.settings.minCollectionLeadMinutes ?? 0
  );
  if (!eligibility.isEligible) {
    return {
      updatedState: state,
      success: false,
      error: `Approval blocked by safety/capacity check: ${eligibility.rejectionReasons[0]}`,
    };
  }

  const now = currentSimulatedTime.toISOString();
  const missionId = makeId(`msn_${listing.id.substring(0, 5)}`);
  const initialHistoryEvent: MissionHistoryEvent = {
    id: makeId("hist"),
    timestamp: now,
    fromStatus: "proposed",
    toStatus: "approved",
    note: userNotes,
    actor: "user",
  };

  const newMission: RescueMission = {
    id: missionId,
    listingId: plan.listingId,
    recipientId: plan.recipientId,
    mealQuantity: plan.mealQuantity,
    pickupDeadline: plan.deadline,
    status: "approved",
    matchScore: plan.matchScore,
    recoveryAttemptCount: 0,
    history: [initialHistoryEvent],
    createdAt: now,
    updatedAt: now,
  };

  const updatedListings = state.listings.map((l) =>
    l.id === listing.id ? { ...l, status: "reserved" as const, updatedAt: now } : l
  );

  const updatedRecipients = state.recipients.map((r) =>
    r.id === recipient.id
      ? { ...r, currentAllocatedMeals: r.currentAllocatedMeals + plan.mealQuantity }
      : r
  );

  // Mark target plan approved and supersede any stale pending plans for the same listing
  const updatedPlans = state.proposedPlans.map((p, idx) => {
    if (idx === planIndex) return { ...p, status: "approved" as const };
    if (p.listingId === plan.listingId && p.status === "pending_approval") {
      return { ...p, status: "rejected" as const };
    }
    return p;
  });

  const approvalTraceEvent: AgentTraceEvent = {
    id: makeId("evt"),
    timestamp: now,
    type: "PLAN_APPROVED",
    message: `Plan ${plan.id} approved for listing "${plan.listingTitle}" assigned to ${plan.recipientName}.`,
    details: { missionId, planId, listingId: plan.listingId, recipientId: plan.recipientId },
  };

  return {
    updatedState: {
      ...state,
      listings: updatedListings,
      recipients: updatedRecipients,
      proposedPlans: updatedPlans,
      missions: [newMission, ...state.missions],
      traceEvents: [approvalTraceEvent, ...state.traceEvents],
    },
    success: true,
  };
}

/**
 * Approves a proposed rescue plan using O(1) indexed lookups.
 */
export function approveRescuePlan(
  state: AppState,
  planId: string,
  userNotes: string = "Approved by coordinator",
  currentSimulatedTime: Date = new Date()
): AppState {
  return approveRescuePlanWithResult(state, planId, userNotes, currentSimulatedTime).updatedState;
}

/**
 * Rejects a proposed rescue plan.
 */
export function rejectRescuePlan(
  state: AppState,
  planId: string,
  reason: string = "Declined by dispatcher",
  currentSimulatedTime: Date = new Date()
): AppState {
  const plan = state.proposedPlans.find((p) => p.id === planId);
  if (!plan || plan.status !== "pending_approval") return state;

  const now = currentSimulatedTime.toISOString();
  const updatedPlans = state.proposedPlans.map((p) =>
    p.id === planId ? { ...p, status: "rejected" as const } : p
  );

  const traceEvent: AgentTraceEvent = {
    id: makeId("evt"),
    timestamp: now,
    type: "RUN_COMPLETED",
    message: `Proposed plan ${planId} for "${plan.listingTitle}" was rejected: ${reason}`,
    details: { planId, reason },
  };

  return {
    ...state,
    proposedPlans: updatedPlans,
    traceEvents: [traceEvent, ...state.traceEvents],
  };
}

/**
 * End-to-End Failure Recovery scenario:
 * 1. Validates mission can transition to 'rejected' and hasn't exceeded max recovery attempts.
 * 2. Preserves complete chronological state transitions: approved/pickup_confirmed -> rejected -> needs_reassignment.
 * 3. Releases the recipient's allocated capacity and updates their rejection count.
 * 4. Excludes ALL previously rejected/reassigned recipients for this listing (prevents loops).
 * 5. Agent triggers recovery to re-evaluate remaining eligible recipients for the listing.
 * 6. If a viable fallback exists, proposes a new alternative plan.
 */
export function recoverFromRecipientRejection(
  state: AppState,
  missionId: string,
  rejectionReason: string = "Capacity unexpectedly constrained due to private donation",
  currentSimulatedTime: Date = new Date()
): { updatedState: AppState; recoveredPlan?: ProposedPlan; recoveryMessage: string } {
  const mission = state.missions.find((m) => m.id === missionId);
  if (!mission) {
    return { updatedState: state, recoveryMessage: "Mission not found." };
  }

  // Prevent duplicate recovery if another active mission or pending recovery plan already exists for this listing
  const hasConcurrentAllocation = state.missions.some(
    (m) =>
      m.id !== mission.id &&
      m.listingId === mission.listingId &&
      ["approved", "pickup_confirmed"].includes(m.status)
  );
  const hasPendingPlan = state.proposedPlans.some(
    (p) => p.listingId === mission.listingId && p.status === "pending_approval"
  );
  if (hasConcurrentAllocation || hasPendingPlan) {
    return {
      updatedState: state,
      recoveryMessage: "Recovery skipped: listing already has an active allocation or pending recovery plan.",
    };
  }

  // Count prior recovery attempts across all missions for this listing to prevent infinite recovery loops
  const priorListingRejections = state.missions.filter(
    (m) =>
      m.listingId === mission.listingId &&
      ["rejected", "needs_reassignment"].includes(m.status)
  ).length;

  if (
    mission.recoveryAttemptCount >= MAX_RECOVERY_ATTEMPTS ||
    priorListingRejections >= MAX_RECOVERY_ATTEMPTS
  ) {
    return {
      updatedState: state,
      recoveryMessage: `Maximum recovery attempts (${MAX_RECOVERY_ATTEMPTS}) reached for this listing. Manual coordinator dispatch required.`,
    };
  }

  const recipientMap = new Map(state.recipients.map((r) => [r.id, r]));
  const listingMap = new Map(state.listings.map((l) => [l.id, l]));

  const originalRecipient = recipientMap.get(mission.recipientId);
  const listing = listingMap.get(mission.listingId);

  if (!listing) {
    return { updatedState: state, recoveryMessage: "Associated food listing not found." };
  }

  // Step 1: Transition mission -> rejected
  const rejectedTransition = transitionMissionState(
    mission,
    "rejected",
    `Recipient declined pickup: ${rejectionReason}`,
    "recipient",
    rejectionReason
  );

  if (!rejectedTransition.success || !rejectedTransition.updatedMission) {
    return { updatedState: state, recoveryMessage: rejectedTransition.error || "Transition failed." };
  }

  // Step 2: Transition rejected -> needs_reassignment via state machine so history stays consistent
  const reassignmentTransition = transitionMissionState(
    rejectedTransition.updatedMission,
    "needs_reassignment",
    "Autonomous recovery triggered to evaluate alternative certified recipients",
    "agent"
  );

  if (!reassignmentTransition.success || !reassignmentTransition.updatedMission) {
    return {
      updatedState: state,
      recoveryMessage: reassignmentTransition.error || "Reassignment transition failed.",
    };
  }

  const updatedMission: RescueMission = {
    ...reassignmentTransition.updatedMission,
    recoveryAttemptCount: mission.recoveryAttemptCount + 1,
  };

  const now = currentSimulatedTime.toISOString();

  // Release capacity and ground reliability score
  const updatedRecipients = state.recipients.map((r) => {
    if (r.id === mission.recipientId) {
      const newRejectedCount = r.rejectedMissionsCount + 1;
      const totalDecisions = r.completedMissionsCount + newRejectedCount;
      const newReliability =
        totalDecisions > 0
          ? Math.round((r.completedMissionsCount / totalDecisions) * 100) / 100
          : 0.5;

      return {
        ...r,
        currentAllocatedMeals: Math.max(0, r.currentAllocatedMeals - mission.mealQuantity),
        rejectedMissionsCount: newRejectedCount,
        recordedReliabilityScore: newReliability,
      };
    }
    return r;
  });

  const traceEvents: AgentTraceEvent[] = [
    {
      id: makeId("evt"),
      timestamp: now,
      type: "RECIPIENT_REJECTED",
      message: `Recipient ${originalRecipient?.name || mission.recipientId} rejected mission ${mission.id}: "${rejectionReason}".`,
      details: { missionId, recipientId: mission.recipientId, rejectionReason },
    },
    {
      id: makeId("evt"),
      timestamp: now,
      type: "RECOVERY_STARTED",
      message: `Recovery workflow initiated for listing "${listing.title}" (${listing.quantity} meals). Re-evaluating available alternatives...`,
      details: { listingId: listing.id, originalRecipientId: mission.recipientId },
    },
  ];

  // Exclude ALL recipients who previously rejected or failed on this listing
  const excludedRecipientIds = new Set(
    state.missions
      .filter(
        (m) =>
          m.listingId === listing.id &&
          ["rejected", "needs_reassignment"].includes(m.status)
      )
      .map((m) => m.recipientId)
  );
  excludedRecipientIds.add(mission.recipientId);

  const remainingCandidates = updatedRecipients.filter((r) => !excludedRecipientIds.has(r.id));
  const { eligibleMatches, ineligibleMatches } = rankRecipientsForListing(
    listing,
    remainingCandidates,
    state.settings.weights,
    currentSimulatedTime,
    state.settings.minCollectionLeadMinutes ?? 0
  );

  let recoveredPlan: ProposedPlan | undefined;
  let updatedListings = state.listings;

  if (eligibleMatches.length > 0) {
    const alternativeTop = eligibleMatches[0];
    const alternativeFallbacks = eligibleMatches.slice(1, 4).map((m) => ({
      recipientId: m.recipientId,
      recipientName: m.recipientName,
      score: m.totalScore,
      reasons: m.reasoning,
    }));

    recoveredPlan = {
      id: makeId(`plan_alt_${listing.id}`),
      listingId: listing.id,
      listingTitle: listing.title,
      recipientId: alternativeTop.recipientId,
      recipientName: alternativeTop.recipientName,
      mealQuantity: listing.quantity,
      deadline: listing.safeCollectionDeadline,
      matchScore: alternativeTop.totalScore,
      factors: alternativeTop.factors,
      explanation: `Alternative recovery plan: ${alternativeTop.reasoning}`,
      explanationSource: "deterministic",
      fallbackRecipients: alternativeFallbacks,
      status: "pending_approval",
      createdAt: now,
    };

    traceEvents.push({
      id: makeId("evt"),
      timestamp: now,
      type: "ALTERNATIVE_PROPOSED",
      message: `Alternative rescue plan proposed: ${alternativeTop.recipientName} (Match Score: ${alternativeTop.totalScore}/100). Awaiting approval.`,
      details: {
        planId: recoveredPlan.id,
        newRecipientId: alternativeTop.recipientId,
        score: alternativeTop.totalScore,
      },
    });
  } else {
    traceEvents.push({
      id: makeId("evt"),
      timestamp: now,
      type: "RUN_FAILED",
      message: `Recovery exhausted: No remaining eligible recipients found for listing "${listing.title}". Listing returned to available pool for manual dispatch.`,
      details: {
        listingId: listing.id,
        excludedCount: excludedRecipientIds.size,
        ineligibleCount: ineligibleMatches.length,
        reasons: ineligibleMatches.map((m) => `${m.recipientName}: ${m.rejectionReasons.join(", ")}`),
      },
    });

    const isListingExpired =
      new Date(listing.safeCollectionDeadline).getTime() <= currentSimulatedTime.getTime();
    updatedListings = state.listings.map((l) =>
      l.id === listing.id
        ? { ...l, status: isListingExpired ? ("expired" as const) : ("available" as const), updatedAt: now }
        : l
    );
  }

  const updatedMissions = state.missions.map((m) => (m.id === mission.id ? updatedMission : m));
  const updatedPlans = recoveredPlan
    ? [recoveredPlan, ...state.proposedPlans]
    : state.proposedPlans;

  const recoveryMessage = recoveredPlan
    ? `Recipient rejection logged. Alternative plan proposed with ${recoveredPlan.recipientName} (Score: ${recoveredPlan.matchScore}/100).`
    : `Recipient rejection logged. No other eligible recipients met safety/capacity criteria. Listing released for manual coordination.`;

  return {
    updatedState: {
      ...state,
      listings: updatedListings,
      recipients: updatedRecipients,
      missions: updatedMissions,
      proposedPlans: updatedPlans,
      traceEvents: [...traceEvents, ...state.traceEvents],
    },
    recoveredPlan,
    recoveryMessage,
  };
}

/**
 * Confirms pickup for an approved mission.
 */
export function confirmMissionPickup(
  state: AppState,
  missionId: string,
  notes: string = "Pickup verified at donor premises",
  currentSimulatedTime: Date = new Date()
): { updatedState: AppState; success: boolean; error?: string } {
  const mission = state.missions.find((m) => m.id === missionId);
  if (!mission) return { updatedState: state, success: false, error: "Mission not found." };

  const transition = transitionMissionState(mission, "pickup_confirmed", notes, "user");
  if (!transition.success || !transition.updatedMission) {
    return { updatedState: state, success: false, error: transition.error };
  }

  const now = currentSimulatedTime.toISOString();
  const traceEvent: AgentTraceEvent = {
    id: makeId("evt"),
    timestamp: now,
    type: "PICKUP_CONFIRMED",
    message: `Mission ${missionId} pickup confirmed for ${mission.mealQuantity} meals.`,
    details: { missionId, mealQuantity: mission.mealQuantity },
  };

  const updatedMissions = state.missions.map((m) =>
    m.id === missionId ? transition.updatedMission! : m
  );

  return {
    updatedState: {
      ...state,
      missions: updatedMissions,
      traceEvents: [traceEvent, ...state.traceEvents],
    },
    success: true,
  };
}

/**
 * Confirms delivery for a picked up mission:
 * - Transitions mission status to 'delivery_confirmed'
 * - Marks listing status as 'rescued'
 * - Releases recipient capacity
 * - Grounded reliability metric increases
 * - Logs audit event
 */
export function confirmMissionDelivery(
  state: AppState,
  missionId: string,
  notes: string = "Delivery confirmed and inspected at recipient site",
  currentSimulatedTime: Date = new Date()
): { updatedState: AppState; success: boolean; error?: string } {
  const mission = state.missions.find((m) => m.id === missionId);
  if (!mission) return { updatedState: state, success: false, error: "Mission not found." };

  const transition = transitionMissionState(mission, "delivery_confirmed", notes, "user");
  if (!transition.success || !transition.updatedMission) {
    return { updatedState: state, success: false, error: transition.error };
  }

  const now = currentSimulatedTime.toISOString();

  const updatedListings = state.listings.map((l) =>
    l.id === mission.listingId ? { ...l, status: "rescued" as const, updatedAt: now } : l
  );

  const updatedRecipients = state.recipients.map((r) => {
    if (r.id === mission.recipientId) {
      const newCompleted = r.completedMissionsCount + 1;
      const total = newCompleted + r.rejectedMissionsCount;
      const newReliability = total > 0 ? Math.round((newCompleted / total) * 100) / 100 : 1.0;

      return {
        ...r,
        currentAllocatedMeals: Math.max(0, r.currentAllocatedMeals - mission.mealQuantity),
        completedMissionsCount: newCompleted,
        recordedReliabilityScore: newReliability,
      };
    }
    return r;
  });

  const traceEvent: AgentTraceEvent = {
    id: makeId("evt"),
    timestamp: now,
    type: "DELIVERY_CONFIRMED",
    message: `Mission ${missionId} delivery confirmed! ${mission.mealQuantity} meals successfully rescued.`,
    details: {
      missionId,
      listingId: mission.listingId,
      recipientId: mission.recipientId,
      mealsRescued: mission.mealQuantity,
    },
  };

  const updatedMissions = state.missions.map((m) =>
    m.id === missionId ? transition.updatedMission! : m
  );

  return {
    updatedState: {
      ...state,
      listings: updatedListings,
      recipients: updatedRecipients,
      missions: updatedMissions,
      traceEvents: [traceEvent, ...state.traceEvents],
    },
    success: true,
  };
}
