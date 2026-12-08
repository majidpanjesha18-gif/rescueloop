import {
  ApplicationWeights,
  FoodListing,
  MatchFactorScore,
  MatchResult,
  Recipient,
} from "@/types";
import { checkRecipientEligibility } from "./eligibility";

export const DEFAULT_WEIGHTS: ApplicationWeights = {
  feasibility: 0.20,
  capacity: 0.25,
  route: 0.20,
  urgency: 0.15,
  compatibility: 0.10,
  reliability: 0.10,
};

/**
 * Calculates a transparent, normalized match score between 0 and 100 for an eligible recipient.
 */
export function scoreRecipientMatch(
  listing: FoodListing,
  recipient: Recipient,
  weights: ApplicationWeights = DEFAULT_WEIGHTS,
  currentSimulatedTime: Date = new Date(),
  minCollectionLeadMinutes: number = 0
): MatchResult {
  const eligibility = checkRecipientEligibility(
    listing,
    recipient,
    currentSimulatedTime,
    minCollectionLeadMinutes
  );

  if (!eligibility.isEligible) {
    return {
      recipientId: recipient.id,
      recipientName: recipient.name,
      isEligible: false,
      rejectionReasons: eligibility.rejectionReasons,
      factors: {
        collectionFeasibility: 0,
        capacityFit: 0,
        routeSuitability: 0,
        timeUrgency: 0,
        foodCompatibility: 0,
        recipientReliability: 0,
      },
      totalScore: 0,
      reasoning: `Ineligible: ${eligibility.rejectionReasons[0]}`,
    };
  }

  // Factor 1: Capacity fit (1.0 = optimal ~75% utilization of remaining capacity)
  const remainingCap = recipient.capacityMeals - recipient.currentAllocatedMeals;
  const ratio = Math.min(1, listing.quantity / Math.max(1, remainingCap));
  const capacityFit = Math.max(0.1, 1 - Math.abs(ratio - 0.75));

  // Factor 2: Route / Distance suitability (0 km = 1.0, 20 km = 0.0)
  const maxDistanceKm = 20;
  const routeSuitability = Math.max(
    0,
    1 - Math.min(recipient.distanceKm, maxDistanceKm) / maxDistanceKm
  );

  // Factor 3: Time urgency (higher priority as safe deadline approaches)
  const deadlineMs = new Date(listing.safeCollectionDeadline).getTime();
  const hoursUntilDeadline = Math.max(
    0,
    (deadlineMs - currentSimulatedTime.getTime()) / (1000 * 60 * 60)
  );
  const timeUrgency = Math.min(1, Math.max(0.2, 1 - hoursUntilDeadline / 24));

  // Factor 4: Food & dietary compatibility (0.6 for verified category/storage + up to 0.4 for dietary match)
  let foodCompatibility = 1.0;
  if (listing.dietaryFlags && listing.dietaryFlags.length > 0) {
    const matchedFlags = listing.dietaryFlags.filter((f) =>
      recipient.dietaryCapabilities.includes(f)
    ).length;
    foodCompatibility = 0.6 + 0.4 * (matchedFlags / listing.dietaryFlags.length);
  }

  // Factor 5: Collection feasibility based on exact overlapping operating minutes before deadline
  const overlapHours = eligibility.overlapMinutes / 60;
  const collectionFeasibility = Math.min(1, Math.max(0.25, 0.35 + overlapHours * 0.16));

  // Factor 6: Grounded reliability score (0-1)
  // If no history exists, use a neutral baseline (0.5) so new recipients aren't penalized
  const recipientReliability =
    recipient.recordedReliabilityScore !== null
      ? Math.min(1, Math.max(0, recipient.recordedReliabilityScore))
      : 0.5;

  const factors: MatchFactorScore = {
    collectionFeasibility: roundDec(collectionFeasibility),
    capacityFit: roundDec(capacityFit),
    routeSuitability: roundDec(routeSuitability),
    timeUrgency: roundDec(timeUrgency),
    foodCompatibility: roundDec(foodCompatibility),
    recipientReliability: roundDec(recipientReliability),
  };

  // Normalize weights dynamically so custom weight configurations always stay in [0, 100]
  const weightSum =
    weights.feasibility +
    weights.capacity +
    weights.route +
    weights.urgency +
    weights.compatibility +
    weights.reliability;
  const norm = weightSum > 0 ? weightSum : 1;

  const weightedSum =
    (factors.collectionFeasibility * weights.feasibility +
      factors.capacityFit * weights.capacity +
      factors.routeSuitability * weights.route +
      factors.timeUrgency * weights.urgency +
      factors.foodCompatibility * weights.compatibility +
      factors.recipientReliability * weights.reliability) /
    norm;

  const totalScore = Math.min(100, Math.max(0, Math.round(weightedSum * 100)));

  const reasoning = generateScoreExplanation(recipient, factors, totalScore, eligibility.overlapMinutes);

  return {
    recipientId: recipient.id,
    recipientName: recipient.name,
    isEligible: true,
    rejectionReasons: [],
    factors,
    totalScore,
    reasoning,
  };
}

/**
 * Evaluates all recipients for a food listing, filters for eligibility,
 * and returns ranked results with deterministic tie-breaking.
 */
export function rankRecipientsForListing(
  listing: FoodListing,
  recipients: Recipient[],
  weights: ApplicationWeights = DEFAULT_WEIGHTS,
  currentSimulatedTime: Date = new Date(),
  minCollectionLeadMinutes: number = 0
): { eligibleMatches: MatchResult[]; ineligibleMatches: MatchResult[] } {
  const scored = recipients.map((r) =>
    scoreRecipientMatch(listing, r, weights, currentSimulatedTime, minCollectionLeadMinutes)
  );

  const eligibleMatches = scored
    .filter((s) => s.isEligible)
    .sort((a, b) => {
      if (b.totalScore !== a.totalScore) {
        return b.totalScore - a.totalScore;
      }
      if (b.factors.capacityFit !== a.factors.capacityFit) {
        return b.factors.capacityFit - a.factors.capacityFit;
      }
      if (b.factors.routeSuitability !== a.factors.routeSuitability) {
        return b.factors.routeSuitability - a.factors.routeSuitability;
      }
      return a.recipientId.localeCompare(b.recipientId);
    });

  const ineligibleMatches = scored.filter((s) => !s.isEligible);

  return { eligibleMatches, ineligibleMatches };
}

function generateScoreExplanation(
  recipient: Recipient,
  factors: MatchFactorScore,
  score: number,
  overlapMinutes: number
): string {
  const highlights: string[] = [];
  if (factors.capacityFit >= 0.8) highlights.push("optimal meal capacity fit");
  if (factors.routeSuitability >= 0.8) highlights.push(`short transit distance (${recipient.distanceKm} km)`);
  if (factors.collectionFeasibility >= 0.8) {
    highlights.push(`${Math.round((overlapMinutes / 60) * 10) / 10}h collection window overlap`);
  }
  if (factors.recipientReliability >= 0.85) highlights.push("verified completion track record");

  const highlightText = highlights.length > 0 ? highlights.join(", ") : "meets standard delivery requirements";
  return `Score ${score}/100 based on ${highlightText}.`;
}

function roundDec(val: number): number {
  return Math.round(val * 100) / 100;
}
