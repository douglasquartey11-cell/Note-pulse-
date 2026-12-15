"use client";

import { useEffect, useState } from "react";
import {
  BookOpenCheck,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Layers,
  UploadCloud,
} from "lucide-react";

type WorkflowStage = 0 | 1 | 2 | 3;
type PreviewTab = "flashcards" | "quiz" | "summary" | "plan";

const STAGES: Array<{ id: WorkflowStage; step: string; label: string }> = [
  { id: 0, step: "01", label: "Upload" },
  { id: 1, step: "02", label: "Analyzing" },
  { id: 2, step: "03", label: "Generating" },
  { id: 3, step: "04", label: "Ready to study" },
];

export function HeroWorkflowDemo() {
  const [stage, setStage] = useState<WorkflowStage>(3);
  const [userControlled, setUserControlled] = useState(false);
  const [activeTab, setActiveTab] = useState<PreviewTab>("flashcards");
  const [cardFlipped, setCardFlipped] = useState(false);
  const [demoQuizPick, setDemoQuizPick] = useState<number | null>(null);

  useEffect(() => {
    if (userControlled) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    // Start from stage 0 on mount and step through once smoothly to stage 3
    setStage(0);
    const timers: ReturnType<typeof setTimeout>[] = [
      setTimeout(() => setStage(1), 1500),
      setTimeout(() => setStage(2), 3100),
      setTimeout(() => setStage(3), 4700),
    ];
    return () => timers.forEach(clearTimeout);
  }, [userControlled]);

  const handleSelectStage = (next: WorkflowStage) => {
    setUserControlled(true);
    setStage(next);
  };

  return (
    <div
      className="panel relative overflow-hidden !p-0"
      aria-label="Interactive preview of the NotePulse study workflow"
    >
      {/* Top workspace window chrome */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e4eaf7] bg-[#f8faff] px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-[#d2dcf3]" aria-hidden="true" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#d2dcf3]" aria-hidden="true" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#d2dcf3]" aria-hidden="true" />
          <span className="type-badge ml-1 text-[#46507a]">
            Control Systems · Week 4 Lecture.pptx
          </span>
        </div>
        <span className="type-badge rounded-full bg-[#0a6de4]/12 px-2.5 py-0.5 text-[#1259cd]">
          22 slides · Grounded
        </span>
      </div>

      {/* 4-step pipeline stepper */}
      <div
        role="tablist"
        aria-label="Workflow stages"
        className="grid grid-cols-2 gap-1.5 border-b border-[#e4eaf7] p-3 sm:grid-cols-4 sm:px-5"
      >
        {STAGES.map((item) => {
          const isActive = stage === item.id;
          const isComplete = stage > item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => handleSelectStage(item.id)}
              className={`type-badge flex cursor-pointer items-center justify-center gap-1.5 rounded-[8px] px-2.5 py-2 transition focus-visible:outline-2 focus-visible:outline-[#0a6de4] ${
                isActive
                  ? "bg-[#1259cd] text-white"
                  : isComplete
                    ? "bg-[#0a6de4]/10 text-[#070141]"
                    : "bg-[#f4f7fd] text-[#46507a] hover:bg-[#eaf0fb]"
              }`}
            >
              {isComplete ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-[#0a6de4]" aria-hidden="true" />
              ) : (
                <span className="opacity-75">{item.step}</span>
              )}
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Live Stage Body */}
      <div className="min-h-[280px] p-5 sm:p-6">
        {stage === 0 && (
          <div className="flex flex-col items-center justify-center rounded-[10px] border-2 border-dashed border-[#c4d0ee] bg-[#f8faff] px-5 py-10 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-[10px] bg-[#1259cd] text-white">
              <UploadCloud className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="type-nav mt-3 font-semibold text-[#070141]">
              Week_4_Dynamic_Systems.pptx
            </p>
            <p className="type-badge mt-1 !font-normal text-[#46507a]">
              6.4 MB · Direct private upload · 22 slides verified
            </p>
            <div className="mt-4 h-2 w-48 overflow-hidden rounded-full bg-[#e4eaf7]">
              <div className="h-full w-full rounded-full bg-[#0a6de4]" />
            </div>
          </div>
        )}

        {stage === 1 && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="type-nav font-semibold text-[#070141]">
                Analyzing course structure &amp; concepts
              </p>
              <span className="type-badge text-[#1259cd]">22 slides parsed</span>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-3">
              {[
                { label: "Topics detected", value: "6 core topics" },
                { label: "Formulas found", value: "9 equations" },
                { label: "Est. study time", value: "35 minutes" },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-[10px] border border-[#e4eaf7] bg-[#f8faff] p-3.5"
                >
                  <p className="type-badge !font-normal text-[#46507a]">{stat.label}</p>
                  <p className="type-nav mt-1 font-semibold text-[#070141]">{stat.value}</p>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              {[
                "First-Order RC Response",
                "Time Constant (τ = RC)",
                "Transfer Functions G(s)",
                "Laplace Poles & Stability",
                "Step Input Behavior",
              ].map((topic) => (
                <span
                  key={topic}
                  className="type-badge rounded-full border border-[#d8e0f5] bg-white px-3 py-1 text-[#070141]"
                >
                  {topic}
                </span>
              ))}
            </div>
          </div>
        )}

        {stage === 2 && (
          <div className="space-y-3">
            <p className="type-nav font-semibold text-[#070141]">
              Generating grounded study material
            </p>
            {[
              {
                icon: Layers,
                title: "24 page-cited flashcards",
                detail: "Mapped to slides 1–22 for FSRS review",
                pct: "100%",
              },
              {
                icon: ClipboardCheck,
                title: "20-question practice quiz",
                detail: "Distinct concepts with slide explanations",
                pct: "100%",
              },
              {
                icon: BookOpenCheck,
                title: "Structured summary & formula sheet",
                detail: "Worked examples + key definitions",
                pct: "100%",
              },
              {
                icon: CalendarClock,
                title: "Weekly revision schedule",
                detail: "Balanced against your exam date",
                pct: "Ready",
              },
            ].map(({ icon: Icon, title, detail, pct }) => (
              <div
                key={title}
                className="flex items-center justify-between gap-3 rounded-[10px] border border-[#e4eaf7] bg-[#f8faff] px-3.5 py-2.5"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <Icon className="h-4 w-4 shrink-0 text-[#1259cd]" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="type-nav truncate text-[#070141]">{title}</p>
                    <p className="type-badge truncate !font-normal text-[#46507a]">
                      {detail}
                    </p>
                  </div>
                </div>
                <span className="type-badge shrink-0 rounded-full bg-emerald-50 px-2.5 py-0.5 text-emerald-700">
                  {pct}
                </span>
              </div>
            ))}
          </div>
        )}

        {stage === 3 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["flashcards", "Flashcards", Layers],
                  ["quiz", "Smart Quiz", ClipboardCheck],
                  ["summary", "Summary", FileText],
                  ["plan", "Study Plan", CalendarClock],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setUserControlled(true);
                    setActiveTab(id);
                  }}
                  className={`type-badge inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] px-3 py-1.5 transition ${
                    activeTab === id
                      ? "bg-[#0a6de4] text-white"
                      : "bg-[#f4f7fd] text-[#46507a] hover:text-[#070141]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>

            {activeTab === "flashcards" && (
              <div className="rounded-[12px] border border-[#d8e0f5] bg-[#f8faff] p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="type-badge text-[#1259cd]">
                    {cardFlipped ? "Answer" : "Flashcard · Tap to flip"}
                  </span>
                  <span className="type-badge rounded-full bg-[#0a6de4]/12 px-2.5 py-0.5 text-[#070141]">
                    Slide 12
                  </span>
                </div>
                <p className="type-h3 mt-3 text-[#070141]">
                  {cardFlipped
                    ? "Its internal state (stored capacitor charge) cannot change instantaneously, so voltage rises exponentially with time constant τ = R·C."
                    : "Why does a first-order RC circuit rise gradually instead of jumping instantaneously on a step input?"}
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#e4eaf7] pt-3">
                  <button
                    type="button"
                    onClick={() => setCardFlipped((f) => !f)}
                    className="type-badge cursor-pointer rounded-[8px] bg-[#1259cd] px-3 py-1.5 text-white transition hover:bg-[#070141]"
                  >
                    {cardFlipped ? "Show question" : "Reveal answer"}
                  </button>
                  <span className="type-badge !font-normal text-[#46507a]">
                    FSRS next review: Good → 3 days
                  </span>
                </div>
              </div>
            )}

            {activeTab === "quiz" && (
              <div className="space-y-2.5 rounded-[12px] border border-[#d8e0f5] bg-[#f8faff] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="type-badge text-[#1259cd]">Try a sample question</span>
                  <span className="type-badge text-[#46507a]">Slide 15</span>
                </div>
                <p className="type-nav font-semibold text-[#070141]">
                  For a first-order RC circuit, how is the time constant τ defined?
                </p>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {["τ = R × C", "τ = R / C", "τ = 1 / (R + C)", "τ = C / R"].map(
                    (opt, idx) => {
                      const picked = demoQuizPick === idx;
                      const isCorrect = idx === 0;
                      let cls =
                        "border-[#d8e0f5] bg-white text-[#070141] hover:border-[#0a6de4]";
                      if (demoQuizPick !== null) {
                        if (isCorrect)
                          cls = "border-emerald-400 bg-emerald-50 text-emerald-900";
                        else if (picked)
                          cls = "border-red-400 bg-red-50 text-red-900";
                      }
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setDemoQuizPick(idx)}
                          className={`type-badge cursor-pointer rounded-[8px] border px-3 py-2 text-left transition ${cls}`}
                        >
                          {opt}
                        </button>
                      );
                    }
                  )}
                </div>
                {demoQuizPick !== null && (
                  <p className="type-badge !font-normal text-[#070141]">
                    {demoQuizPick === 0 ? "Correct — " : "Answer: τ = R × C — "}
                    Slide 15 defines τ = R·C as the time to reach 63.2% of steady-state.
                  </p>
                )}
              </div>
            )}

            {activeTab === "summary" && (
              <div className="space-y-2.5 rounded-[12px] border border-[#d8e0f5] bg-[#f8faff] p-4">
                <span className="type-badge text-[#1259cd]">
                  Structured Summary · Exportable to PDF
                </span>
                <p className="type-nav font-semibold text-[#070141]">
                  First-Order Dynamic Systems
                </p>
                <p className="type-badge !font-normal leading-relaxed text-[#46507a]">
                  Step responses follow y(t) = K(1 − e^(−t/τ)). Stability requires all
                  transfer-function poles to lie in the open left-half s-plane (Slides 9–18).
                </p>
                <div className="rounded-[8px] bg-[#edf1fb] px-3 py-2 font-mono text-xs text-[#1259cd]">
                  G(s) = K / (τs + 1) &nbsp;·&nbsp; τ = R · C
                </div>
              </div>
            )}

            {activeTab === "plan" && (
              <div className="space-y-2 rounded-[12px] border border-[#d8e0f5] bg-[#f8faff] p-4">
                <div className="flex items-center justify-between">
                  <span className="type-badge text-[#1259cd]">Today&apos;s Study Plan</span>
                  <span className="type-badge text-[#46507a]">Est. 35 min</span>
                </div>
                {[
                  ["Review 24 due flashcards", "12 min"],
                  ["Practice weak topic: Laplace Transforms", "15 min"],
                  ["10-question checkpoint quiz", "8 min"],
                ].map(([label, mins]) => (
                  <div
                    key={label}
                    className="flex items-center justify-between rounded-[8px] bg-white px-3 py-2 text-xs"
                  >
                    <span className="font-medium text-[#070141]">{label}</span>
                    <span className="text-[#46507a]">{mins}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
