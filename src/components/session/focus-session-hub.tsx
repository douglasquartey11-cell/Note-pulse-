"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  CheckCircle2,
  Circle,
  Clock,
  Loader2,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";
import type { StudySessionRecord } from "@/types/database";

export interface FocusMissionItem {
  id: string;
  label: string;
  href: string;
  completed: boolean;
}

interface FocusSessionHubProps {
  initialMissions: FocusMissionItem[];
  initialRecentSessions: StudySessionRecord[];
  primaryCourseId: string | null;
  defaultTargetMinutes: number;
  dueCount: number;
}

function formatClock(seconds: number): string {
  const safe = Math.max(0, seconds);
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function FocusSessionHub({
  initialMissions,
  initialRecentSessions,
  primaryCourseId,
  defaultTargetMinutes,
  dueCount,
}: FocusSessionHubProps) {
  const [targetMinutes, setTargetMinutes] = useState(defaultTargetMinutes);
  const [remainingSeconds, setRemainingSeconds] = useState(
    defaultTargetMinutes * 60
  );
  const [running, setRunning] = useState(false);
  const [missions, setMissions] = useState<FocusMissionItem[]>(initialMissions);
  const [recentSessions, setRecentSessions] = useState<StudySessionRecord[]>(
    initialRecentSessions
  );
  const [saving, setSaving] = useState(false);
  const [completedSummary, setCompletedSummary] = useState<{
    durationSeconds: number;
    completedMissions: number;
    totalMissions: number;
    accuracyPct: number;
    needsReviewCount: number;
  } | null>(null);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          setRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  function selectDuration(mins: number) {
    setRunning(false);
    setTargetMinutes(mins);
    setRemainingSeconds(mins * 60);
    setCompletedSummary(null);
  }

  function toggleMission(id: string) {
    setMissions((prev) =>
      prev.map((m) => (m.id === id ? { ...m, completed: !m.completed } : m))
    );
  }

  async function finishSession() {
    if (saving) return;
    setRunning(false);
    setSaving(true);

    const elapsed = Math.max(60, targetMinutes * 60 - remainingSeconds);
    const completedCount = missions.filter((m) => m.completed).length;
    const accuracyPct =
      missions.length > 0
        ? Math.round((completedCount / missions.length) * 100)
        : 100;
    const needsReviewCount = Math.max(0, missions.length - completedCount);

    try {
      const res = await fetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId: primaryCourseId,
          targetMinutes,
          durationSeconds: elapsed,
          accuracyPct,
          conceptsImproved: completedCount,
          needsReviewCount,
          missions: missions.map((m) => ({
            id: m.id,
            label: m.label,
            completed: m.completed,
          })),
        }),
      });
      const data = (await res.json()) as { session?: StudySessionRecord };
      if (res.ok && data.session) {
        setRecentSessions((prev) => [data.session!, ...prev]);
      }
    } catch {
      // Still display local session summary cleanly
    } finally {
      setCompletedSummary({
        durationSeconds: elapsed,
        completedMissions: completedCount,
        totalMissions: missions.length,
        accuracyPct,
        needsReviewCount,
      });
      setSaving(false);
    }
  }

  const completedCount = missions.filter((m) => m.completed).length;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="text-center">
        <p className="text-xs font-bold uppercase tracking-wider text-primary">
          Distraction-Free Focus Mode
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
          Study Session
        </h1>
        <p className="mt-1 text-sm text-ink-muted">
          One clear timer and today&apos;s highest-value study mission — zero clutter.
        </p>
      </header>

      {completedSummary ? (
        <section className="hero-card space-y-5 p-6 text-center">
          <p className="text-xs font-bold uppercase tracking-wider text-[#7cc0ff]">
            Session Complete
          </p>
          <p className="text-4xl font-bold text-white">
            {Math.floor(completedSummary.durationSeconds / 60)} min{" "}
            {completedSummary.durationSeconds % 60} sec
          </p>

          <div className="grid gap-3 text-left sm:grid-cols-4">
            <div className="rounded-xl border border-white/15 bg-[#070141]/40 p-3.5">
              <p className="text-xs text-[#7cc0ff]">Mission Rate</p>
              <p className="mt-1 text-2xl font-bold text-white">
                {completedSummary.accuracyPct}%
              </p>
            </div>
            <div className="rounded-xl border border-white/15 bg-[#070141]/40 p-3.5">
              <p className="text-xs text-[#7cc0ff]">Steps Done</p>
              <p className="mt-1 text-2xl font-bold text-white">
                {completedSummary.completedMissions}/{completedSummary.totalMissions}
              </p>
            </div>
            <div className="rounded-xl border border-white/15 bg-[#070141]/40 p-3.5">
              <p className="text-xs text-[#7cc0ff]">Needs Review</p>
              <p className="mt-1 text-2xl font-bold text-white">
                {completedSummary.needsReviewCount}
              </p>
            </div>
            <div className="rounded-xl border border-white/15 bg-[#070141]/40 p-3.5">
              <p className="text-xs text-[#7cc0ff]">Next Review</p>
              <p className="mt-1 text-xl font-bold text-white">Tomorrow</p>
            </div>
          </div>

          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => selectDuration(targetMinutes)}
              className="btn-highlight"
            >
              Start Another Session
            </button>
            <Link
              href="/dashboard"
              className="inline-flex h-11 items-center rounded-lg border border-white/30 px-4 text-sm font-semibold text-white hover:bg-[#070141]"
            >
              Back to Dashboard
            </Link>
          </div>
        </section>
      ) : (
        <>
          {/* Focus Timer Card */}
          <section className="panel flex flex-col items-center space-y-5 p-6 sm:p-8">
            <div className="flex flex-wrap justify-center gap-1.5">
              {[15, 25, 45, 60].map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => selectDuration(mins)}
                  className={`rounded-lg border px-3 py-1 text-xs font-bold transition ${
                    targetMinutes === mins
                      ? "border-primary bg-primary text-white"
                      : "border-border bg-surface text-ink-muted hover:text-ink"
                  }`}
                >
                  {mins} min
                </button>
              ))}
            </div>

            <div className="font-mono text-6xl font-bold tracking-tight text-ink sm:text-7xl">
              {formatClock(remainingSeconds)}
            </div>

            <div className="flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                onClick={() => setRunning((r) => !r)}
                className="btn-primary inline-flex items-center gap-2 px-6"
              >
                {running ? (
                  <>
                    <Pause className="h-4 w-4" aria-hidden="true" />
                    Pause
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" aria-hidden="true" />
                    {remainingSeconds < targetMinutes * 60 ? "Resume" : "Start Focus"}
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => selectDuration(targetMinutes)}
                className="btn-secondary inline-flex items-center gap-1.5 px-4"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Reset
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void finishSession()}
                className="btn-highlight inline-flex items-center gap-1.5 px-4"
              >
                {saving && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                Complete Session
              </button>
            </div>
          </section>

          {/* Today's Mission Checklist */}
          <section className="panel space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-ink">Today&apos;s Mission</h2>
                <p className="text-xs text-ink-muted">
                  {completedCount} of {missions.length} completed · {dueCount} cards currently due
                </p>
              </div>
              <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">
                {missions.length > 0
                  ? Math.round((completedCount / missions.length) * 100)
                  : 0}
                %
              </span>
            </div>

            <ul className="space-y-2.5">
              {missions.map((m) => (
                <li
                  key={m.id}
                  className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 transition ${
                    m.completed
                      ? "border-emerald-200 bg-emerald-50/50"
                      : "border-border bg-surface-muted/40"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleMission(m.id)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    {m.completed ? (
                      <CheckCircle2
                        className="h-5 w-5 shrink-0 text-emerald-600"
                        aria-hidden="true"
                      />
                    ) : (
                      <Circle
                        className="h-5 w-5 shrink-0 text-ink-muted"
                        aria-hidden="true"
                      />
                    )}
                    <span
                      className={`text-sm font-medium ${
                        m.completed ? "line-through text-ink-muted" : "text-ink"
                      }`}
                    >
                      {m.label}
                    </span>
                  </button>
                  <Link
                    href={m.href}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-semibold text-primary hover:border-primary"
                  >
                    Open
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      {/* Recent Focus Sessions */}
      {recentSessions.length > 0 && (
        <section className="panel space-y-3">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-ink">
            <Clock className="h-4 w-4 text-primary" aria-hidden="true" />
            Recent Completed Sessions
          </h2>
          <ul className="divide-y divide-border text-xs">
            {recentSessions.slice(0, 5).map((s) => (
              <li
                key={s.id}
                className="flex items-center justify-between gap-2 py-2.5"
              >
                <span className="font-medium text-ink">
                  {Math.round(s.duration_seconds / 60)} min focus ·{" "}
                  {s.concepts_improved} steps completed
                </span>
                <span className="text-ink-muted">
                  {new Date(s.completed_at).toLocaleDateString()}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
