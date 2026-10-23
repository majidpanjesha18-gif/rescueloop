import {
  DietaryType,
  FoodCategory,
  ListingStatus,
  RecipientType,
  StorageRequirement,
} from "./index";

export interface ListingFormData {
  title: string;
  description: string;
  category: FoodCategory;
  quantity: number;
  unit: string;
  storageRequirement: StorageRequirement;
  safeCollectionDeadline: string;
  preparationTime: string;
  donorName: string;
  pickupLocation: {
    name: string;
    address: string;
    contactPhone: string;
  };
  status: ListingStatus;
  dietaryFlags: DietaryType[];
  safetyNotes?: string;
}

export interface RecipientFormData {
  name: string;
  type: RecipientType;
  address: string;
  distanceKm: number;
  capacityMeals: number;
  currentAllocatedMeals: number;
  collectionWindow: {
    start: string;
    end: string;
  };
  acceptedCategories: FoodCategory[];
  storageCapabilities: StorageRequirement[];
  dietaryCapabilities: DietaryType[];
  contactName: string;
  phone: string;
  isVerified: boolean;
  isAvailable: boolean;
  completedMissionsCount: number;
  rejectedMissionsCount: number;
  recordedReliabilityScore: number | null;
}
