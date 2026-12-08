"use client";

import React, { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Boxes,
  Building2,
  Bot,
  Truck,
  BarChart3,
  Leaf,
  X,
} from "lucide-react";
import { useApp } from "@/lib/persistence/AppContext";

interface SidebarProps {
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  mobileOpen = false,
  onCloseMobile,
}) => {
  const pathname = usePathname();
  const { state, geminiStatus } = useApp();
  const drawerRef = useRef<HTMLElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!mobileOpen) return;

    previousFocusRef.current = document.activeElement as HTMLElement | null;
    document.body.style.overflow = "hidden";

    const focusTimer = window.setTimeout(() => {
      const focusable = drawerRef.current?.querySelector<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      focusable?.focus();
    }, 0);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCloseMobile?.();
        return;
      }

      if (event.key !== "Tab" || !drawerRef.current) return;
      const focusable = Array.from(drawerRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      ));
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = "unset";
      window.removeEventListener("keydown", handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [mobileOpen, onCloseMobile]);

  const pendingPlansCount = state.proposedPlans.filter(
    (p) => p.status === "pending_approval"
  ).length;

  const activeMissionsCount = state.missions.filter((m) =>
    ["approved", "pickup_confirmed"].includes(m.status)
  ).length;

  const navItems = [
    {
      name: "Overview",
      href: "/",
      icon: LayoutDashboard,
    },
    {
      name: "Surplus Inventory",
      href: "/inventory",
      icon: Boxes,
      badge: state.listings.filter((l) => l.status === "available").length,
    },
    {
      name: "Recipient Directory",
      href: "/recipients",
      icon: Building2,
      badge: state.recipients.filter((r) => r.isAvailable && r.isVerified).length,
    },
    {
      name: "AI Agent Control",
      href: "/agent",
      icon: Bot,
      badge: pendingPlansCount > 0 ? pendingPlansCount : undefined,
      badgeVariant: "lime",
    },
    {
      name: "Rescue Missions",
      href: "/missions",
      icon: Truck,
      badge: activeMissionsCount > 0 ? activeMissionsCount : undefined,
      badgeVariant: "forest",
    },
    {
      name: "Analytics & Impact",
      href: "/analytics",
      icon: BarChart3,
    },
  ];

  const modelDisplay = geminiStatus
    ? geminiStatus.configured
      ? `${geminiStatus.model} (Live)`
      : "Deterministic Engine"
    : state.settings.geminiModel;

  const sidebarContent = (
    <>
      {/* Brand Header */}
      <div className="p-5 border-b border-surface-border flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-forest-900 flex items-center justify-center text-white shadow-xs">
            <Leaf className="w-5 h-5 text-lime-accent" aria-hidden="true" />
          </div>
          <div>
            <h1 className="font-bold text-forest-950 text-base leading-tight tracking-tight">
              RescueLoop<span className="text-lime-dark font-black">.ai</span>
            </h1>
            <p className="text-[11px] text-charcoal-subtle font-medium">
              Food Surplus Intelligence
            </p>
          </div>
        </div>

        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="md:hidden p-1.5 rounded-lg text-charcoal-muted hover:text-charcoal hover:bg-surface-muted focus:outline-none focus:ring-2 focus:ring-forest-700"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Navigation */}
      <nav aria-label="Main navigation" className="flex-1 p-3 space-y-1">
        <div className="px-3 py-1.5 text-[11px] font-semibold tracking-wider text-charcoal-subtle uppercase">
          Coordination Platform
        </div>
        {navItems.map((item) => {
          const isActive = pathname === item.href;
          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onCloseMobile}
              aria-current={isActive ? "page" : undefined}
              className={`flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-all focus:outline-none focus:ring-2 focus:ring-forest-700 ${
                isActive
                  ? "bg-forest-900 text-white shadow-xs"
                  : "text-charcoal hover:bg-forest-50 hover:text-forest-900"
              }`}
            >
              <div className="flex items-center gap-3">
                <Icon
                  className={`w-4 h-4 ${
                    isActive ? "text-lime-accent" : "text-charcoal-muted"
                  }`}
                  aria-hidden="true"
                />
                <span>{item.name}</span>
              </div>
              {item.badge !== undefined && (
                <span
                  className={`px-1.5 py-0.5 text-xs font-semibold rounded-md ${
                    isActive
                      ? "bg-white/20 text-white"
                      : item.badgeVariant === "lime"
                      ? "bg-lime-100 text-lime-900 font-bold"
                      : "bg-forest-100 text-forest-800"
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Operator Session Info */}
      <div className="p-4 border-t border-surface-border bg-surface-muted/50">
        <div className="flex items-center justify-between text-xs text-charcoal-muted mb-2">
          <span className="font-medium text-charcoal">Metro Regional Hub</span>
          <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true"></span>
        </div>
        <div className="text-[11px] text-charcoal-subtle">
          Coordinator: <span className="text-charcoal font-medium">Demo Dispatcher</span>
        </div>
        <div className="text-[10px] text-charcoal-subtle mt-1 font-mono truncate">
          AI Mode: {modelDisplay}
        </div>
      </div>
    </>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-64 border-r border-surface-border bg-white flex-col shrink-0 min-h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex" role="dialog" aria-modal="true" aria-label="Mobile Navigation">
          <div
            className="fixed inset-0 bg-charcoal/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside ref={drawerRef} tabIndex={-1} className="relative z-10 w-64 max-w-[80vw] bg-white border-r border-surface-border flex flex-col min-h-screen shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
};
