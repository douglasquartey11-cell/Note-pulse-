"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  SlidersHorizontal,
} from "lucide-react";
import type { WeeklyAvailabilityMinutes } from "@/types/database";
import {
  buildWeeklySchedule,
  WEEKDAY_KEYS,
  WEEKDAY_LABELS,
  type ScheduleBlock,
  type ScheduleCardInput,
  type ScheduleCompletionKey,
  type ScheduleCourseInput,
} from "@/lib/schedule/builder";
import { COURSE_COLOR_STYLES } from "@/lib/courses/validation";

interface WeeklyScheduleViewProps {
  startDateIso: string;
  initialAvailability: WeeklyAvailabilityMinutes;
  initialDailyNewCardLimit: number;
  courses: ScheduleCourseInput[];
  cards: ScheduleCardInput[];
  initialCompletions: ScheduleCompletionKey[];
}

const BLOCK_TYPE_STYLES: Record<
  ScheduleBlock["blockType"],
  { label: string; badge: string }
> = {
  review_cards: {
    label: "Review cards",
    badge: "bg-[#1259cd] text-white",
  },
  new_cards: {
    label: "New cards",
    badge: "bg-[#0a6de4] text-white",
  },
  practice_quiz: {
    label: "Practice quiz",
    badge: "bg-[#070141] text-[#7cc0ff]",
  },
};

function formatMinutes(totalMin: number): string {
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

export function WeeklyScheduleView({
  startDateIso,
  initialAvailability,
  initialDailyNewCardLimit,
  courses,
  cards,
  initialCompletions,
}: WeeklyScheduleViewProps) {
  const router = useRouter();
  const [availability, setAvailability] =
    useState<WeeklyAvailabilityMinutes>(initialAvailability);
  const [dailyNewCardLimit, setDailyNewCardLimit] = useState(
    initialDailyNewCardLimit
  );
  const [completions, setCompletions] =
    useState<ScheduleCompletionKey[]>(initialCompletions);
  const [showSettings, setShowSettings] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsSavedMessage, setPrefsSavedMessage] = useState<string | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);

  const schedule = useMemo(
    () =>
      buildWeeklySchedule({
        startDate: new Date(`${startDateIso}T00:00:00.000Z`),
        availability,
        dailyNewCardLimit,
        courses,
        cards,
        completions,
      }),
    [startDateIso, availability, dailyNewCardLimit, courses, cards, completions]
  );

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPrefs(true);
    setError(null);
    setPrefsSavedMessage(null);

    try {
      const res = await fetch("/api/schedule/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          weeklyAvailabilityMinutes: availability,
          dailyNewCardLimit,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "Failed to save study availability.");
      }
      setPrefsSavedMessage("Availability saved and schedule updated.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save settings.");
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleToggleBlock = async (
    dateIso: string,
    block: ScheduleBlock
  ) => {
    const key = `${dateIso}|${block.courseId}|${block.blockType}`;
    const nextCompleted = !block.completed;
    setTogglingKey(key);
    setError(null);

    // Optimistic update
    setCompletions((prev) => {
      const filtered = prev.filter(
        (c) =>
          !(
            c.scheduledDate === dateIso &&
            c.courseId === block.courseId &&
            c.blockType === block.blockType
          )
      );
      return nextCompleted
        ? [
            ...filtered,
            {
              scheduledDate: dateIso,
              courseId: block.courseId,
              blockType: block.blockType,
            },
          ]
        : filtered;
    });

    try {
      const res = await fetch("/api/schedule/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId: block.courseId,
          scheduledDate: dateIso,
          blockType: block.blockType,
          completed: nextCompleted,
        }),
      });
      if (!res.ok) {
        const json = (await res.json()) as { error?: string };
        throw new Error(json.error || "Could not update block.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed.");
      router.refresh();
    } finally {
      setTogglingKey(null);
    }
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="type-h1">Weekly Revision Schedule</h1>
          <p className="type-body mt-1 text-[#46507a]">
            Deterministic 7-day plan built directly from your due FSRS cards, exam
            dates, and available study time.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowSettings((prev) => !prev)}
          aria-expanded={showSettings}
          className={showSettings ? "btn-primary" : "btn-secondary"}
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          {showSettings ? "Hide study hours" : "Edit study hours"}
        </button>
      </header>

      {/* Availability Preferences Editor */}
      {showSettings && (
        <section
          aria-labelledby="availability-heading"
          className="panel space-y-4 border-[#1259cd]/45"
        >
          <div>
            <h2 id="availability-heading" className="type-h3">
              Available study time (minutes per day)
            </h2>
            <p className="type-badge mt-1 !font-normal text-[#46507a]">
              Adjust your daily budget below — the 7-day plan recalculates
              instantly.
            </p>
          </div>

          <form
            onSubmit={(e) => void handleSavePreferences(e)}
            className="space-y-4"
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
              {WEEKDAY_KEYS.map((dayKey) => (
                <div key={dayKey}>
                  <label
                    htmlFor={`avail-${dayKey}`}
                    className="type-badge block text-[#070141]"
                  >
                    {WEEKDAY_LABELS[dayKey]} (min)
                  </label>
                  <input
                    id={`avail-${dayKey}`}
                    type="number"
                    min={0}
                    max={480}
                    step={5}
                    value={availability[dayKey]}
                    onChange={(e) => {
                      const val = Math.max(
                        0,
                        Math.min(480, Number.parseInt(e.target.value, 10) || 0)
                      );
                      setAvailability((prev) => ({ ...prev, [dayKey]: val }));
                    }}
                    className="mt-1.5 block h-11 w-full rounded-[8px] border border-[#c4d0ee] bg-white px-3 text-[15px] text-[#070141] focus:border-[#1259cd] focus:outline-none focus:ring-2 focus:ring-[#1259cd]/20"
                  />
                </div>
              ))}
            </div>

            <div className="flex flex-col gap-4 border-t border-[#e7ecf8] pt-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="max-w-xs">
                <label
                  htmlFor="daily-new-limit"
                  className="type-nav block text-[#070141]"
                >
                  Daily new cards cap
                </label>
                <input
                  id="daily-new-limit"
                  type="number"
                  min={1}
                  max={200}
                  value={dailyNewCardLimit}
                  onChange={(e) =>
                    setDailyNewCardLimit(
                      Math.max(
                        1,
                        Math.min(200, Number.parseInt(e.target.value, 10) || 1)
                      )
                    )
                  }
                  className="mt-1.5 block h-11 w-32 rounded-[8px] border border-[#c4d0ee] bg-white px-3 text-[15px] text-[#070141] focus:border-[#1259cd] focus:outline-none focus:ring-2 focus:ring-[#1259cd]/20"
                />
              </div>

              <button
                type="submit"
                disabled={savingPrefs}
                className="btn-primary"
              >
                {savingPrefs && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                {savingPrefs ? "Saving..." : "Save study hours"}
              </button>
            </div>
          </form>

          {prefsSavedMessage && (
            <p
              role="status"
              aria-live="polite"
              className="type-badge inline-flex items-center gap-1.5 text-emerald-800"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              {prefsSavedMessage}
            </p>
          )}
        </section>
      )}

      {/* Weekly Summary Metrics */}
      <section
        aria-label="Weekly schedule summary"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <div className="panel">
          <p className="type-badge uppercase tracking-wide text-[#46507a]">
            Planned / Available
          </p>
          <p className="type-h2 mt-2">
            {formatMinutes(schedule.summary.totalPlannedMinutes)}{" "}
            <span className="type-nav text-[#46507a]">
              / {formatMinutes(schedule.summary.totalAvailableMinutes)}
            </span>
          </p>
        </div>

        <div className="panel">
          <p className="type-badge uppercase tracking-wide text-[#46507a]">
            Scheduled reviews
          </p>
          <p className="type-h2 mt-2">{schedule.summary.totalReviewCards}</p>
        </div>

        <div className="panel">
          <p className="type-badge uppercase tracking-wide text-[#46507a]">
            New cards planned
          </p>
          <p className="type-h2 mt-2">{schedule.summary.totalNewCards}</p>
        </div>

        <div className="panel">
          <p className="type-badge uppercase tracking-wide text-[#46507a]">
            Practice quizzes
          </p>
          <p className="type-h2 mt-2">{schedule.summary.totalQuizBlocks}</p>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[12px] border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {schedule.summary.overloadWarning && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-[12px] border border-[#1259cd]/45 bg-[#0a6de4]/15 p-4 text-[#070141]"
        >
          <AlertTriangle
            className="mt-0.5 h-5 w-5 shrink-0 text-[#1259cd]"
            aria-hidden="true"
          />
          <div>
            <p className="type-nav !font-semibold">Schedule capacity warning</p>
            <p className="type-body mt-0.5 text-sm">
              {schedule.summary.overloadWarning}
            </p>
          </div>
        </div>
      )}

      {/* Empty state if student has no courses/cards */}
      {courses.length === 0 || (cards.length === 0 && !courses.some((c) => c.hasQuiz)) ? (
        <section className="panel border-dashed border-[#1259cd]/45 py-12 text-center">
          <CalendarClock
            className="mx-auto h-9 w-9 text-[#1259cd]"
            aria-hidden="true"
          />
          <h2 className="type-h2 mt-4">Upload your first lecture</h2>
          <p className="type-body mx-auto mt-2 max-w-md text-[#46507a]">
            Once you add courses with optional exam dates and generate flashcards or
            quizzes, your 7-day revision plan will appear here automatically.
          </p>
          <div className="mt-6 flex justify-center">
            <Link href="/courses" className="btn-primary">
              Go to Courses
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </section>
      ) : (
        /* 7-Day Rolling Plan */
        <section aria-label="Seven-day revision plan" className="space-y-4">
          {schedule.days.map((day) => {
            const utilizationPct =
              day.availableMinutes > 0
                ? Math.min(
                    100,
                    Math.round((day.plannedMinutes / day.availableMinutes) * 100)
                  )
                : 0;

            return (
              <article
                key={day.dateIso}
                className={`panel ${
                  day.isToday ? "border-2 border-[#1259cd]" : ""
                }`}
              >
                <div className="flex flex-col gap-3 border-b border-[#e7ecf8] pb-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3">
                    <div
                      className={`flex h-11 min-w-[56px] flex-col items-center justify-center rounded-[8px] px-2 ${
                        day.isToday
                          ? "bg-[#1259cd] text-white"
                          : "bg-[#edf1fb] text-[#070141]"
                      }`}
                    >
                      <span className="type-badge uppercase">
                        {day.weekdayLabel}
                      </span>
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="type-h3">{day.displayDate}</h2>
                        {day.isToday && (
                          <span className="type-badge rounded-full bg-[#0a6de4] px-2.5 py-0.5 text-white">
                            Today
                          </span>
                        )}
                      </div>
                      <p className="type-badge mt-0.5 !font-normal text-[#46507a]">
                        {day.blocks.length}{" "}
                        {day.blocks.length === 1 ? "study block" : "study blocks"}
                      </p>
                    </div>
                  </div>

                  <div className="w-full sm:w-52">
                    <div className="type-badge flex items-center justify-between text-[#46507a]">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        {formatMinutes(day.plannedMinutes)} planned
                      </span>
                      <span>{formatMinutes(day.availableMinutes)} avail</span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#d8e0f5]">
                      <div
                        className={`h-full rounded-full transition-all ${
                          day.isToday ? "bg-[#0a6de4]" : "bg-[#1259cd]"
                        }`}
                        style={{ width: `${utilizationPct}%` }}
                      />
                    </div>
                  </div>
                </div>

                {day.blocks.length === 0 ? (
                  <p className="type-nav pt-4 text-[#46507a]">
                    {day.availableMinutes === 0
                      ? "Rest day — 0 study minutes scheduled."
                      : "Light day — no due cards or quizzes scheduled."}
                  </p>
                ) : (
                  <ul className="mt-4 space-y-2.5">
                    {day.blocks.map((block) => {
                      const blockKey = `${day.dateIso}|${block.courseId}|${block.blockType}`;
                      const typeStyle = BLOCK_TYPE_STYLES[block.blockType];
                      const colorStyle =
                        COURSE_COLOR_STYLES[block.courseColor] ??
                        COURSE_COLOR_STYLES.indigo;

                      const itemLabel =
                        block.blockType === "practice_quiz"
                          ? "1 quiz session"
                          : `${block.itemCount} ${
                              block.itemCount === 1 ? "card" : "cards"
                            }`;

                      return (
                        <li
                          key={blockKey}
                          className={`glass-inset flex flex-col gap-3 rounded-[10px] p-3.5 transition sm:flex-row sm:items-center sm:justify-between ${
                            block.completed
                              ? "opacity-70"
                              : "hover:border-[#0a6de4]"
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            <button
                              type="button"
                              role="checkbox"
                              aria-checked={block.completed}
                              aria-label={`Mark ${block.courseTitle} ${typeStyle.label} complete`}
                              disabled={togglingKey === blockKey}
                              onClick={() =>
                                void handleToggleBlock(day.dateIso, block)
                              }
                              className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] border transition focus-visible:outline-2 focus-visible:outline-[#1259cd] ${
                                block.completed
                                  ? "border-[#1259cd] bg-[#1259cd] text-white"
                                  : "border-[#1259cd]/45 bg-white hover:bg-[#0a6de4]/15"
                              }`}
                            >
                              {block.completed && (
                                <Check className="h-4 w-4" aria-hidden="true" />
                              )}
                            </button>

                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`type-badge rounded-full px-2.5 py-0.5 ${typeStyle.badge}`}
                                >
                                  {typeStyle.label}
                                </span>
                                <span
                                  className={`type-badge inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 ${colorStyle.badge}`}
                                >
                                  <span
                                    className={`h-2 w-2 rounded-full ${colorStyle.dot}`}
                                    aria-hidden="true"
                                  />
                                  {block.courseTitle}
                                </span>
                              </div>

                              <p
                                className={`type-nav mt-1.5 text-[#070141] ${
                                  block.completed ? "line-through" : ""
                                }`}
                              >
                                {itemLabel} · ~{block.estimatedMinutes} min
                              </p>
                              <p className="type-badge mt-0.5 !font-normal text-[#46507a]">
                                {block.reason}
                              </p>
                            </div>
                          </div>

                          <Link
                            href={block.href}
                            className="btn-secondary !h-10 shrink-0 !px-3.5 !text-xs"
                          >
                            Start
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
