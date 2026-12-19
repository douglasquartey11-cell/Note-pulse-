"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  FileText,
  Layers,
  MessageSquareText,
} from "lucide-react";

export interface CourseWeekItem {
  label: string;
  masteryPct: number;
  isFocusWeek: boolean;
  documents: Array<{ id: string; file_name: string; page_count: number | null }>;
  cardsCount: number;
  dueCardsCount: number;
  quizCount: number;
  mistakesCount: number;
  recentMistakes: Array<{ question: string; misconception: string | null }>;
}

interface CourseWeekMasteryProps {
  courseId: string;
  weeks: CourseWeekItem[];
}

export function CourseWeekMastery({ courseId, weeks }: CourseWeekMasteryProps) {
  const defaultWeek = useMemo(
    () => weeks.find((w) => w.isFocusWeek)?.label ?? weeks[0]?.label ?? "",
    [weeks]
  );
  const [selectedLabel, setSelectedLabel] = useState(defaultWeek);

  if (weeks.length === 0) return null;

  const activeWeek =
    weeks.find((w) => w.label === selectedLabel) ?? weeks[0];

  return (
    <section
      aria-labelledby="course-weeks-heading"
      className="panel space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="course-weeks-heading" className="type-h3">
            Course &amp; Week Mastery
          </h2>
          <p className="type-badge mt-0.5 !font-normal text-[#46507a]">
            Select any week or module to inspect notes, flashcards, mistakes, and focus areas.
          </p>
        </div>
        <Link
          href={`/exams?courseId=${encodeURIComponent(courseId)}`}
          className="type-badge font-semibold text-[#1259cd] hover:underline"
        >
          Exam Readiness →
        </Link>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        {/* Left: Week-by-Week Mastery List */}
        <ul className="space-y-2">
          {weeks.map((w) => {
            const selected = w.label === activeWeek.label;
            return (
              <li key={w.label}>
                <button
                  type="button"
                  onClick={() => setSelectedLabel(w.label)}
                  className={`w-full rounded-xl border p-3 text-left transition ${
                    selected
                      ? "border-[#0a6de4] bg-[#0a6de4]/8"
                      : "border-[#e7ecf8] bg-[#f6f8fc]/70 hover:border-[#c4d0ee]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="type-nav font-semibold text-[#070141]">
                      {w.label}
                      {w.isFocusWeek && (
                        <span className="ml-2 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                          Focus here
                        </span>
                      )}
                    </span>
                    <span className="type-badge font-bold text-[#070141]">
                      {w.masteryPct}%
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#e7ecf8]">
                    <div
                      className={`h-full rounded-full ${
                        w.masteryPct >= 75
                          ? "bg-emerald-500"
                          : w.masteryPct >= 50
                            ? "bg-[#0a6de4]"
                            : "bg-rose-500"
                      }`}
                      style={{ width: `${Math.max(w.masteryPct, 4)}%` }}
                    />
                  </div>
                </button>
              </li>
            );
          })}
        </ul>

        {/* Right: Selected Week Workspace */}
        <div className="rounded-xl border border-[#d8e0f5] bg-[#f6f8fc]/80 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e7ecf8] pb-3">
            <div>
              <h3 className="text-base font-bold text-[#070141]">
                {activeWeek.label}
              </h3>
              <p className="text-xs text-[#46507a]">
                {activeWeek.documents.length}{" "}
                {activeWeek.documents.length === 1 ? "lecture file" : "lecture files"} ·{" "}
                {activeWeek.cardsCount} flashcards · {activeWeek.dueCardsCount} due ·{" "}
                {activeWeek.quizCount} {activeWeek.quizCount === 1 ? "quiz" : "quizzes"}
              </p>
            </div>
            <span className="rounded-full bg-[#1259cd]/10 px-3 py-1 text-xs font-bold text-[#1259cd]">
              {activeWeek.masteryPct}% mastery
            </span>
          </div>

          {/* Week Notes */}
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#46507a]">
              Notes in {activeWeek.label}
            </p>
            <ul className="space-y-1.5">
              {activeWeek.documents.map((doc) => (
                <li
                  key={doc.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[#e7ecf8] bg-white px-3 py-2 text-xs"
                >
                  <span className="flex min-w-0 items-center gap-1.5 font-medium text-[#070141]">
                    <FileText
                      className="h-3.5 w-3.5 shrink-0 text-[#1259cd]"
                      aria-hidden="true"
                    />
                    <span className="truncate">{doc.file_name}</span>
                  </span>
                  <Link
                    href={`/learn?courseId=${encodeURIComponent(courseId)}&documentId=${encodeURIComponent(doc.id)}`}
                    className="shrink-0 font-semibold text-[#1259cd] hover:underline"
                  >
                    Learn →
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Recorded Mistakes in this Week */}
          {activeWeek.mistakesCount > 0 && (
            <div className="space-y-1.5">
              <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-rose-700">
                <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Recent mistakes ({activeWeek.mistakesCount})
              </p>
              <ul className="space-y-1.5">
                {activeWeek.recentMistakes.slice(0, 2).map((m, idx) => (
                  <li
                    key={idx}
                    className="rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2 text-xs text-rose-950"
                  >
                    <p className="font-semibold line-clamp-1">{m.question}</p>
                    {m.misconception && (
                      <p className="mt-0.5 text-[11px] text-rose-800 line-clamp-2">
                        {m.misconception}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Quick Actions */}
          <div className="flex flex-wrap gap-2 pt-1">
            {activeWeek.documents[0] && (
              <Link
                href={`/learn?courseId=${encodeURIComponent(courseId)}&documentId=${encodeURIComponent(activeWeek.documents[0].id)}`}
                className="btn-primary !h-9 inline-flex items-center gap-1.5 px-3 text-xs"
              >
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                Learn {activeWeek.label}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            )}
            <Link
              href={`/study?courseId=${encodeURIComponent(courseId)}`}
              className="btn-secondary !h-9 inline-flex items-center gap-1.5 px-3 text-xs"
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              Review Cards
            </Link>
            <Link
              href={`/tutor?courseId=${encodeURIComponent(courseId)}`}
              className="btn-secondary !h-9 inline-flex items-center gap-1.5 px-3 text-xs"
            >
              <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
              Ask Tutor
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
