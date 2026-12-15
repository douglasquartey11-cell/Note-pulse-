"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  GraduationCap,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import type { StudyLevel } from "@/types/database";

const SUBJECT_PRESETS = [
  "Electrical Engineering",
  "Computer Science",
  "Mathematics",
  "Physics",
  "Biology",
  "Chemistry",
  "Medicine",
  "Economics",
  "Law",
  "Psychology",
  "Mechanical Engineering",
  "Business",
];

const DAILY_TIME_OPTIONS = [
  { minutes: 30, label: "30 minutes", desc: "Light daily consistency" },
  { minutes: 60, label: "1 hour", desc: "Balanced exam preparation" },
  { minutes: 120, label: "2 hours", desc: "Focused semester workload" },
  { minutes: 180, label: "3+ hours", desc: "Intensive exam revision" },
] as const;

interface ExamDraft {
  title: string;
  examDate: string;
}

interface OnboardingWizardProps {
  initialLevel?: StudyLevel | null;
  initialSubjects?: string[];
  initialDailyMinutes?: number;
}

export function OnboardingWizard({
  initialLevel = "university",
  initialSubjects = [],
  initialDailyMinutes = 60,
}: OnboardingWizardProps) {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [studyLevel, setStudyLevel] = useState<StudyLevel>(
    initialLevel ?? "university"
  );
  const [subjects, setSubjects] = useState<string[]>(initialSubjects);
  const [customSubject, setCustomSubject] = useState("");
  const [exams, setExams] = useState<ExamDraft[]>([
    { title: "", examDate: "" },
  ]);
  const [dailyMinutes, setDailyMinutes] = useState<number>(initialDailyMinutes);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleSubject = (subj: string) => {
    setSubjects((prev) =>
      prev.includes(subj)
        ? prev.filter((s) => s !== subj)
        : prev.length < 12
          ? [...prev, subj]
          : prev
    );
  };

  const addCustomSubject = () => {
    const trimmed = customSubject.trim();
    if (!trimmed || subjects.includes(trimmed) || subjects.length >= 12) return;
    setSubjects((prev) => [...prev, trimmed]);
    setCustomSubject("");
  };

  const handleFinish = async () => {
    setSaving(true);
    setError(null);
    try {
      const validExams = exams
        .map((e) => ({
          title: e.title.trim(),
          examDate: e.examDate.trim() || null,
        }))
        .filter((e) => e.title.length > 0);

      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studyLevel,
          subjects,
          dailyMinutes,
          exams: validExams,
        }),
      });

      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "Could not save your study plan.");
      }

      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save preferences."
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="type-badge uppercase tracking-wider text-[#1259cd]">
            Step {step} of 5 · Personalize NotePulse
          </p>
          <h1 className="type-h2 mt-1">Set up your study plan</h1>
        </div>
        <Link
          href="/dashboard"
          className="type-nav text-sm text-[#46507a] hover:text-[#1259cd] hover:underline"
        >
          Skip for now
        </Link>
      </div>

      {/* Progress Bar */}
      <div className="h-2 w-full overflow-hidden rounded-full bg-[#e4eaf7]">
        <div
          className="h-full rounded-full bg-[#0a6de4] transition-all duration-300"
          style={{ width: `${(step / 5) * 100}%` }}
        />
      </div>

      <section className="panel space-y-6 p-6 sm:p-8">
        {step === 1 && (
          <div className="space-y-4">
            <div className="flex items-center gap-2.5">
              <GraduationCap className="h-5 w-5 text-[#1259cd]" aria-hidden="true" />
              <h2 className="type-h3">What are you studying?</h2>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {(
                [
                  ["university", "University", "Undergraduate or graduate courses"],
                  ["high_school", "High School", "A-Levels, IB, AP, or GCSE"],
                  ["self_learning", "Self-learning", "Certifications & independent study"],
                ] as const
              ).map(([value, label, desc]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setStudyLevel(value)}
                  className={`cursor-pointer rounded-[12px] border p-4 text-left transition ${
                    studyLevel === value
                      ? "border-[#0a6de4] bg-[#0a6de4]/10"
                      : "glass-inset border-[#d8e0f5] hover:border-[#0a6de4]"
                  }`}
                >
                  <p className="type-nav font-semibold text-[#070141]">{label}</p>
                  <p className="type-badge mt-1 !font-normal text-[#46507a]">{desc}</p>
                </button>
              ))}
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <h2 className="type-h3">What subjects do you study?</h2>
            <p className="type-badge !font-normal text-[#46507a]">
              Select as many as apply — you can add or edit courses anytime.
            </p>
            <div className="flex flex-wrap gap-2">
              {SUBJECT_PRESETS.map((subj) => {
                const active = subjects.includes(subj);
                return (
                  <button
                    key={subj}
                    type="button"
                    onClick={() => toggleSubject(subj)}
                    className={`type-badge cursor-pointer rounded-full border px-3.5 py-2 transition ${
                      active
                        ? "border-[#0a6de4] bg-[#0a6de4] text-white"
                        : "border-[#d8e0f5] bg-white text-[#070141] hover:border-[#0a6de4]"
                    }`}
                  >
                    {subj}
                  </button>
                );
              })}
            </div>

            <div className="flex gap-2 pt-2">
              <input
                type="text"
                value={customSubject}
                onChange={(e) => setCustomSubject(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addCustomSubject();
                  }
                }}
                placeholder="Add another subject (e.g. Control Systems)"
                className="h-11 flex-1 rounded-[8px] border border-[#c4d0ee] bg-white px-3.5 text-sm text-[#070141] focus:border-[#0a6de4] focus:outline-none"
              />
              <button
                type="button"
                onClick={addCustomSubject}
                className="btn-secondary !h-11 cursor-pointer"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div className="flex items-center gap-2.5">
              <Calendar className="h-5 w-5 text-[#1259cd]" aria-hidden="true" />
              <h2 className="type-h3">When are your upcoming exams?</h2>
            </div>
            <p className="type-badge !font-normal text-[#46507a]">
              Optional — NotePulse creates courses with exam countdowns and prioritizes urgent exams in your weekly plan.
            </p>

            <div className="space-y-3">
              {exams.map((row, idx) => (
                <div key={idx} className="grid gap-2.5 sm:grid-cols-12">
                  <input
                    type="text"
                    value={row.title}
                    onChange={(e) =>
                      setExams((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, title: e.target.value } : item
                        )
                      )
                    }
                    placeholder="Course name (e.g. Control Systems)"
                    className="h-11 rounded-[8px] border border-[#c4d0ee] bg-white px-3.5 text-sm text-[#070141] sm:col-span-7"
                  />
                  <input
                    type="date"
                    value={row.examDate}
                    onChange={(e) =>
                      setExams((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, examDate: e.target.value } : item
                        )
                      )
                    }
                    aria-label={`Exam date for course ${idx + 1}`}
                    className="h-11 rounded-[8px] border border-[#c4d0ee] bg-white px-3 text-sm text-[#070141] sm:col-span-4"
                  />
                  {exams.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setExams((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label="Remove exam row"
                      className="flex h-11 items-center justify-center rounded-[8px] border border-[#d8e0f5] text-[#46507a] hover:bg-red-50 hover:text-red-700 sm:col-span-1"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {exams.length < 8 && (
              <button
                type="button"
                onClick={() =>
                  setExams((prev) => [...prev, { title: "", examDate: "" }])
                }
                className="btn-secondary !h-10 cursor-pointer !text-sm"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add another course / exam
              </button>
            )}
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4">
            <div className="flex items-center gap-2.5">
              <Clock className="h-5 w-5 text-[#1259cd]" aria-hidden="true" />
              <h2 className="type-h3">How much time can you study each day?</h2>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {DAILY_TIME_OPTIONS.map((opt) => (
                <button
                  key={opt.minutes}
                  type="button"
                  onClick={() => setDailyMinutes(opt.minutes)}
                  className={`cursor-pointer rounded-[12px] border p-4 text-left transition ${
                    dailyMinutes === opt.minutes
                      ? "border-[#0a6de4] bg-[#0a6de4]/10"
                      : "glass-inset border-[#d8e0f5] hover:border-[#0a6de4]"
                  }`}
                >
                  <p className="type-nav font-semibold text-[#070141]">
                    {opt.label}
                  </p>
                  <p className="type-badge mt-1 !font-normal text-[#46507a]">
                    {opt.desc}
                  </p>
                </button>
              ))}
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-4">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden="true" />
              <h2 className="type-h3">Ready to build your study plan</h2>
            </div>
            <div className="glass-inset space-y-2.5 rounded-[12px] p-4 text-sm">
              <p>
                <strong className="text-[#070141]">Study level:</strong>{" "}
                <span className="capitalize text-[#46507a]">
                  {studyLevel.replace("_", " ")}
                </span>
              </p>
              <p>
                <strong className="text-[#070141]">Daily study target:</strong>{" "}
                <span className="text-[#46507a]">{dailyMinutes} minutes/day</span>
              </p>
              <p>
                <strong className="text-[#070141]">Subjects:</strong>{" "}
                <span className="text-[#46507a]">
                  {subjects.length > 0 ? subjects.join(", ") : "None selected yet"}
                </span>
              </p>
              <p>
                <strong className="text-[#070141]">Courses &amp; exams to add:</strong>{" "}
                <span className="text-[#46507a]">
                  {exams.filter((e) => e.title.trim()).length > 0
                    ? exams
                        .filter((e) => e.title.trim())
                        .map((e) =>
                          e.examDate ? `${e.title} (${e.examDate})` : e.title
                        )
                        .join(", ")
                    : "You can add courses anytime from Courses"}
                </span>
              </p>
            </div>
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-[10px] border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            {error}
          </p>
        )}

        <div className="flex items-center justify-between gap-3 border-t border-[#e7ecf8] pt-4">
          <button
            type="button"
            disabled={step === 1 || saving}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="btn-secondary cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back
          </button>

          {step < 5 ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(5, s + 1))}
              className="btn-primary cursor-pointer"
            >
              Continue
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleFinish()}
              className="btn-primary cursor-pointer"
            >
              {saving && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              Create my study plan
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
