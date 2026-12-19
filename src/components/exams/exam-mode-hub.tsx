"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  FileSearch,
  GraduationCap,
  Loader2,
  Play,
  ShieldCheck,
  Target,
  Trash2,
  Upload,
} from "lucide-react";
import {
  buildAdaptiveExamStudyPlan,
  type CourseExamReadiness,
  type MockExamDifficulty,
  type MockExamQuestionType,
  type MockExamRecord,
  type PastPaperAnalysisPayload,
} from "@/lib/exams/readiness";
import type { StudyArtifactRecord } from "@/lib/tutor/modes";
import { MockExamRunner } from "@/components/exams/mock-exam-runner";

export interface ExamCourseOption {
  id: string;
  title: string;
  exam_date: string | null;
}

export interface ExamDocumentOption {
  id: string;
  course_id: string;
  file_name: string;
  page_count: number | null;
}

interface ExamModeHubProps {
  courses: ExamCourseOption[];
  documents: ExamDocumentOption[];
  readinessList: CourseExamReadiness[];
  initialMockExams: MockExamRecord[];
  initialAnalyses: StudyArtifactRecord[];
  initialCourseId: string | null;
  initialTab: "readiness" | "mock" | "past-papers";
  initialQuota: { used: number; remaining: number; limit: number };
}

const QUESTION_TYPE_OPTIONS: Array<{
  value: MockExamQuestionType;
  label: string;
}> = [
  { value: "mcq", label: "Multiple Choice" },
  { value: "true_false", label: "True / False" },
  { value: "short_answer", label: "Short Answer" },
  { value: "calculation", label: "Calculation" },
];

export function ExamModeHub({
  courses,
  documents,
  readinessList,
  initialMockExams,
  initialAnalyses,
  initialCourseId,
  initialTab,
  initialQuota,
}: ExamModeHubProps) {
  const router = useRouter();
  const pastPaperInputRef = useRef<HTMLInputElement | null>(null);

  const defaultCourseId =
    initialCourseId && courses.some((c) => c.id === initialCourseId)
      ? initialCourseId
      : courses[0]?.id ?? "";

  const [activeTab, setActiveTab] = useState<
    "readiness" | "mock" | "past-papers"
  >(initialTab);
  const [selectedCourseId, setSelectedCourseId] = useState(defaultCourseId);
  const [quota, setQuota] = useState(initialQuota);

  // Mock Exam builder state
  const [questionCount, setQuestionCount] = useState<10 | 20 | 40 | 60>(20);
  const [difficulty, setDifficulty] = useState<MockExamDifficulty>("medium");
  const [selectedTypes, setSelectedTypes] = useState<MockExamQuestionType[]>([
    "mcq",
    "short_answer",
  ]);
  const [timeLimitMinutes, setTimeLimitMinutes] = useState<15 | 30 | 60 | 90>(30);
  const [mockExams, setMockExams] = useState<MockExamRecord[]>(initialMockExams);
  const [generatingExam, setGeneratingExam] = useState(false);
  const [examError, setExamError] = useState<string | null>(null);
  const [inlineExam, setInlineExam] = useState<MockExamRecord | null>(null);

  // Past Paper Analysis state
  const [analyses, setAnalyses] = useState<StudyArtifactRecord[]>(initialAnalyses);
  const [activeAnalysisId, setActiveAnalysisId] = useState<string | null>(
    initialAnalyses[0]?.id ?? null
  );
  const [pastPaperDocId, setPastPaperDocId] = useState<string>("");
  const [pastPaperFile, setPastPaperFile] = useState<File | null>(null);
  const [analyzingPaper, setAnalyzingPaper] = useState(false);
  const [paperError, setPaperError] = useState<string | null>(null);
  const [customExamTopicsInput, setCustomExamTopicsInput] = useState("");
  const [customDaysInput, setCustomDaysInput] = useState<string>("");

  const courseById = useMemo(
    () => new Map(courses.map((c) => [c.id, c])),
    [courses]
  );

  const activeReadiness = useMemo(
    () =>
      readinessList.find((r) => r.courseId === selectedCourseId) ??
      readinessList[0] ??
      null,
    [readinessList, selectedCourseId]
  );

  const courseDocs = useMemo(
    () => documents.filter((d) => d.course_id === selectedCourseId),
    [documents, selectedCourseId]
  );

  const activeAnalysis = useMemo(
    () => analyses.find((a) => a.id === activeAnalysisId) ?? analyses[0] ?? null,
    [analyses, activeAnalysisId]
  );

  const adaptiveExamPlan = useMemo(() => {
    if (!activeReadiness) return [];
    const parsedDays = Number(customDaysInput);
    const customTopics = customExamTopicsInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    return buildAdaptiveExamStudyPlan({
      readiness: activeReadiness,
      overrideDays:
        Number.isFinite(parsedDays) && parsedDays >= 2 ? parsedDays : null,
      customTopics,
    });
  }, [activeReadiness, customDaysInput, customExamTopicsInput]);

  function toggleQuestionType(type: MockExamQuestionType) {
    setSelectedTypes((prev) => {
      if (prev.includes(type)) {
        return prev.length > 1 ? prev.filter((t) => t !== type) : prev;
      }
      return [...prev, type];
    });
  }

  function selectMixedPreset() {
    setSelectedTypes(["mcq", "true_false", "short_answer", "calculation"]);
  }

  async function handleCreateMockExam(options?: {
    styleSource?: "course_notes" | "past_papers" | "lecturer_style";
    lecturerStyleNotes?: string;
    focusTopics?: string[];
    customTitle?: string;
  }) {
    if (!selectedCourseId || generatingExam) return;
    setGeneratingExam(true);
    setExamError(null);

    try {
      const res = await fetch("/api/exams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId: selectedCourseId,
          title: options?.customTitle,
          questionCount,
          difficulty,
          questionTypes: selectedTypes,
          timeLimitMinutes,
          styleSource: options?.styleSource ?? "course_notes",
          lecturerStyleNotes: options?.lecturerStyleNotes ?? null,
          focusTopics: options?.focusTopics,
        }),
      });

      const data = (await res.json()) as {
        exam?: MockExamRecord;
        persisted?: boolean;
        quota?: { used: number; remaining: number; limit: number };
        error?: string;
      };

      if (data.quota) setQuota(data.quota);
      if (!res.ok || !data.exam) {
        throw new Error(
          data.error ?? "Could not generate your mock exam right now."
        );
      }

      setMockExams((prev) => [data.exam!, ...prev]);
      if (data.persisted) {
        router.push(`/exams/${data.exam.id}`);
      } else {
        setInlineExam(data.exam);
      }
    } catch (err) {
      setExamError(
        err instanceof Error
          ? err.message
          : "Could not generate your mock exam right now."
      );
    } finally {
      setGeneratingExam(false);
    }
  }

  async function handleDeleteExam(examId: string) {
    setMockExams((prev) => prev.filter((e) => e.id !== examId));
    try {
      await fetch(`/api/exams/${encodeURIComponent(examId)}`, {
        method: "DELETE",
      });
    } catch {
      // Best-effort delete
    }
  }

  async function handleAnalyzePastPaper() {
    if (!selectedCourseId || analyzingPaper) return;
    setAnalyzingPaper(true);
    setPaperError(null);

    try {
      let bodyPayload: Record<string, string>;

      if (pastPaperFile) {
        // Direct signed upload to Supabase Storage (supports up to 100 MB cleanly)
        const urlRes = await fetch("/api/summaries/upload-url", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fileName: pastPaperFile.name,
            fileSizeBytes: pastPaperFile.size,
            contentType: pastPaperFile.type || "application/pdf",
          }),
        });
        const urlData = (await urlRes.json()) as {
          signedUrl?: string;
          storagePath?: string;
          error?: string;
        };
        if (!urlRes.ok || !urlData.signedUrl || !urlData.storagePath) {
          throw new Error(urlData.error ?? "Could not start file upload.");
        }

        const putRes = await fetch(urlData.signedUrl, {
          method: "PUT",
          headers: {
            "Content-Type": pastPaperFile.type || "application/pdf",
          },
          body: pastPaperFile,
        });
        if (!putRes.ok) {
          throw new Error("Could not upload past paper to storage.");
        }

        bodyPayload = {
          courseId: selectedCourseId,
          storagePath: urlData.storagePath,
          fileName: pastPaperFile.name,
        };
      } else if (pastPaperDocId) {
        bodyPayload = { documentId: pastPaperDocId };
      } else {
        throw new Error(
          "Choose a past exam paper PDF/PPT to upload or select an existing file."
        );
      }

      const res = await fetch("/api/exams/past-papers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyPayload),
      });

      const data = (await res.json()) as {
        artifact?: StudyArtifactRecord;
        quota?: { used: number; remaining: number; limit: number };
        error?: string;
      };

      if (data.quota) setQuota(data.quota);
      if (!res.ok || !data.artifact) {
        throw new Error(
          data.error ?? "Could not analyze this past exam paper."
        );
      }

      setAnalyses((prev) => [data.artifact!, ...prev]);
      setActiveAnalysisId(data.artifact.id);
      setPastPaperFile(null);
      if (pastPaperInputRef.current) {
        pastPaperInputRef.current.value = "";
      }
    } catch (err) {
      setPaperError(
        err instanceof Error
          ? err.message
          : "Past paper analysis failed. Please try again."
      );
    } finally {
      setAnalyzingPaper(false);
    }
  }

  // If an exam was generated without migration 0006 persisted, run it inline cleanly
  if (inlineExam) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => setInlineExam(null)}
          className="btn-secondary !h-9 px-3 text-xs"
        >
          ← Back to Exam Mode
        </button>
        <MockExamRunner
          exam={inlineExam}
          courseTitle={courseById.get(inlineExam.course_id)?.title ?? "Course"}
          localOnly
        />
      </div>
    );
  }

  if (courses.length === 0) {
    return (
      <div className="space-y-5">
        <header>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Exam Mode
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Measure exam readiness, take timed mock exams, and analyze past
            papers.
          </p>
        </header>
        <section className="panel flex flex-col items-center justify-center py-14 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <GraduationCap className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-ink">
            Create a course to unlock Exam Mode
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-ink-muted">
            Add your course, set an exam date, and upload your lecture notes so
            NotePulse can track your readiness and generate timed mock exams.
          </p>
          <Link
            href="/courses"
            className="btn-primary mt-5 inline-flex items-center gap-2"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            Create your first course
          </Link>
        </section>
      </div>
    );
  }

  const analysisPayload = activeAnalysis
    ? (activeAnalysis.payload as unknown as PastPaperAnalysisPayload)
    : null;

  return (
    <div className="space-y-5">
      {/* Header */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Exam Mode
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Track real exam readiness, simulate timed mock exams, and practice
            like your lecturer from past papers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label htmlFor="exam-course-select" className="sr-only">
            Select course
          </label>
          <select
            id="exam-course-select"
            value={selectedCourseId}
            onChange={(e) => setSelectedCourseId(e.target.value)}
            className="input-field !h-10 !w-auto min-w-[200px]"
          >
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <span className="rounded-lg bg-surface-muted px-3 py-2 text-xs font-semibold text-ink-muted">
            {quota.remaining} / {quota.limit} runs left
          </span>
        </div>
      </header>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Exam mode sections"
        className="inline-flex flex-wrap gap-1.5 rounded-xl border border-border bg-surface p-1.5"
      >
        {[
          { id: "readiness", label: "Exam Readiness", icon: Target },
          { id: "mock", label: "Mock Exams", icon: Clock },
          {
            id: "past-papers",
            label: "Past Papers & Lecturer Style",
            icon: FileSearch,
          },
        ].map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() =>
                setActiveTab(id as "readiness" | "mock" | "past-papers")
              }
              className={`inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-xs font-semibold transition sm:text-sm ${
                active
                  ? "bg-primary text-white"
                  : "text-ink-muted hover:bg-surface-muted hover:text-ink"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: EXAM READINESS */}
      {activeTab === "readiness" && activeReadiness && (
        <div className="space-y-5">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            {/* Hero Readiness Card */}
            <section className="hero-card flex flex-col justify-between gap-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-white/80">
                    Exam Readiness · {activeReadiness.courseTitle}
                  </p>
                  <div className="mt-2 flex items-baseline gap-3">
                    <span className="text-5xl font-bold tracking-tight text-white">
                      {activeReadiness.readinessPct}%
                    </span>
                    <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-white">
                      {activeReadiness.daysRemaining === null
                        ? "No exam date set"
                        : activeReadiness.daysRemaining > 0
                          ? `${activeReadiness.daysRemaining} ${
                              activeReadiness.daysRemaining === 1 ? "day" : "days"
                            } remaining`
                          : activeReadiness.daysRemaining === 0
                            ? "Exam is today"
                            : "Exam date passed"}
                    </span>
                  </div>
                  <p className="mt-2 max-w-lg text-sm text-white/90">
                    {activeReadiness.summaryNote}
                  </p>
                </div>
              </div>

              <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/20">
                <div
                  className="h-full rounded-full bg-white transition-all duration-500"
                  style={{ width: `${activeReadiness.readinessPct}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setActiveTab("mock")}
                  className="btn-highlight inline-flex items-center gap-2"
                >
                  <Play className="h-4 w-4" aria-hidden="true" />
                  Create Timed Mock Exam
                </button>
                <Link
                  href={`/study?courseId=${encodeURIComponent(activeReadiness.courseId)}`}
                  className="inline-flex h-11 items-center gap-2 rounded-lg border border-white/30 bg-white/10 px-4 text-sm font-semibold text-white transition hover:bg-white/20"
                >
                  Study Due Cards
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            </section>

            {/* Transparent Readiness Breakdown */}
            <section className="panel flex flex-col justify-between space-y-3">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-2">
                <div className="rounded-xl border border-border bg-surface-muted/40 p-3">
                  <p className="text-xs font-semibold text-ink-muted">Knowledge</p>
                  <p className="mt-1 text-2xl font-bold text-ink">
                    {activeReadiness.knowledgePct}%
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-surface-muted/40 p-3">
                  <p className="text-xs font-semibold text-ink-muted">Recall</p>
                  <p className="mt-1 text-2xl font-bold text-ink">
                    {activeReadiness.recallPct}%
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-surface-muted/40 p-3">
                  <p className="text-xs font-semibold text-ink-muted">
                    Application
                  </p>
                  <p className="mt-1 text-2xl font-bold text-ink">
                    {activeReadiness.applicationPct !== null
                      ? `${activeReadiness.applicationPct}%`
                      : "—"}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-surface-muted/40 p-3">
                  <p className="text-xs font-semibold text-ink-muted">
                    Confidence
                  </p>
                  <p className="mt-1 text-2xl font-bold text-ink">
                    {activeReadiness.confidencePct}%
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-surface-muted/40 p-3">
                  <p className="text-xs font-semibold text-ink-muted">
                    Weak Topics
                  </p>
                  <p className="mt-1 text-2xl font-bold text-rose-600">
                    {activeReadiness.weakTopicsCount}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-surface-muted/40 p-3">
                  <p className="text-xs font-semibold text-ink-muted">
                    Daily Pace
                  </p>
                  <p className="mt-1 text-2xl font-bold text-primary">
                    {activeReadiness.recommendedDailyMinutes}m
                  </p>
                </div>
              </div>
              <p className="rounded-lg border border-border/70 bg-surface-muted/35 px-3 py-2 text-[11px] leading-relaxed text-ink-muted">
                <strong className="font-semibold text-ink">How this is calculated:</strong>{" "}
                {activeReadiness.calculationExplanation}
              </p>
            </section>
          </div>

          {/* Adaptive Day-by-Day Exam Study Plan */}
          <section className="panel space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="text-base font-bold text-ink">
                  Adaptive Day-by-Day Exam Plan
                </h2>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Automatically prioritizes weak areas, inserts mixed practice &amp; mock exams, and adjusts as your mastery improves.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={customExamTopicsInput}
                  onChange={(e) => setCustomExamTopicsInput(e.target.value)}
                  placeholder="Optional exam topics (comma-separated)..."
                  aria-label="Optional exam topics"
                  className="input-field !h-9 !w-64 text-xs"
                />
                <input
                  type="number"
                  min={2}
                  max={14}
                  value={customDaysInput}
                  onChange={(e) => setCustomDaysInput(e.target.value)}
                  placeholder={
                    activeReadiness.daysRemaining
                      ? `${Math.min(14, Math.max(2, activeReadiness.daysRemaining))}d`
                      : "7d"
                  }
                  aria-label="Days until exam override"
                  className="input-field !h-9 !w-20 text-xs"
                />
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {adaptiveExamPlan.map((day) => (
                <div
                  key={day.dayNumber}
                  className="rounded-xl border border-border bg-surface-muted/35 p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-primary">
                      Day {day.dayNumber}
                    </span>
                    <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-semibold text-ink-muted">
                      {day.minutes} min
                    </span>
                  </div>
                  <p className="text-sm font-bold text-ink">{day.title}</p>
                  <p className="text-xs leading-relaxed text-ink-muted">
                    {day.reason}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Strong / Needs Work / Critical Breakdown */}
          <div className="grid gap-5 md:grid-cols-3">
            <section className="panel space-y-3">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <h2 className="text-sm font-bold uppercase tracking-wider">
                  Strong ({activeReadiness.strongTopics.length})
                </h2>
              </div>
              {activeReadiness.strongTopics.length === 0 ? (
                <p className="text-xs text-ink-muted">
                  Topics reaching 75%+ mastery will appear here.
                </p>
              ) : (
                <ul className="space-y-2">
                  {activeReadiness.strongTopics.map((t) => (
                    <li
                      key={t.name}
                      className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200/70 bg-emerald-50/50 px-3 py-2 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/30"
                    >
                      <span className="truncate font-medium text-ink">
                        {t.name}
                      </span>
                      <span className="font-bold text-emerald-700 dark:text-emerald-300">
                        {t.masteryPct}%
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="panel space-y-3">
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                <h2 className="text-sm font-bold uppercase tracking-wider">
                  Needs Work ({activeReadiness.needsWorkTopics.length})
                </h2>
              </div>
              {activeReadiness.needsWorkTopics.length === 0 ? (
                <p className="text-xs text-ink-muted">
                  No mid-mastery topics right now.
                </p>
              ) : (
                <ul className="space-y-2">
                  {activeReadiness.needsWorkTopics.map((t) => (
                    <li
                      key={t.name}
                      className="flex items-center justify-between gap-2 rounded-lg border border-amber-200/70 bg-amber-50/50 px-3 py-2 text-xs dark:border-amber-900/50 dark:bg-amber-950/30"
                    >
                      <span className="truncate font-medium text-ink">
                        {t.name}
                      </span>
                      <span className="font-bold text-amber-700 dark:text-amber-300">
                        {t.masteryPct}%
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="panel space-y-3">
              <div className="flex items-center gap-2 text-rose-700 dark:text-rose-300">
                <AlertCircle className="h-4 w-4" aria-hidden="true" />
                <h2 className="text-sm font-bold uppercase tracking-wider">
                  Critical ({activeReadiness.criticalTopics.length})
                </h2>
              </div>
              {activeReadiness.criticalTopics.length === 0 ? (
                <p className="text-xs text-ink-muted">
                  No critical gaps detected in this course.
                </p>
              ) : (
                <ul className="space-y-2">
                  {activeReadiness.criticalTopics.map((t) => (
                    <li
                      key={t.name}
                      className="flex items-center justify-between gap-2 rounded-lg border border-rose-200/70 bg-rose-50/50 px-3 py-2 text-xs dark:border-rose-900/50 dark:bg-rose-950/30"
                    >
                      <span className="truncate font-medium text-ink">
                        {t.name}
                      </span>
                      <span className="font-bold text-rose-700 dark:text-rose-300">
                        {t.masteryPct}%
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: MOCK EXAMS */}
      {activeTab === "mock" && (
        <div className="space-y-5">
          <section className="panel space-y-5">
            <div>
              <h2 className="text-lg font-bold text-ink">Create Mock Exam</h2>
              <p className="mt-0.5 text-sm text-ink-muted">
                Generate a timed, exam-grade paper directly from your uploaded{" "}
                {courseById.get(selectedCourseId)?.title ?? "course"} materials.
              </p>
            </div>

            {courseDocs.length === 0 ? (
              <div className="rounded-xl border border-border bg-surface-muted/40 p-6 text-center">
                <p className="text-sm font-medium text-ink">
                  No lecture files uploaded in this course yet.
                </p>
                <Link
                  href={`/courses/${selectedCourseId}`}
                  className="btn-primary mt-3 inline-flex items-center gap-2 text-xs"
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  Upload lecture notes
                </Link>
              </div>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-3">
                  {/* Question Count */}
                  <div>
                    <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-ink-muted">
                      Questions
                    </span>
                    <div className="grid grid-cols-4 gap-1.5">
                      {([10, 20, 40, 60] as const).map((count) => (
                        <button
                          key={count}
                          type="button"
                          onClick={() => setQuestionCount(count)}
                          className={`h-10 rounded-lg border text-xs font-bold transition ${
                            questionCount === count
                              ? "border-primary bg-primary text-white"
                              : "border-border bg-surface text-ink hover:border-primary/40"
                          }`}
                        >
                          {count}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Difficulty */}
                  <div>
                    <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-ink-muted">
                      Difficulty
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(["easy", "medium", "hard"] as const).map((level) => (
                        <button
                          key={level}
                          type="button"
                          onClick={() => setDifficulty(level)}
                          className={`h-10 rounded-lg border text-xs font-bold capitalize transition ${
                            difficulty === level
                              ? "border-primary bg-primary text-white"
                              : "border-border bg-surface text-ink hover:border-primary/40"
                          }`}
                        >
                          {level}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Time Limit */}
                  <div>
                    <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-ink-muted">
                      Time limit
                    </span>
                    <div className="grid grid-cols-4 gap-1.5">
                      {([15, 30, 60, 90] as const).map((mins) => (
                        <button
                          key={mins}
                          type="button"
                          onClick={() => setTimeLimitMinutes(mins)}
                          className={`h-10 rounded-lg border text-xs font-bold transition ${
                            timeLimitMinutes === mins
                              ? "border-primary bg-primary text-white"
                              : "border-border bg-surface text-ink hover:border-primary/40"
                          }`}
                        >
                          {mins}m
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Question Types */}
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                      Question types
                    </span>
                    <button
                      type="button"
                      onClick={selectMixedPreset}
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      Select Mixed (all 4)
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {QUESTION_TYPE_OPTIONS.map((opt) => {
                      const checked = selectedTypes.includes(opt.value);
                      return (
                        <label
                          key={opt.value}
                          className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                            checked
                              ? "border-primary bg-primary/10 text-primary"
                              : "border-border bg-surface text-ink hover:border-primary/40"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleQuestionType(opt.value)}
                            className="accent-primary"
                          />
                          {opt.label}
                        </label>
                      );
                    })}
                  </div>
                </div>

                {examError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{examError}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <p className="text-xs text-ink-muted">
                    Draws from up to {Math.min(courseDocs.length, 3)} latest
                    lecture files in this course.
                  </p>
                  <button
                    type="button"
                    disabled={generatingExam}
                    onClick={() => void handleCreateMockExam()}
                    className="btn-primary inline-flex items-center gap-2 disabled:opacity-60"
                  >
                    {generatingExam ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        Building {questionCount}-question exam...
                      </>
                    ) : (
                      <>
                        <Play className="h-4 w-4" aria-hidden="true" />
                        Start Mock Exam ({questionCount} Qs · {timeLimitMinutes}m)
                      </>
                    )}
                  </button>
                </div>
              </>
            )}
          </section>

          {/* Past Mock Exams List */}
          <section className="panel space-y-3">
            <h3 className="text-base font-bold text-ink">
              Your Mock Exams ({mockExams.length})
            </h3>
            {mockExams.length === 0 ? (
              <p className="text-sm text-ink-muted">
                No mock exams created yet. Configure one above to test yourself
                under timed exam conditions.
              </p>
            ) : (
              <div className="divide-y divide-border">
                {mockExams.map((exam) => {
                  const pct =
                    exam.score !== null && exam.total_questions > 0
                      ? Math.round((exam.score / exam.total_questions) * 100)
                      : null;
                  return (
                    <div
                      key={exam.id}
                      className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-bold text-ink">
                            {exam.title}
                          </p>
                          <span className="rounded-full bg-surface-muted px-2 py-0.5 text-[11px] font-semibold capitalize text-ink-muted">
                            {exam.difficulty}
                          </span>
                          {exam.style_source === "lecturer_style" && (
                            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
                              Lecturer Style (AI Practice)
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-ink-muted">
                          {exam.total_questions} questions ·{" "}
                          {exam.time_limit_minutes} min limit ·{" "}
                          {new Date(exam.created_at).toLocaleDateString()}
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        {pct !== null ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                            <Award className="h-3.5 w-3.5" aria-hidden="true" />
                            {exam.score}/{exam.total_questions} ({pct}%)
                          </span>
                        ) : (
                          <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                            Not completed
                          </span>
                        )}
                        <Link
                          href={`/exams/${exam.id}`}
                          className="btn-secondary !h-9 px-3 text-xs"
                        >
                          {pct !== null ? "Review / Retake" : "Continue"}
                        </Link>
                        <button
                          type="button"
                          onClick={() => void handleDeleteExam(exam.id)}
                          aria-label={`Delete ${exam.title}`}
                          className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: PAST PAPERS & LECTURER STYLE */}
      {activeTab === "past-papers" && (
        <div className="space-y-5">
          <section className="panel space-y-4">
            <div>
              <h2 className="text-lg font-bold text-ink">
                Analyze Past Papers &amp; Practice Like Your Lecturer
              </h2>
              <p className="mt-0.5 text-sm text-ink-muted">
                Upload a past exam paper (PDF or PowerPoint) to identify
                frequently tested topics, question styles, and calculation-heavy
                areas — then generate AI practice exams matched to your
                lecturer&apos;s style.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-dashed border-border bg-surface-muted/35 p-4">
                <label
                  htmlFor="past-paper-upload"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
                >
                  Upload a past paper (PDF / PPT / PPTX)
                </label>
                <input
                  ref={pastPaperInputRef}
                  id="past-paper-upload"
                  type="file"
                  accept=".pdf,.ppt,.pptx"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    setPastPaperFile(f);
                    if (f) setPastPaperDocId("");
                  }}
                  className="block w-full text-xs text-ink file:mr-3 file:rounded-lg file:border-0 file:bg-primary file:px-3 file:py-2 file:text-xs file:font-semibold file:text-white hover:file:bg-primary-hover"
                />
              </div>

              <div className="rounded-xl border border-border bg-surface-muted/35 p-4">
                <label
                  htmlFor="past-paper-existing"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
                >
                  Or pick an existing course file
                </label>
                <select
                  id="past-paper-existing"
                  value={pastPaperDocId}
                  onChange={(e) => {
                    setPastPaperDocId(e.target.value);
                    if (e.target.value) setPastPaperFile(null);
                  }}
                  className="input-field !h-10"
                >
                  <option value="">Select uploaded file...</option>
                  {courseDocs.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.file_name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {paperError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{paperError}</span>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                disabled={analyzingPaper || (!pastPaperFile && !pastPaperDocId)}
                onClick={() => void handleAnalyzePastPaper()}
                className="btn-primary inline-flex items-center gap-2 disabled:opacity-50"
              >
                {analyzingPaper ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Analyzing exam patterns...
                  </>
                ) : (
                  <>
                    <FileSearch className="h-4 w-4" aria-hidden="true" />
                    Analyze Past Paper
                  </>
                )}
              </button>
            </div>
          </section>

          {/* Past Paper Analysis Result */}
          {analysisPayload && activeAnalysis && (
            <section className="panel space-y-5">
              <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3 className="text-xl font-bold text-ink">
                    {analysisPayload.title}
                  </h3>
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-muted">
                    <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                    {analysisPayload.disclaimer}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={generatingExam || courseDocs.length === 0}
                  onClick={() => {
                    const styleSummary = [
                      `Wording patterns: ${analysisPayload.lecturer_style_fingerprint.wording_patterns.join("; ")}`,
                      `Structure: ${analysisPayload.lecturer_style_fingerprint.structure_notes}`,
                      `Depth: ${analysisPayload.lecturer_style_fingerprint.typical_depth}`,
                      `High-frequency topics: ${analysisPayload.frequent_topics.map((t) => t.topic).join(", ")}`,
                    ].join("\n");
                    void handleCreateMockExam({
                      styleSource: "lecturer_style",
                      lecturerStyleNotes: styleSummary,
                      focusTopics: analysisPayload.frequent_topics
                        .slice(0, 5)
                        .map((t) => t.topic),
                      customTitle: `${
                        courseById.get(selectedCourseId)?.title ?? "Course"
                      } — Practice Like Your Lecturer`,
                    });
                  }}
                  className="btn-primary shrink-0 inline-flex items-center gap-2 disabled:opacity-50"
                >
                  {generatingExam ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <GraduationCap className="h-4 w-4" aria-hidden="true" />
                  )}
                  Practice Like Your Lecturer
                </button>
              </div>

              {/* Frequent Topics */}
              <div className="grid gap-5 lg:grid-cols-2">
                <div className="space-y-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                    Frequently tested topics
                  </h4>
                  <div className="space-y-2.5">
                    {analysisPayload.frequent_topics.map((t, idx) => (
                      <div
                        key={`${t.topic}-${idx}`}
                        className="rounded-xl border border-border bg-surface-muted/35 p-3"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs font-bold text-ink">
                          <span>{t.topic}</span>
                          <span className="text-primary">
                            {t.frequency_label} · ~{t.weight_pct}%
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-border">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${Math.min(100, t.weight_pct)}%` }}
                          />
                        </div>
                        <p className="mt-1.5 text-xs text-ink-muted">{t.notes}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Lecturer Style & Difficulty */}
                <div className="space-y-4">
                  <div className="rounded-xl border border-border bg-surface-muted/35 p-4 space-y-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                      Difficulty &amp; Question Styles
                    </h4>
                    <p className="text-sm font-bold text-ink">
                      Overall: {analysisPayload.difficulty_profile.overall}
                    </p>
                    <p className="text-xs text-ink-muted">
                      {analysisPayload.difficulty_profile.notes}
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {analysisPayload.common_question_styles.map((s) => (
                        <span
                          key={s}
                          className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs font-medium text-ink"
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-border bg-surface-muted/35 p-4 space-y-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                      Lecturer Style Fingerprint
                    </h4>
                    <p className="text-xs text-ink">
                      {analysisPayload.lecturer_style_fingerprint.structure_notes}
                    </p>
                    <ul className="list-disc space-y-1 pl-4 text-xs text-ink-muted">
                      {analysisPayload.lecturer_style_fingerprint.wording_patterns.map(
                        (w, i) => (
                          <li key={i}>{w}</li>
                        )
                      )}
                    </ul>
                  </div>

                  {analysisPayload.calculation_heavy_topics.length > 0 && (
                    <div className="rounded-xl border border-border bg-surface-muted/35 p-4">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                        Calculation-heavy areas
                      </h4>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {analysisPayload.calculation_heavy_topics.map((topic) => (
                          <span
                            key={topic}
                            className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary"
                          >
                            {topic}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Questions Likely Worth Practicing */}
              <div className="space-y-3 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-ink">
                    Questions likely worth practicing
                  </h4>
                  <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-[11px] font-semibold text-ink-muted">
                    AI-generated practice · Based on patterns in the uploaded papers
                  </span>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {analysisPayload.practice_questions.map((pq, idx) => (
                    <details
                      key={idx}
                      className="rounded-xl border border-border bg-surface-muted/30 p-4"
                    >
                      <summary className="cursor-pointer list-none space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-primary">
                          <span>{pq.topic}</span>
                          <span className="capitalize">
                            {pq.question_type.replace("_", " ")} · {pq.difficulty}
                          </span>
                        </div>
                        <p className="text-sm font-medium text-ink">
                          {pq.question}
                        </p>
                        <p className="text-[11px] font-semibold text-primary">
                          Click to reveal model answer
                        </p>
                      </summary>
                      <div className="mt-3 border-t border-border pt-2.5 text-xs leading-relaxed text-ink">
                        <strong className="font-semibold">Model answer:</strong>{" "}
                        {pq.model_answer}
                      </div>
                    </details>
                  ))}
                </div>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
