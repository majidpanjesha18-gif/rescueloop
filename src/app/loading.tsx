import React from "react";

export default function Loading() {
  return (
    <div
      role="status"
      aria-label="Loading application state"
      className="flex flex-col items-center justify-center min-h-[50vh] space-y-3"
    >
      <div className="w-10 h-10 border-3 border-forest-900 border-t-transparent rounded-full animate-spin" />
      <p className="text-xs font-medium text-charcoal-muted">
        Loading RescueLoop AI environment...
      </p>
      <span className="sr-only">Loading content, please wait...</span>
    </div>
  );
}
