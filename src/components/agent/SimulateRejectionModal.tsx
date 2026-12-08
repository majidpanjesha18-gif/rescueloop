"use client";

import React, { useState, useEffect, useMemo } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { FoodListing, Recipient, RescueMission } from "@/types";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";

interface SimulateRejectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  missions: RescueMission[];
  recipients?: Recipient[];
  listings?: FoodListing[];
  onSimulate: (missionId: string, reason: string) => void;
}

export const SimulateRejectionModal: React.FC<SimulateRejectionModalProps> = ({
  isOpen,
  onClose,
  missions,
  recipients = [],
  listings = [],
  onSimulate,
}) => {
  const recipientNames = useMemo(
    () => new Map(recipients.map((r) => [r.id, r.name])),
    [recipients]
  );
  const listingTitles = useMemo(
    () => new Map(listings.map((l) => [l.id, l.title])),
    [listings]
  );
  const eligibleMissions = useMemo(
    () => missions.filter((m) => ["approved", "pickup_confirmed"].includes(m.status)),
    [missions]
  );

  const [selectedMissionId, setSelectedMissionId] = useState<string>("");
  const [reason, setReason] = useState(
    "Emergency maintenance: walk-in refrigeration compressor offline."
  );

  useEffect(() => {
    if (isOpen) {
      setSelectedMissionId((prev) =>
        eligibleMissions.some((m) => m.id === prev)
          ? prev
          : eligibleMissions[0]?.id || ""
      );
    }
  }, [isOpen, eligibleMissions]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const targetId = selectedMissionId || eligibleMissions[0]?.id;
    if (!targetId) return;
    onSimulate(targetId, reason.trim() || "Recipient declined pickup");
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Simulate Recipient Pickup Rejection"
      description="Test failure-aware recovery and autonomous re-dispatching"
      maxWidth="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-semibold">Simulated Failure Scenario</p>
            <p className="mt-0.5 text-amber-800">
              This triggers a real application state transition to <strong>REJECTED</strong>, releases the original recipient&apos;s allocated capacity, and causes the agent to re-evaluate remaining certified partners for an alternative rescue plan.
            </p>
          </div>
        </div>

        {eligibleMissions.length === 0 ? (
          <div className="p-4 text-center text-xs text-charcoal-muted bg-surface-muted rounded-lg">
            No active approved missions available to simulate rejection on. Approve a proposed plan first.
          </div>
        ) : (
          <>
            <div>
              <label
                htmlFor="sim-target-mission"
                className="block text-xs font-semibold text-charcoal mb-1"
              >
                Target Active Mission *
              </label>
              <select
                id="sim-target-mission"
                value={selectedMissionId || eligibleMissions[0]?.id || ""}
                onChange={(e) => setSelectedMissionId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-surface-border rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-forest-800"
              >
                {eligibleMissions.map((m) => {
                  const recipientLabel = recipientNames.get(m.recipientId) || m.recipientId;
                  const listingLabel = listingTitles.get(m.listingId);
                  return (
                    <option key={m.id} value={m.id}>
                      {m.mealQuantity} meals → {recipientLabel}
                      {listingLabel ? ` (${listingLabel})` : ` [${m.id}]`}
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label
                htmlFor="sim-reason-preset"
                className="block text-xs font-semibold text-charcoal mb-1"
              >
                Recipient Rejection Reason *
              </label>
              <select
                id="sim-reason-preset"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-surface-border rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-forest-800 mb-2"
              >
                <option value="Emergency maintenance: walk-in refrigeration compressor offline.">
                  Cold Storage Failure: Compressor offline
                </option>
                <option value="Unplanned donation intake: storage currently at maximum capacity.">
                  Capacity Constrained: Large spontaneous donation received
                </option>
                <option value="Volunteer driver unavailable for current collection window.">
                  Logistics Constraint: Volunteer driver unavailable
                </option>
                <option value="Facility undergoing municipal health inspection.">
                  Regulatory: Facility inspection in progress
                </option>
              </select>
              <label htmlFor="sim-reason-custom" className="sr-only">
                Custom rejection reason
              </label>
              <input
                id="sim-reason-custom"
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-surface-border rounded-lg focus:outline-none focus:ring-1 focus:ring-forest-800"
                placeholder="Or custom rejection reason..."
              />
            </div>
          </>
        )}

        <div className="flex justify-end gap-2 pt-3 border-t border-surface-border">
          <Button variant="ghost" size="sm" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            size="sm"
            type="submit"
            disabled={eligibleMissions.length === 0}
            icon={<RefreshCw className="w-3.5 h-3.5" />}
          >
            Trigger Failure Recovery
          </Button>
        </div>
      </form>
    </Modal>
  );
};
