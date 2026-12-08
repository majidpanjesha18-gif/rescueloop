import { FoodListing, Recipient } from "@/types";

export interface EligibilityResult {
  isEligible: boolean;
  rejectionReasons: string[];
  overlapMinutes: number;
}

/**
 * Computes total overlapping minutes between the available rescue period
 * [startMs, endMs] and the recipient's daily operating window [start, end].
 */
export function computeCollectionWindowOverlapMinutes(
  startMs: number,
  endMs: number,
  windowStart: string,
  windowEnd: string,
  useUtc: boolean
): number {
  if (endMs <= startMs) return 0;

  const [startH, startM] = windowStart.split(":").map(Number);
  const [endH, endM] = windowEnd.split(":").map(Number);
  if (
    Number.isNaN(startH) ||
    Number.isNaN(startM) ||
    Number.isNaN(endH) ||
    Number.isNaN(endM)
  ) {
    return 0;
  }

  const startWindowMin = startH * 60 + startM;
  const endWindowMin = endH * 60 + endM;

  // Iterate day-by-day over the rescue span (cap at 7 days for safety)
  const dayMs = 24 * 60 * 60 * 1000;
  const startDate = new Date(startMs);
  const baseDayMs = useUtc
    ? Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate())
    : new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate()).getTime();

  // Start 1 day earlier to cover overnight windows that began yesterday
  let totalOverlapMs = 0;
  for (let d = -1; d <= 7; d++) {
    const dayStart = baseDayMs + d * dayMs;
    if (dayStart > endMs) break;

    const winStartMs = dayStart + startWindowMin * 60 * 1000;
    const winEndMs =
      endWindowMin >= startWindowMin
        ? dayStart + endWindowMin * 60 * 1000
        : dayStart + (24 * 60 + endWindowMin) * 60 * 1000;

    const overlapStart = Math.max(startMs, winStartMs);
    const overlapEnd = Math.min(endMs, winEndMs);
    if (overlapEnd > overlapStart) {
      totalOverlapMs += overlapEnd - overlapStart;
    }
  }

  return Math.floor(totalOverlapMs / 60000);
}

/**
 * Validates whether a recipient meets all strict business and safety criteria
 * to accept a food surplus listing.
 */
export function checkRecipientEligibility(
  listing: FoodListing,
  recipient: Recipient,
  currentSimulatedTime: Date = new Date(),
  minCollectionLeadMinutes: number = 0
): EligibilityResult {
  const rejectionReasons: string[] = [];

  // 1. Verification status check
  if (!recipient.isVerified) {
    rejectionReasons.push("Recipient organization is not officially verified.");
  }

  // 2. Availability status check
  if (!recipient.isAvailable) {
    rejectionReasons.push("Recipient organization is currently marked unavailable for pickups.");
  }

  // 3. Pickup deadline & minimum lead-time check
  const deadlineDate = new Date(listing.safeCollectionDeadline);
  const nowMs = currentSimulatedTime.getTime();
  if (isNaN(deadlineDate.getTime()) || deadlineDate.getTime() <= nowMs) {
    rejectionReasons.push("Food safe collection deadline has already elapsed.");
  } else if (
    minCollectionLeadMinutes > 0 &&
    deadlineDate.getTime() - nowMs < minCollectionLeadMinutes * 60 * 1000
  ) {
    rejectionReasons.push(
      `Insufficient lead time: less than ${minCollectionLeadMinutes} minutes remaining before safe collection deadline.`
    );
  }

  // 4. Listing quantity sanity and remaining capacity check (avoid over-allocation)
  if (!Number.isFinite(listing.quantity) || listing.quantity <= 0) {
    rejectionReasons.push("Listing quantity must be greater than zero.");
  } else {
    const remainingCapacity = recipient.capacityMeals - recipient.currentAllocatedMeals;
    if (remainingCapacity < listing.quantity) {
      rejectionReasons.push(
        `Insufficient capacity: needs ${listing.quantity} meals, but only ${Math.max(0, remainingCapacity)} available (${recipient.capacityMeals} total, ${recipient.currentAllocatedMeals} already allocated).`
      );
    }
  }

  // 5. Food category compatibility check
  if (!recipient.acceptedCategories.includes(listing.category)) {
    rejectionReasons.push(
      `Food category mismatch: Listing is '${listing.category.replace("_", " ")}', which is not in recipient's accepted list.`
    );
  }

  // 6. Storage capability check (temperature / safety)
  if (!recipient.storageCapabilities.includes(listing.storageRequirement)) {
    rejectionReasons.push(
      `Storage incompatibility: Requires '${listing.storageRequirement}' storage, but recipient only supports: ${recipient.storageCapabilities.join(", ")}.`
    );
  }

  // 7. Dietary compatibility check
  if (listing.dietaryFlags && listing.dietaryFlags.length > 0) {
    const hasDietaryOverlap =
      recipient.dietaryCapabilities &&
      listing.dietaryFlags.some((flag) => recipient.dietaryCapabilities.includes(flag));
    if (!hasDietaryOverlap) {
      rejectionReasons.push(
        `Dietary incompatibility: Listing flags (${listing.dietaryFlags.join(", ")}) do not match recipient dietary capabilities.`
      );
    }
  }

  // 8. Collection window feasibility check (actual interval overlap)
  let overlapMinutes = 0;
  if (!isNaN(deadlineDate.getTime()) && deadlineDate.getTime() > nowMs) {
    const isUtc = listing.safeCollectionDeadline.endsWith("Z");
    overlapMinutes = computeCollectionWindowOverlapMinutes(
      nowMs,
      deadlineDate.getTime(),
      recipient.collectionWindow.start,
      recipient.collectionWindow.end,
      isUtc
    );

    const requiredOverlap = Math.max(1, minCollectionLeadMinutes);
    if (overlapMinutes < requiredOverlap) {
      rejectionReasons.push(
        `Collection window mismatch: No feasible pickup overlap before deadline within operating window (${recipient.collectionWindow.start} - ${recipient.collectionWindow.end}).`
      );
    }
  }

  return {
    isEligible: rejectionReasons.length === 0,
    rejectionReasons,
    overlapMinutes,
  };
}
