"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Bell,
  CalendarClock,
  Check,
  Flame,
  Layers,
  Settings2,
  TrendingUp,
  X,
} from "lucide-react";
import type { NotificationPreferences } from "@/types/database";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type SmartNotificationItem,
} from "@/lib/progress/analytics";

const PREF_ITEMS: Array<{
  key: keyof NotificationPreferences;
  label: string;
}> = [
  { key: "due_cards", label: "Due flashcard reminders" },
  { key: "exam_reminders", label: "Upcoming exam alerts" },
  { key: "streak_reminders", label: "Daily streak check-in" },
  { key: "progress_updates", label: "Accuracy improvement updates" },
];

export function NotificationBell() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [showPrefs, setShowPrefs] = useState(false);
  const [notifications, setNotifications] = useState<SmartNotificationItem[]>([]);
  const [preferences, setPreferences] = useState<NotificationPreferences>(
    DEFAULT_NOTIFICATION_PREFERENCES
  );
  const [loaded, setLoaded] = useState(false);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);

  const fetchNotifications = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        notifications?: SmartNotificationItem[];
        preferences?: NotificationPreferences;
      };
      if (Array.isArray(data.notifications)) {
        setNotifications(data.notifications);
      }
      if (data.preferences) {
        setPreferences(data.preferences);
      }
    } catch {
      // Quietly fail for non-blocking reminder UI
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void fetchNotifications();
  }, [fetchNotifications]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  async function togglePreference(key: keyof NotificationPreferences) {
    const nextPrefs: NotificationPreferences = {
      ...preferences,
      [key]: !preferences[key],
    };
    setPreferences(nextPrefs);
    try {
      await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nextPrefs),
      });
      await fetchNotifications();
    } catch {
      // Revert if network fails
      setPreferences(preferences);
    }
  }

  const visibleItems = notifications.filter(
    (n) => !dismissedIds.includes(n.id)
  );
  const unreadCount = visibleItems.length;

  function renderIcon(kind: SmartNotificationItem["kind"]) {
    switch (kind) {
      case "due_cards":
        return <Layers className="h-4 w-4 text-primary" aria-hidden="true" />;
      case "exam_reminder":
        return (
          <CalendarClock className="h-4 w-4 text-amber-600" aria-hidden="true" />
        );
      case "streak_reminder":
        return <Flame className="h-4 w-4 text-orange-500" aria-hidden="true" />;
      case "progress_update":
        return (
          <TrendingUp className="h-4 w-4 text-emerald-600" aria-hidden="true" />
        );
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((prev) => !prev);
          setShowPrefs(false);
        }}
        aria-label={`Study reminders${unreadCount > 0 ? ` (${unreadCount})` : ""}`}
        aria-expanded={open}
        className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-transparent text-[#46507a] transition hover:bg-[#0a6de4]/12 hover:text-[#070141] focus-visible:outline-2 focus-visible:outline-[#0a6de4]"
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="absolute right-1.5 top-1.5 flex h-2 w-2 rounded-full bg-[#0a6de4]" />
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Study reminders"
          className="fixed right-3 top-14 z-50 w-[min(340px,calc(100vw-24px))] overflow-hidden rounded-2xl border border-border bg-surface shadow-xl lg:left-[228px] lg:right-auto lg:top-4"
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 className="text-sm font-bold text-ink">Study Reminders</h2>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowPrefs((p) => !p)}
                aria-label="Notification preferences"
                className={`flex h-7 w-7 items-center justify-center rounded-md transition ${
                  showPrefs
                    ? "bg-primary/10 text-primary"
                    : "text-ink-muted hover:bg-surface-muted hover:text-ink"
                }`}
              >
                <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close reminders"
                className="flex h-7 w-7 items-center justify-center rounded-md text-ink-muted hover:bg-surface-muted hover:text-ink"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {showPrefs ? (
            <div className="space-y-2 p-4">
              <p className="text-xs font-semibold text-ink-muted">
                Choose which reminders NotePulse shows:
              </p>
              {PREF_ITEMS.map((item) => (
                <label
                  key={item.key}
                  className="flex cursor-pointer items-center justify-between rounded-lg border border-border bg-surface-muted/40 px-3 py-2 text-xs font-medium text-ink"
                >
                  <span>{item.label}</span>
                  <input
                    type="checkbox"
                    checked={preferences[item.key]}
                    onChange={() => void togglePreference(item.key)}
                    className="h-4 w-4 accent-primary"
                  />
                </label>
              ))}
            </div>
          ) : !loaded ? (
            <div className="p-4 space-y-2">
              <div className="h-12 animate-pulse rounded-lg bg-surface-muted" />
              <div className="h-12 animate-pulse rounded-lg bg-surface-muted" />
            </div>
          ) : visibleItems.length === 0 ? (
            <div className="flex flex-col items-center py-8 px-4 text-center">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                <Check className="h-4 w-4" aria-hidden="true" />
              </div>
              <p className="mt-2.5 text-sm font-semibold text-ink">
                You&apos;re all caught up
              </p>
              <p className="mt-0.5 text-xs text-ink-muted">
                No urgent study reminders right now.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-border max-h-[360px] overflow-y-auto">
              {visibleItems.map((item) => (
                <li key={item.id} className="flex items-start gap-2.5 p-3.5 hover:bg-surface-muted/40">
                  <div className="mt-0.5 shrink-0">{renderIcon(item.kind)}</div>
                  <Link
                    href={item.href}
                    onClick={() => setOpen(false)}
                    className="min-w-0 flex-1"
                  >
                    <p className="text-xs font-bold text-ink">{item.title}</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-ink-muted">
                      {item.body}
                    </p>
                  </Link>
                  <button
                    type="button"
                    onClick={() =>
                      setDismissedIds((prev) => [...prev, item.id])
                    }
                    aria-label="Dismiss reminder"
                    className="shrink-0 rounded p-1 text-ink-muted hover:text-ink"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
