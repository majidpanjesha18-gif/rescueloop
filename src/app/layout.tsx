import type { Metadata } from "next";
import "./globals.css";
import { AppProvider } from "@/lib/persistence/AppContext";
import { AppShell } from "@/components/layout/AppShell";

export const metadata: Metadata = {
  title: "RescueLoop AI — Food Surplus Intelligence & Rescue Coordination",
  description: "Predict surplus. Coordinate rescue. Verify impact. Stateful failure-aware AI food rescue platform.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-surface-light text-charcoal flex">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:bg-forest-900 focus:text-lime-accent focus:rounded-md focus:shadow-md text-xs font-semibold"
        >
          Skip to main content
        </a>
        <AppProvider>
          <AppShell>{children}</AppShell>
        </AppProvider>
      </body>
    </html>
  );
}
