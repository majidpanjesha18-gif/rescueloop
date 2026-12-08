"use client";

import React, { useState, useEffect } from "react";
import { DietaryType, FoodCategory, FoodListing, StorageRequirement } from "@/types";
import { ListingFormData } from "@/types/forms";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";

interface ListingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: ListingFormData) => void;
  initialData?: FoodListing | null;
}

const ALL_DIETARY_FLAGS: DietaryType[] = [
  "vegetarian",
  "vegan",
  "halal",
  "kosher",
  "gluten_free",
  "dairy_free",
  "nut_free",
];

function toLocalDateTimeInput(dateInput: Date | string): string {
  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) return "";
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

export const ListingModal: React.FC<ListingModalProps> = ({
  isOpen,
  onClose,
  onSave,
  initialData,
}) => {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<FoodCategory>("prepared_meals");
  const [quantity, setQuantity] = useState<number>(30);
  const [unit, setUnit] = useState("meals");
  const [storageRequirement, setStorageRequirement] = useState<StorageRequirement>("refrigerated");
  const [dietaryFlags, setDietaryFlags] = useState<DietaryType[]>(["vegetarian"]);
  const [safeCollectionDeadline, setSafeCollectionDeadline] = useState("");
  const [preparationTime, setPreparationTime] = useState("");
  const [donorName, setDonorName] = useState("");
  const [pickupAddress, setPickupAddress] = useState("");
  const [pickupPhone, setPickupPhone] = useState("");
  const [safetyNotes, setSafetyNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialData) {
      setTitle(initialData.title);
      setDescription(initialData.description || "");
      setCategory(initialData.category);
      setQuantity(initialData.quantity);
      setUnit(initialData.unit);
      setStorageRequirement(initialData.storageRequirement);
      setDietaryFlags(initialData.dietaryFlags || []);
      setSafeCollectionDeadline(toLocalDateTimeInput(initialData.safeCollectionDeadline));
      setPreparationTime(toLocalDateTimeInput(initialData.preparationTime));
      setDonorName(initialData.donorName);
      setPickupAddress(initialData.pickupLocation.address);
      setPickupPhone(initialData.pickupLocation.contactPhone);
      setSafetyNotes(initialData.safetyNotes || "");
    } else {
      const now = new Date();
      const in6h = new Date(now.getTime() + 6 * 60 * 60 * 1000);
      setTitle("");
      setDescription("");
      setCategory("prepared_meals");
      setQuantity(30);
      setUnit("meals");
      setStorageRequirement("refrigerated");
      setDietaryFlags(["vegetarian"]);
      setPreparationTime(toLocalDateTimeInput(now));
      setSafeCollectionDeadline(toLocalDateTimeInput(in6h));
      setDonorName("Metro Kitchen");
      setPickupAddress("500 Market St");
      setPickupPhone("555-0100");
      setSafetyNotes("Standard temperature logs verified.");
    }
    setError(null);
  }, [initialData, isOpen]);

  const toggleDietary = (flag: DietaryType) => {
    setDietaryFlags((prev) =>
      prev.includes(flag) ? prev.filter((f) => f !== flag) : [...prev, flag]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 2) {
      setError("Please provide a descriptive title (at least 2 characters).");
      return;
    }
    if (!Number.isInteger(Number(quantity)) || Number(quantity) <= 0) {
      setError("Quantity must be a positive whole number.");
      return;
    }
    if (!safeCollectionDeadline) {
      setError("Safe collection deadline is strictly required for food safety.");
      return;
    }
    const deadlineMs = new Date(safeCollectionDeadline).getTime();
    if (Number.isNaN(deadlineMs) || deadlineMs <= Date.now()) {
      setError("Collection deadline must be in the future.");
      return;
    }
    const prepMs = new Date(preparationTime || Date.now()).getTime();
    if (!Number.isNaN(prepMs) && prepMs > deadlineMs) {
      setError("Preparation time cannot be later than safe collection deadline.");
      return;
    }

    onSave({
      title: title.trim(),
      description: description.trim(),
      category,
      quantity: Number(quantity),
      unit,
      storageRequirement,
      safeCollectionDeadline: new Date(safeCollectionDeadline).toISOString(),
      preparationTime: new Date(preparationTime || Date.now()).toISOString(),
      donorName: donorName.trim() || "Local Provider",
      pickupLocation: {
        name: donorName.trim() || "Main Facility",
        address: pickupAddress.trim() || "100 Main St",
        contactPhone: pickupPhone.trim() || "555-0000",
      },
      status: initialData ? initialData.status : "available",
      dietaryFlags,
      safetyNotes: safetyNotes.trim(),
    });

    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={initialData ? "Edit Food Surplus Listing" : "Add Surplus Listing"}
      description="Record surplus batch with explicit safety and deadline parameters"
      maxWidth="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4" aria-label="Surplus Food Listing Form">
        {error && (
          <div role="alert" className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
            {error}
          </div>
        )}

        <div>
          <label htmlFor="listing-title" className="block text-xs font-semibold text-charcoal mb-1">
            Item Title *
          </label>
          <input
            id="listing-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Roasted Chicken & Quinoa Bowls"
            className="w-full px-3 py-2 text-xs border border-surface-border rounded-lg focus:outline-none focus:ring-1 focus:ring-forest-800"
            required
            aria-required="true"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="listing-category" className="block text-xs font-semibold text-charcoal mb-1">
              Category *
            </label>
            <select
              id="listing-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as FoodCategory)}
              className="w-full px-3 py-2 text-xs border border-surface-border rounded-lg focus:outline-none focus:ring-1 focus:ring-forest-800 bg-white"
            >
              <option value="prepared_meals">Prepared Meals</option>
              <option value="produce">Fresh Produce</option>
              <option value="bakery">Bakery &amp; Grains</option>
              <option value="proteins">Proteins &amp; Meats</option>
              <option value="dairy">Dairy &amp; Refrigerated</option>
              <option value="packaged_goods">Packaged Goods</option>
            </select>
          </div>

          <div>
            <label htmlFor="listing-storage" className="block text-xs font-semibold text-charcoal mb-1">
              Storage Requirement *
            </label>
            <select
              id="listing-storage"
              value={storageRequirement}
              onChange={(e) => setStorageRequirement(e.target.value as StorageRequirement)}
              className="w-full px-3 py-2 text-xs border border-surface-border rounded-lg focus:outline-none focus:ring-1 focus:ring-forest-800 bg-white"
            >
              <option value="refrigerated">Refrigerated (&le;40°F)</option>
              <option value="ambient">Ambient (Room Temp)</option>
              <option value="hot_hold">Hot Hold (&ge;140°F)</option>
              <option value="frozen">Frozen (&le;0°F)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="listing-quantity" className="block text-xs font-semibold text-charcoal mb-1">
              Quantity (Meals) *
            </label>
            <input
              id="listing-quantity"
              type="number"
              min="1"
              value={quantity}
              onChange={(e) => setQuantity(Number(e.target.value))}
              className="w-full px-3 py-2 text-xs border border-surface-border rounded-lg focus:outline-none focus:ring-1 focus:ring-forest-800"
              required
              aria-required="true"
            />
          </div>

          <div>
            <label htmlFor="listing-donor" className="block text-xs font-semibold text-charcoal mb-1">
              Donor / Facility Name *
            </label>
            <input
              id="listing-donor"
              type="text"
              value={donorName}
              onChange={(e) => setDonorName(e.target.value)}
              placeholder="e.g. Grand Central Catering"
              className="w-full px-3 py-2 text-xs border border-surface-border rounded-lg focus:outline-none focus:ring-1 focus:ring-forest-800"
              required
              aria-required="true"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="listing-prep-time" className="block text-xs font-semibold text-charcoal mb-1">
              Preparation Time
            </label>
            <input
              id="listing-prep-time"
              type="datetime-local"
              value={preparationTime}
              onChange={(e) => setPreparationTime(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-surface-border rounded-lg focus:outline-none focus:ring-1 focus:ring-forest-800"
            />
          </div>

          <div>
            <label htmlFor="listing-deadline" className="block text-xs font-semibold text-charcoal mb-1">
              Safe Collection Deadline *
            </label>
            <input
              id="listing-deadline"
              type="datetime-local"
              value={safeCollectionDeadline}
              onChange={(e) => setSafeCollectionDeadline(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-surface-border rounded-lg focus:outline-none focus:ring-1 focus:ring-forest-800"
              required
              aria-required="true"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="listing-address" className="block text-xs font-semibold text-charcoal mb-1">
              Pickup Address
            </label>
            <input
              id="listing-address"
              type="text"
              value={pickupAddress}
              onChange={(e) => setPickupAddress(e.target.value)}
              placeholder="e.g. 100 Main St"
              className="w-full px-3 py-2 text-xs border border-surface-border rounded-lg focus:outline-none focus:ring-1 focus:ring-forest-800"
            />
          </div>

          <div>
            <label htmlFor="listing-phone" className="block text-xs font-semibold text-charcoal mb-1">
              Contact Phone
            </label>
            <input
              id="listing-phone"
              type="tel"
              value={pickupPhone}
              onChange={(e) => setPickupPhone(e.target.value)}
              placeholder="555-0100"
              className="w-full px-3 py-2 text-xs border border-surface-border rounded-lg focus:outline-none focus:ring-1 focus:ring-forest-800"
            />
          </div>
        </div>

        <div>
          <span className="block text-xs font-semibold text-charcoal mb-1.5">
            Dietary Attributes &amp; Certifications
          </span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Dietary flags">
            {ALL_DIETARY_FLAGS.map((flag) => (
              <button
                type="button"
                key={flag}
                onClick={() => toggleDietary(flag)}
                aria-pressed={dietaryFlags.includes(flag)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                  dietaryFlags.includes(flag)
                    ? "bg-forest-800 text-lime-accent border-forest-800 font-semibold"
                    : "bg-surface-muted text-charcoal border-surface-border hover:bg-forest-50"
                }`}
              >
                {flag.replace("_", " ")}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="listing-notes" className="block text-xs font-semibold text-charcoal mb-1">
            Food Safety &amp; Handling Notes
          </label>
          <input
            id="listing-notes"
            type="text"
            value={safetyNotes}
            onChange={(e) => setSafetyNotes(e.target.value)}
            placeholder="e.g. Temperature checked at 38°F. Packed in sealed cambros."
            className="w-full px-3 py-2 text-xs border border-surface-border rounded-lg focus:outline-none focus:ring-1 focus:ring-forest-800"
          />
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-surface-border">
          <Button variant="ghost" size="sm" type="button" onClick={onClose} aria-label="Cancel">
            Cancel
          </Button>
          <Button variant="primary" size="sm" type="submit" aria-label="Save listing">
            {initialData ? "Update Listing" : "Add Listing"}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
