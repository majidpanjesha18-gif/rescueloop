"use client";

import React, { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/Button";

interface ErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function ErrorBoundary({ error, reset }: ErrorProps) {
  useEffect(() => {
    // Log error to diagnostic reporting service
    console.error("RescueLoop Application Boundary caught error:", error);
  }, [error]);

  return (
    <div
      role="alert"
      className="p-8 max-w-lg mx-auto my-12 rounded-2xl bg-white border border-rose-200 shadow-sm text-center space-y-4"
    >
      <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
        <AlertTriangle className="w-6 h-6" />
      </div>
      <div>
        <h2 className="text-lg font-bold text-charcoal">
          Unexpected Error Caught
        </h2>
        <p className="text-xs text-charcoal-muted mt-1 leading-relaxed">
          The application safely contained an unexpected execution error. Your local data remains intact.
        </p>
        {error.message && (
          <p className="mt-2 p-2.5 rounded bg-surface-muted text-[11px] font-mono text-rose-700 break-words">
            {error.message}
          </p>
        )}
      </div>

      <div className="pt-2 flex justify-center gap-3">
        <Button
          variant="primary"
          size="sm"
          onClick={() => reset()}
          icon={<RotateCcw className="w-3.5 h-3.5" />}
        >
          Recover &amp; Retry
        </Button>
      </div>
    </div>
  );
}
