"use client";

import React, { useState, useEffect } from "react";
import {
  DietaryType,
  FoodCategory,
  Recipient,
  RecipientType,
  StorageRequirement,
} from "@/types";
import { RecipientFormData } from "@/types/forms";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { MapPin } from "lucide-react";

interface RecipientModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: RecipientFormData) => void;
  initialData?: Recipient | null;
}

const ALL_DIETARY_CAPABILITIES: DietaryType[] = [
  "vegetarian",
  "vegan",
  "halal",
  "kosher",
  "gluten_free",
  "dairy_free",
  "nut_free",
];

export const RecipientModal: React.FC<RecipientModalProps> = ({
  isOpen,
  onClose,
  onSave,
  initialData,
}) => {
  const [name, setName] = useState("");
  const [type, setType] = useState<RecipientType>("shelter");
  const [address, setAddress] = useState("");
  const [distanceKm, setDistanceKm] = useState(3.5);
  const [distanceNote, setDistanceNote] = useState<string | null>(null);
  const [isCalculatingDistance, setIsCalculatingDistance] = useState(false);
  const [capacityMeals, setCapacityMeals] = useState(80);
  const [windowStart, setWindowStart] = useState("08:00");
  const [windowEnd, setWindowEnd] = useState("20:00");
  const [acceptedCategories, setAcceptedCategories] = useState<FoodCategory[]>([
    "prepared_meals",
    "bakery",
    "produce",
  ]);
  const [storageCapabilities, setStorageCapabilities] = useState<StorageRequirement[]>([
    "refrigerated",
    "ambient",
  ]);
  const [dietaryCapabilities, setDietaryCapabilities] = useState<DietaryType[]>([
    "vegetarian",
  ]);
  const [contactName, setContactName] = useState("");
  const [phone, setPhone] = useState("");
  const [isVerified, setIsVerified] = useState(true);
  const [isAvailable, setIsAvailable] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialData) {
      setName(initialData.name);
      setType(initialData.type);
      setAddress(initialData.address);
      setDistanceKm(initialData.distanceKm);
      setCapacityMeals(initialData.capacityMeals);
      setWindowStart(initialData.collectionWindow.start);
      setWindowEnd(initialData.collectionWindow.end);
      setAcceptedCategories(initialData.acceptedCategories);
      setStorageCapabilities(initialData.storageCapabilities);
      setDietaryCapabilities(initialData.dietaryCapabilities || []);
      setContactName(initialData.contactName);
      setPhone(initialData.phone);
      setIsVerified(initialData.isVerified);
      setIsAvailable(initialData.isAvailable);
    } else {
      setName("");
      setType("shelter");
      setAddress("120 Civic Center Plaza");
      setDistanceKm(4.0);
      setCapacityMeals(75);
      setWindowStart("08:00");
      setWindowEnd("20:00");
      setAcceptedCategories(["prepared_meals", "bakery", "produce"]);
      setStorageCapabilities(["refrigerated", "ambient"]);
      setDietaryCapabilities(["vegetarian"]);
      setContactName("Alex Rivera");
      setPhone("555-0811");
      setIsVerified(true);
      setIsAvailable(true);
    }
    setDistanceNote(null);
    setError(null);
  }, [initialData, isOpen]);

  const toggleCategory = (cat: FoodCategory) => {
    if (acceptedCategories.includes(cat)) {
      if (acceptedCategories.length > 1) {
        setAcceptedCategories(acceptedCategories.filter((c) => c !== cat));
      }
    } else {
      setAcceptedCategories([...acceptedCategories, cat]);
    }
  };

  const toggleStorage = (st: StorageRequirement) => {
    if (storageCapabilities.includes(st)) {
      if (storageCapabilities.length > 1) {
        setStorageCapabilities(storageCapabilities.filter((s) => s !== st));
      }
    } else {
      setStorageCapabilities([...storageCapabilities, st]);
    }
  };

  const toggleDietary = (diet: DietaryType) => {
    setDietaryCapabilities((prev) =>
      prev.includes(diet) ? prev.filter((d) => d !== diet) : [...prev, diet]
    );
  };

  const handleCalculateDistance = async () => {
    if (address.trim().length < 3) return;
    setIsCalculatingDistance(true);
    setDistanceNote(null);
    try {
      const res = await fetch("/api/maps/distance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          originAddress: "412 Elmwood Avenue, Metro District",
          destinationAddress: address.trim(),
          fallbackDistanceKm: distanceKm,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setDistanceKm(data.distanceKm);
        setDistanceNote(
          data.source === "google_maps"
            ? `Google Maps verified (${data.durationMinutes ?? "?"} min drive)`
            : "Google Maps API key not set — manual distance preserved"
        );
      }
    } catch {
      setDistanceNote("Route lookup unavailable — manual distance preserved");
    } finally {
      setIsCalculatingDistance(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError("Organization name must be at least 2 characters.");
      return;
    }
    if (address.trim().length < 3) {
      setError("Facility address is required.");
      return;
    }
    if (capacityMeals <= 0) {
      setError("Capacity must be greater than 0.");
      return;
    }

    onSave({
      name: name.trim(),
      type,
      address: address.trim(),
      distanceKm: Math.max(0, Number(distanceKm)),
      capacityMeals: Number(capacityMeals),
      currentAllocatedMeals: initialData?.currentAllocatedMeals || 0,
      collectionWindow: { start: windowStart, end: windowEnd },
      acceptedCategories,
      storageCapabilities,
      dietaryCapabilities,
      contactName: contactName.trim() || "Operations Lead",
      phone: phone.trim() || "555-0000",
      isVerified,
      isAvailable,
      completedMissionsCount: initialData?.completedMissionsCount || 0,
      rejectedMissionsCount: initialData?.rejectedMissionsCount || 0,
      recordedReliabilityScore: initialData?.recordedReliabilityScore ?? null,
    });

    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={initialData ? "Edit Recipient Organization" : "Register Recipient Organization"}
      description="Configure intake capacities, cold chain capabilities, and collection hours"
      maxWidth="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4" aria-label="Recipient Organization Form">
        {error && (
          <div role="alert" className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
            {error}
          </div>
        )}

        <div>
          <label htmlFor="recip-name" className="block text-xs font-semibold text-charcoal mb-1">
            Organization Name *
          </label>
          <input
            id="recip-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Hope Harbor Emergency Shelter"
            className="w-full px-3 py-2 text-xs border border-surface-border rounded-lg focus:outline-none focus:ring-1 focus:ring-forest-800"
            required
            aria-required="true"
          />
        </div>

        <div>
          <label htmlFor="recip-address" className="block text-xs font-semibold text-charcoal mb-1">
            Facility Address *
          </label>
          <div className="flex gap-2">
            <input
              id="recip-address"
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="e.g. 230 River Road, Metro District"
              className="flex-1 px-3 py-2 text-xs border border-surface-border rounded-lg focus:outline-none focus:ring-1 focus:ring-forest-800"
              required
              aria-required="true"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCalculateDistance}
              disabled={isCalculatingDistance}
              icon={<MapPin className="w-3.5 h-3.5" />}
            >
              {isCalculatingDistance ? "Checking..." : "Route Distance"}
            </Button>
          </div>
          {distanceNote && (
            <p className="text-[11px] text-forest-800 mt-1">{distanceNote}</p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="recip-type" className="block text-xs font-semibold text-charcoal mb-1">
              Recipient Type *
            </label>
            <select
              id="recip-type"
              value={type}
              onChange={(e) => setType(e.target.value as RecipientType)}
              className="w-full px-3 py-2 text-xs border border-surface-border rounded-lg focus:outline-none focus:ring-1 focus:ring-forest-800 bg-white"
            >
              <option value="shelter">Emergency Shelter</option>
              <option value="food_bank">Food Bank / Pantry</option>
              <option value="soup_kitchen">Soup Kitchen</option>
              <option value="community_fridge">Community Fridge</option>
              <option value="youth_center">Youth &amp; Family Center</option>
            </select>
          </div>

          <div>
            <label htmlFor="recip-distance" className="block text-xs font-semibold text-charcoal mb-1">
              Estimated Transit Distance (km)
            </label>
            <input
              id="recip-distance"
              type="number"
              step="0.1"
              min="0.1"
              value={distanceKm}
              onChange={(e) => setDistanceKm(Number(e.target.value))}
              className="w-full px-3 py-2 text-xs border border-surface-border rounded-lg focus:outline-none focus:ring-1 focus:ring-forest-800"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="recip-contact" className="block text-xs font-semibold text-charcoal mb-1">
              Primary Contact Name
            </label>
            <input
              id="recip-contact"
              type="text"
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              placeholder="e.g. Marcus Vance"
              className="w-full px-3 py-2 text-xs border border-surface-border rounded-lg focus:outline-none focus:ring-1 focus:ring-forest-800"
            />
          </div>

          <div>
            <label htmlFor="recip-phone" className="block text-xs font-semibold text-charcoal mb-1">
              Dispatch Phone
            </label>
            <input
              id="recip-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="555-4301"
              className="w-full px-3 py-2 text-xs border border-surface-border rounded-lg focus:outline-none focus:ring-1 focus:ring-forest-800"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="recip-capacity" className="block text-xs font-semibold text-charcoal mb-1">
              Intake Capacity (Meals) *
            </label>
            <input
              id="recip-capacity"
              type="number"
              min="5"
              value={capacityMeals}
              onChange={(e) => setCapacityMeals(Number(e.target.value))}
              className="w-full px-3 py-2 text-xs border border-surface-border rounded-lg focus:outline-none focus:ring-1 focus:ring-forest-800"
              required
              aria-required="true"
            />
          </div>

          <div>
            <span className="block text-xs font-semibold text-charcoal mb-1">
              Operating Window (Hours)
            </span>
            <div className="flex items-center gap-2">
              <input
                type="time"
                value={windowStart}
                onChange={(e) => setWindowStart(e.target.value)}
                aria-label="Collection window start time"
                className="w-full px-2 py-1.5 text-xs border border-surface-border rounded-lg focus:outline-none focus:ring-1 focus:ring-forest-800"
              />
              <span className="text-xs text-charcoal-muted">to</span>
              <input
                type="time"
                value={windowEnd}
                onChange={(e) => setWindowEnd(e.target.value)}
                aria-label="Collection window end time"
                className="w-full px-2 py-1.5 text-xs border border-surface-border rounded-lg focus:outline-none focus:ring-1 focus:ring-forest-800"
              />
            </div>
          </div>
        </div>

        {/* Accepted Food Categories */}
        <div>
          <span className="block text-xs font-semibold text-charcoal mb-1.5">
            Accepted Food Categories
          </span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Accepted Food Categories">
            {(
              [
                "prepared_meals",
                "produce",
                "bakery",
                "proteins",
                "dairy",
                "packaged_goods",
              ] as FoodCategory[]
            ).map((cat) => (
              <button
                type="button"
                key={cat}
                onClick={() => toggleCategory(cat)}
                aria-pressed={acceptedCategories.includes(cat)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                  acceptedCategories.includes(cat)
                    ? "bg-forest-900 text-white border-forest-900"
                    : "bg-surface-muted text-charcoal border-surface-border hover:bg-forest-50"
                }`}
              >
                {cat.replace("_", " ")}
              </button>
            ))}
          </div>
        </div>

        {/* Storage Capabilities */}
        <div>
          <span className="block text-xs font-semibold text-charcoal mb-1.5">
            Certified Storage Capabilities
          </span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Certified Storage Capabilities">
            {(["ambient", "refrigerated", "frozen", "hot_hold"] as StorageRequirement[]).map(
              (st) => (
                <button
                  type="button"
                  key={st}
                  onClick={() => toggleStorage(st)}
                  aria-pressed={storageCapabilities.includes(st)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                    storageCapabilities.includes(st)
                      ? "bg-forest-800 text-lime-accent border-forest-800 font-semibold"
                      : "bg-surface-muted text-charcoal border-surface-border hover:bg-forest-50"
                  }`}
                >
                  {st}
                </button>
              )
            )}
          </div>
        </div>

        {/* Dietary Capabilities */}
        <div>
          <span className="block text-xs font-semibold text-charcoal mb-1.5">
            Supported Dietary Profiles
          </span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Supported Dietary Profiles">
            {ALL_DIETARY_CAPABILITIES.map((diet) => (
              <button
                type="button"
                key={diet}
                onClick={() => toggleDietary(diet)}
                aria-pressed={dietaryCapabilities.includes(diet)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                  dietaryCapabilities.includes(diet)
                    ? "bg-forest-700 text-white border-forest-700"
                    : "bg-surface-muted text-charcoal border-surface-border hover:bg-forest-50"
                }`}
              >
                {diet.replace("_", " ")}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <label className="flex items-center gap-2 text-xs font-medium text-charcoal cursor-pointer">
            <input
              type="checkbox"
              checked={isVerified}
              onChange={(e) => setIsVerified(e.target.checked)}
              className="rounded text-forest-800 focus:ring-forest-700"
            />
            Official Safety Verification Certified
          </label>

          <label className="flex items-center gap-2 text-xs font-medium text-charcoal cursor-pointer">
            <input
              type="checkbox"
              checked={isAvailable}
              onChange={(e) => setIsAvailable(e.target.checked)}
              className="rounded text-forest-800 focus:ring-forest-700"
            />
            Facility Available for Pickups Today
          </label>
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-surface-border">
          <Button variant="ghost" size="sm" type="button" onClick={onClose} aria-label="Cancel">
            Cancel
          </Button>
          <Button variant="primary" size="sm" type="submit" aria-label="Save recipient">
            {initialData ? "Save Changes" : "Register Recipient"}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
