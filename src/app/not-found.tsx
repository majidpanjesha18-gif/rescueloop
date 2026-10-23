import React from "react";
import Link from "next/link";
import { ArrowLeft, Compass } from "lucide-react";
import { Button } from "@/components/ui/Button";

export default function NotFound() {
  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] text-center space-y-4">
      <div className="w-12 h-12 rounded-xl bg-forest-50 text-forest-800 flex items-center justify-center">
        <Compass className="w-6 h-6 text-forest-700" />
      </div>
      <div>
        <h2 className="text-xl font-bold text-forest-950">
          Page or Route Not Found
        </h2>
        <p className="text-xs text-charcoal-muted mt-1 max-w-sm">
          The requested route does not exist or has been relocated within the RescueLoop dispatch system.
        </p>
      </div>
      <Link href="/">
        <Button variant="primary" size="sm" icon={<ArrowLeft className="w-3.5 h-3.5" />}>
          Return to Dispatch Overview
        </Button>
      </Link>
    </div>
  );
}
