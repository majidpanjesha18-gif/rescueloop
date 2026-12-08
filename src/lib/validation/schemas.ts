import { z } from "zod";

export const FoodCategoryEnum = z.enum([
  "prepared_meals",
  "produce",
  "bakery",
  "dairy",
  "packaged_goods",
  "proteins",
]);

export const StorageRequirementEnum = z.enum([
  "ambient",
  "refrigerated",
  "frozen",
  "hot_hold",
]);

export const DietaryTypeEnum = z.enum([
  "vegetarian",
  "vegan",
  "halal",
  "kosher",
  "gluten_free",
  "dairy_free",
  "nut_free",
]);

export const ListingStatusEnum = z.enum([
  "available",
  "reserved",
  "rescued",
  "expired",
  "unavailable",
]);

const FoodListingBaseSchema = z.object({
  id: z.string().min(1).max(120),
  title: z.string().trim().min(2, "Title must be at least 2 characters").max(160),
  description: z.string().max(1000).default(""),
  category: FoodCategoryEnum,
  quantity: z.number().int().positive("Quantity must be greater than 0").max(100000),
  unit: z.string().trim().min(1).max(40).default("meals"),
  preparationTime: z.string().datetime({ message: "Must be a valid ISO datetime" }),
  safeCollectionDeadline: z.string().datetime({ message: "Must be a valid ISO datetime" }),
  storageRequirement: StorageRequirementEnum,
  dietaryFlags: z.array(DietaryTypeEnum).max(10).default([]),
  pickupLocation: z.object({
    name: z.string().trim().min(2).max(160),
    address: z.string().trim().min(3).max(250),
    contactPhone: z.string().trim().min(5).max(40),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  }),
  status: ListingStatusEnum.default("available"),
  donorName: z.string().trim().min(2).max(160),
  safetyNotes: z.string().max(500).optional(),
  createdAt: z.string().datetime().optional(),
  updatedAt: z.string().datetime().optional(),
});

export const FoodListingSchema = FoodListingBaseSchema.refine(
  (data) => new Date(data.preparationTime).getTime() <= new Date(data.safeCollectionDeadline).getTime(),
  {
    message: "Preparation time cannot be later than safe collection deadline.",
    path: ["safeCollectionDeadline"],
  }
);

export const FoodListingInputSchema = FoodListingBaseSchema.omit({
  id: true,
  createdAt: true,
  updatedAt: true,
}).refine(
  (data) => new Date(data.preparationTime).getTime() <= new Date(data.safeCollectionDeadline).getTime(),
  {
    message: "Preparation time cannot be later than safe collection deadline.",
    path: ["safeCollectionDeadline"],
  }
);

export const RecipientTypeEnum = z.enum([
  "shelter",
  "food_bank",
  "soup_kitchen",
  "community_fridge",
  "youth_center",
]);

const RecipientBaseSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.string().trim().min(2).max(160),
  type: RecipientTypeEnum,
  address: z.string().trim().min(3).max(250),
  distanceKm: z.number().nonnegative().max(1000),
  capacityMeals: z.number().int().positive().max(100000),
  currentAllocatedMeals: z.number().int().nonnegative().max(100000).default(0),
  collectionWindow: z.object({
    start: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Format must be HH:mm"),
    end: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Format must be HH:mm"),
  }),
  acceptedCategories: z.array(FoodCategoryEnum).min(1, "Must accept at least one category").max(10),
  storageCapabilities: z.array(StorageRequirementEnum).min(1, "Must support at least one storage type").max(10),
  dietaryCapabilities: z.array(DietaryTypeEnum).max(10).default([]),
  isVerified: z.boolean(),
  isAvailable: z.boolean(),
  contactName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(5).max(40),
  completedMissionsCount: z.number().int().nonnegative().max(1000000).default(0),
  rejectedMissionsCount: z.number().int().nonnegative().max(1000000).default(0),
  recordedReliabilityScore: z.number().min(0).max(1).nullable().default(null),
});

export const RecipientSchema = RecipientBaseSchema.refine(
  (r) => r.capacityMeals >= r.currentAllocatedMeals,
  {
    message: "Intake capacity cannot be less than currently allocated meals.",
    path: ["capacityMeals"],
  }
);

export const RecipientInputSchema = RecipientBaseSchema.omit({ id: true }).refine(
  (r) => r.capacityMeals >= r.currentAllocatedMeals,
  {
    message: "Intake capacity cannot be less than currently allocated meals.",
    path: ["capacityMeals"],
  }
);

export const MissionStatusEnum = z.enum([
  "proposed",
  "approved",
  "pickup_confirmed",
  "delivery_confirmed",
  "rejected",
  "needs_reassignment",
  "expired",
  "cancelled",
]);

export const MatchFactorScoreSchema = z.object({
  collectionFeasibility: z.number().min(0).max(1),
  capacityFit: z.number().min(0).max(1),
  routeSuitability: z.number().min(0).max(1),
  timeUrgency: z.number().min(0).max(1),
  foodCompatibility: z.number().min(0).max(1),
  recipientReliability: z.number().min(0).max(1),
});

export const RescueMissionSchema = z.object({
  id: z.string().min(1).max(120),
  listingId: z.string().min(1).max(120),
  recipientId: z.string().min(1).max(120),
  mealQuantity: z.number().int().positive().max(100000),
  pickupDeadline: z.string().datetime(),
  status: MissionStatusEnum,
  matchScore: z.number().min(0).max(100),
  rejectionReason: z.string().max(500).optional(),
  recoveryAttemptCount: z.number().int().nonnegative().max(100),
  history: z
    .array(
      z.object({
        id: z.string().min(1).max(120),
        timestamp: z.string().datetime(),
        fromStatus: z.union([MissionStatusEnum, z.literal("none")]),
        toStatus: MissionStatusEnum,
        note: z.string().max(500),
        actor: z.enum(["agent", "user", "recipient", "system"]),
      })
    )
    .max(200),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const ApplicationSettingsSchema = z.object({
  geminiModel: z.string().min(1).max(100),
  weights: z.object({
    feasibility: z.number().min(0).max(1),
    capacity: z.number().min(0).max(1),
    route: z.number().min(0).max(1),
    urgency: z.number().min(0).max(1),
    compatibility: z.number().min(0).max(1),
    reliability: z.number().min(0).max(1),
  }),
  minCollectionLeadMinutes: z.number().int().min(0).max(720),
});

export const HistoricalSalesRecordSchema = z.object({
  id: z.string().min(1).max(120),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dayOfWeek: z.number().int().min(0).max(6),
  category: FoodCategoryEnum,
  mealsPrepared: z.number().int().nonnegative().max(1000000),
  mealsSold: z.number().int().nonnegative().max(1000000),
  mealsSurplus: z.number().int().nonnegative().max(1000000),
});

export const ProposedPlanSchema = z.object({
  id: z.string().min(1).max(120),
  listingId: z.string().min(1).max(120),
  listingTitle: z.string().min(1).max(160),
  recipientId: z.string().min(1).max(120),
  recipientName: z.string().min(1).max(160),
  mealQuantity: z.number().int().positive().max(100000),
  deadline: z.string().datetime(),
  matchScore: z.number().min(0).max(100),
  factors: MatchFactorScoreSchema,
  explanation: z.string().max(3000),
  explanationSource: z.enum(["gemini", "deterministic"]),
  fallbackRecipients: z
    .array(
      z.object({
        recipientId: z.string().min(1).max(120),
        recipientName: z.string().min(1).max(160),
        score: z.number().min(0).max(100),
        reasons: z.string().max(600),
      })
    )
    .max(10),
  status: z.enum(["pending_approval", "approved", "rejected"]),
  createdAt: z.string().datetime(),
});

export const AgentEventTypeEnum = z.enum([
  "RUN_STARTED",
  "LISTINGS_ANALYZED",
  "SURPLUS_ESTIMATED",
  "RECIPIENTS_FILTERED",
  "MATCHES_RANKED",
  "PLAN_PROPOSED",
  "PLAN_APPROVED",
  "RECIPIENT_REJECTED",
  "RECOVERY_STARTED",
  "ALTERNATIVE_PROPOSED",
  "PICKUP_CONFIRMED",
  "DELIVERY_CONFIRMED",
  "RUN_COMPLETED",
  "RUN_FAILED",
]);

export const AgentTraceEventSchema = z.object({
  id: z.string().min(1).max(120),
  timestamp: z.string().datetime(),
  type: AgentEventTypeEnum,
  details: z.record(z.unknown()),
  message: z.string().max(1000),
});

export const AgentRunSchema = z.object({
  id: z.string().min(1).max(120),
  timestamp: z.string().datetime(),
  status: z.enum(["running", "completed", "failed"]),
  listingsAnalyzed: z.number().int().nonnegative().max(100000),
  surplusEstimated: z.number().int().nonnegative().max(1000000),
  plansProposed: z.number().int().nonnegative().max(100000),
  events: z.array(AgentTraceEventSchema).max(1000),
  summary: z.string().max(500),
});

export const GeminiExplainRequestSchema = z.object({
  listing: z.object({
    id: z.string().min(1).max(120),
    title: z.string().min(1).max(160),
    category: FoodCategoryEnum,
    quantity: z.number().int().positive().max(100000),
    storageRequirement: StorageRequirementEnum,
    safeCollectionDeadline: z.string().datetime({ message: "Must be a valid ISO datetime" }),
  }),
  matchedRecipient: z.object({
    id: z.string().min(1).max(120),
    name: z.string().min(1).max(160),
    type: RecipientTypeEnum,
    distanceKm: z.number().nonnegative().max(1000),
    capacityMeals: z.number().int().positive().max(100000),
    collectionWindow: z.object({
      start: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/),
      end: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/),
    }),
  }),
  matchScore: z.number().min(0).max(100),
  factors: MatchFactorScoreSchema,
  fallbacks: z
    .array(
      z.object({
        recipientName: z.string().min(1).max(160),
        score: z.number().min(0).max(100),
        reason: z.string().max(400),
      })
    )
    .max(5)
    .default([]),
});

export const GeminiExplainResponseSchema = z.object({
  summary: z.string().min(10).max(1500),
  primaryRecommendationReason: z.string().min(5).max(800),
  tradeOffAnalysis: z.string().min(10).max(1200),
  riskMitigation: z.string().min(5).max(800),
});

export const GeminiBriefingRequestSchema = z.object({
  urgentListings: z
    .array(
      z.object({
        title: z.string().min(1).max(160),
        quantity: z.number().int().positive().max(100000),
        storageRequirement: StorageRequirementEnum,
        hoursRemaining: z.number().min(0).max(1000),
      })
    )
    .max(20),
  activeMissionsCount: z.number().int().nonnegative().max(10000),
  pendingPlansCount: z.number().int().nonnegative().max(10000),
  recentRejectionsCount: z.number().int().nonnegative().max(10000),
  availableRecipientsCount: z.number().int().nonnegative().max(10000),
});

export const GeminiBriefingResponseSchema = z.object({
  operationalStatus: z.enum(["nominal", "elevated_risk", "critical"]),
  headline: z.string().min(8).max(300),
  priorityActions: z.array(z.string().min(5).max(300)).min(1).max(5),
  bottleneckWatch: z.string().min(8).max(600),
});

export const MapsDistanceRequestSchema = z.object({
  originAddress: z.string().trim().min(3).max(250),
  destinationAddress: z.string().trim().min(3).max(250),
  originLat: z.number().min(-90).max(90).optional(),
  originLng: z.number().min(-180).max(180).optional(),
  destLat: z.number().min(-90).max(90).optional(),
  destLng: z.number().min(-180).max(180).optional(),
  fallbackDistanceKm: z.number().nonnegative().max(1000).optional(),
});
