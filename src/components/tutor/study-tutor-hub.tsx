"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  FileText,
  GraduationCap,
  History,
  MessageSquarePlus,
  Send,
  AlertCircle,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from "lucide-react";
import type { TeachingMode } from "@/types/database";
import {
  TEACHING_MODES,
  TUTOR_QUICK_ACTIONS,
  type TutorCitation,
  type TutorConversationRecord,
  type TutorMessageRecord,
} from "@/lib/tutor/modes";
import { SourceViewerModal } from "@/components/ui/source-viewer-modal";

export interface TutorCourseOption {
  id: string;
  title: string;
}

export interface TutorDocumentOption {
  id: string;
  course_id: string;
  file_name: string;
  page_count: number | null;
}

interface StudyTutorHubProps {
  courses: TutorCourseOption[];
  documents: TutorDocumentOption[];
  initialConversations: TutorConversationRecord[];
  initialCourseId: string | null;
  initialDocumentId: string | null;
  initialPrompt: string;
  initialTeachingMode: TeachingMode;
  initialQuota: { used: number; remaining: number; limit: number };
}

const STARTER_PROMPTS = [
  "Where are the main formulas or definitions discussed in these notes?",
  "Explain the most challenging concept here like I'm a beginner.",
  "Give me a worked step-by-step example grounded in this lecture.",
  "What concepts from these notes are most likely to be tested on an exam?",
];

export function StudyTutorHub({
  courses,
  documents,
  initialConversations,
  initialCourseId,
  initialDocumentId,
  initialPrompt,
  initialTeachingMode,
  initialQuota,
}: StudyTutorHubProps) {
  const defaultCourseId = useMemo(() => {
    if (initialCourseId && courses.some((c) => c.id === initialCourseId)) {
      return initialCourseId;
    }
    const courseWithDoc = courses.find((c) =>
      documents.some((d) => d.course_id === c.id)
    );
    return courseWithDoc?.id ?? courses[0]?.id ?? "";
  }, [courses, documents, initialCourseId]);

  const [selectedCourseId, setSelectedCourseId] = useState(defaultCourseId);
  const [selectedDocumentId, setSelectedDocumentId] = useState<string>(
    initialDocumentId ?? ""
  );
  const [teachingMode, setTeachingMode] =
    useState<TeachingMode>(initialTeachingMode);
  const [conversations, setConversations] = useState(initialConversations);
  const [activeConversationId, setActiveConversationId] = useState<
    string | null
  >(null);
  const [messages, setMessages] = useState<TutorMessageRecord[]>([]);
  const [input, setInput] = useState(initialPrompt);
  const [loading, setLoading] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quota, setQuota] = useState(initialQuota);
  const [sourceModal, setSourceModal] = useState<{
    documentId: string;
    page: number;
  } | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  const courseDocs = useMemo(
    () => documents.filter((d) => d.course_id === selectedCourseId),
    [documents, selectedCourseId]
  );

  // Reset selected document if user switches to a different course
  useEffect(() => {
    if (
      selectedDocumentId &&
      !courseDocs.some((d) => d.id === selectedDocumentId)
    ) {
      setSelectedDocumentId("");
    }
  }, [courseDocs, selectedDocumentId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  const activeModeMeta =
    TEACHING_MODES.find((m) => m.value === teachingMode) ?? TEACHING_MODES[0];

  async function loadConversation(conv: TutorConversationRecord) {
    setActiveConversationId(conv.id);
    if (conv.course_id && courses.some((c) => c.id === conv.course_id)) {
      setSelectedCourseId(conv.course_id);
    }
    setSelectedDocumentId(conv.document_id ?? "");
    setTeachingMode(conv.teaching_mode);
    setError(null);
    setLoadingHistory(true);

    try {
      const res = await fetch(
        `/api/tutor?conversationId=${encodeURIComponent(conv.id)}`
      );
      const data = (await res.json()) as {
        messages?: Array<{
          id: string;
          role: "user" | "assistant";
          content: string;
          citations?: TutorCitation[];
          teaching_mode?: TeachingMode | null;
          created_at: string;
        }>;
      };
      if (res.ok && Array.isArray(data.messages)) {
        setMessages(
          data.messages.map((m) => ({
            id: m.id,
            role: m.role,
            content: m.content,
            citations: Array.isArray(m.citations) ? m.citations : [],
            teaching_mode: m.teaching_mode ?? null,
            created_at: m.created_at,
          }))
        );
      }
    } catch {
      setError("Could not load that conversation history.");
    } finally {
      setLoadingHistory(false);
    }
  }

  function startNewChat() {
    setActiveConversationId(null);
    setMessages([]);
    setError(null);
  }

  async function askQuestion(questionText: string, modeOverride?: TeachingMode) {
    const trimmed = questionText.trim();
    if (!trimmed || loading) return;
    const activeMode = modeOverride ?? teachingMode;
    if (modeOverride) setTeachingMode(modeOverride);

    if (!selectedCourseId) {
      setError("Create a course and upload lecture notes first.");
      return;
    }

    if (courseDocs.length === 0) {
      setError(
        "This course does not have any uploaded lecture PDFs or PowerPoints yet."
      );
      return;
    }

    setError(null);
    setInput("");

    const optimisticUserMsg: TutorMessageRecord = {
      id: `local-user-${Date.now()}`,
      role: "user",
      content: trimmed,
      citations: [],
      teaching_mode: activeMode,
      created_at: new Date().toISOString(),
    };

    const nextHistory = [...messages, optimisticUserMsg];
    setMessages(nextHistory);
    setLoading(true);

    try {
      const res = await fetch("/api/tutor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: trimmed,
          courseId: selectedCourseId,
          documentId: selectedDocumentId || null,
          teachingMode: activeMode,
          conversationId: activeConversationId,
          history: messages.slice(-6).map((m) => ({
            role: m.role,
            content: m.content,
          })),
        }),
      });

      const data = (await res.json()) as {
        answer?: string;
        confidence?: "high" | "medium" | "low";
        confidenceNote?: string;
        citations?: TutorCitation[];
        followUpPrompts?: string[];
        conversationId?: string | null;
        error?: string;
        quota?: { used: number; remaining: number; limit: number };
      };

      if (data.quota) {
        setQuota(data.quota);
      }

      if (!res.ok || !data.answer) {
        throw new Error(
          data.error ?? "NotePulse could not answer your question right now."
        );
      }

      const assistantMsg: TutorMessageRecord = {
        id: `local-ai-${Date.now()}`,
        role: "assistant",
        content: data.answer,
        confidence: data.confidence ?? "high",
        confidence_note: data.confidenceNote,
        citations: Array.isArray(data.citations) ? data.citations : [],
        teaching_mode: activeMode,
        follow_up_prompts: Array.isArray(data.followUpPrompts)
          ? data.followUpPrompts
          : [],
        created_at: new Date().toISOString(),
      };

      setMessages((prev) => [...prev, assistantMsg]);

      if (data.conversationId && data.conversationId !== activeConversationId) {
        setActiveConversationId(data.conversationId);
        const nowIso = new Date().toISOString();
        setConversations((prev) => [
          {
            id: data.conversationId!,
            course_id: selectedCourseId,
            document_id: selectedDocumentId || null,
            title:
              trimmed.length > 64 ? `${trimmed.slice(0, 61).trim()}...` : trimmed,
            teaching_mode: teachingMode,
            created_at: nowIso,
            updated_at: nowIso,
          },
          ...prev.filter((c) => c.id !== data.conversationId),
        ]);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong while reading your notes."
      );
    } finally {
      setLoading(false);
    }
  }

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    void askQuestion(input);
  }

  if (courses.length === 0) {
    return (
      <div className="space-y-5">
        <header>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Ask NotePulse
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Ask anything about your uploaded lecture materials with exact page
            and slide citations.
          </p>
        </header>

        <section className="panel flex flex-col items-center justify-center py-14 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <BookOpen className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-ink">
            No courses uploaded yet
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-ink-muted">
            Create your first course and upload a lecture PDF or PowerPoint deck
            so NotePulse can answer questions directly from your notes.
          </p>
          <Link
            href="/courses"
            className="btn-primary mt-5 inline-flex items-center gap-2"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            Create a course
          </Link>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Ask NotePulse
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Ask anything about your course notes — every answer is grounded in
            your uploaded files with exact page citations.
          </p>
        </div>
        <div className="flex items-center gap-2.5 self-start sm:self-auto">
          <span className="rounded-lg bg-surface-muted px-3 py-1.5 text-xs font-semibold text-ink-muted">
            {quota.remaining} / {quota.limit} runs left today
          </span>
          <button
            type="button"
            onClick={startNewChat}
            className="btn-secondary inline-flex items-center gap-1.5 !h-9 px-3 text-xs"
          >
            <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
            New chat
          </button>
        </div>
      </header>

      {/* Scope & Teaching Mode Control Bar */}
      <section className="panel space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="tutor-course"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
            >
              Course
            </label>
            <select
              id="tutor-course"
              value={selectedCourseId}
              onChange={(e) => {
                setSelectedCourseId(e.target.value);
                setActiveConversationId(null);
              }}
              className="input-field"
            >
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="tutor-document"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
            >
              Lecture scope
            </label>
            <select
              id="tutor-document"
              value={selectedDocumentId}
              onChange={(e) => setSelectedDocumentId(e.target.value)}
              className="input-field"
              disabled={courseDocs.length === 0}
            >
              {courseDocs.length === 0 ? (
                <option value="">No uploaded files in this course</option>
              ) : (
                <>
                  <option value="">
                    Entire course ({Math.min(courseDocs.length, 3)} latest
                    {courseDocs.length === 1 ? " file" : " files"})
                  </option>
                  {courseDocs.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.file_name}
                      {doc.page_count ? ` (${doc.page_count}p)` : ""}
                    </option>
                  ))}
                </>
              )}
            </select>
          </div>
        </div>

        {/* 5 Teaching Modes */}
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Teaching mode
            </span>
            <span className="text-xs text-ink-muted">
              {activeModeMeta.description}
            </span>
          </div>
          <div
            className="flex flex-wrap gap-2"
            role="radiogroup"
            aria-label="Teaching mode"
          >
            {TEACHING_MODES.map((mode) => {
              const active = teachingMode === mode.value;
              return (
                <button
                  key={mode.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setTeachingMode(mode.value)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? "border-primary bg-primary text-white"
                      : "border-border bg-surface text-ink hover:border-primary/40 hover:bg-surface-muted"
                  }`}
                >
                  {mode.shortLabel}
                </button>
              );
            })}
          </div>
          {/* 8 Socratic Student Quick Actions */}
          <div className="pt-1">
            <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Tutoring actions
            </span>
            <div className="flex flex-wrap gap-1.5">
              {TUTOR_QUICK_ACTIONS.map((act) => (
                <button
                  key={act.label}
                  type="button"
                  disabled={loading || courseDocs.length === 0}
                  onClick={() => void askQuestion(act.promptTemplate, act.mode)}
                  className="rounded-full border border-border bg-surface-muted/60 px-3 py-1 text-xs font-medium text-ink transition hover:border-primary/45 hover:bg-primary/5 hover:text-primary disabled:opacity-50"
                >
                  {act.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Main Split: Chat + Recent Chats */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_260px]">
        {/* Chat Column */}
        <section className="panel flex min-h-[480px] flex-col justify-between p-0 overflow-hidden">
          <div className="flex-1 space-y-4 overflow-y-auto p-5 max-h-[60vh]">
            {loadingHistory ? (
              <div className="space-y-3 py-6">
                <div className="h-14 w-3/4 animate-pulse rounded-xl bg-surface-muted" />
                <div className="h-24 w-5/6 animate-pulse rounded-xl bg-surface-muted" />
              </div>
            ) : messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <GraduationCap className="h-5 w-5" aria-hidden="true" />
                </div>
                <h2 className="mt-3 text-base font-semibold text-ink">
                  Ask anything about your course notes
                </h2>
                <p className="mt-1 max-w-md text-sm text-ink-muted">
                  Ask for explanations, worked examples, page lookups, or quick
                  concept checks. Switch teaching modes anytime.
                </p>

                {courseDocs.length === 0 ? (
                  <Link
                    href={`/courses/${selectedCourseId}`}
                    className="btn-primary mt-4 inline-flex items-center gap-2 text-sm"
                  >
                    <Upload className="h-4 w-4" aria-hidden="true" />
                    Upload lecture notes to this course
                  </Link>
                ) : (
                  <div className="mt-5 grid w-full max-w-xl gap-2 text-left sm:grid-cols-2">
                    {STARTER_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => void askQuestion(prompt)}
                        className="rounded-xl border border-border bg-surface-muted/60 px-3.5 py-2.5 text-left text-xs font-medium text-ink transition-colors hover:border-primary/40 hover:bg-surface-muted"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.role === "user" ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm leading-relaxed sm:max-w-[85%] ${
                      msg.role === "user"
                        ? "bg-primary text-white"
                        : "border border-border bg-surface-muted/60 text-ink"
                    }`}
                  >
                    {msg.role === "assistant" && (
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-primary">
                          {TEACHING_MODES.find(
                            (m) => m.value === msg.teaching_mode
                          )?.label ?? "NotePulse Tutor"}
                        </span>
                        {msg.confidence && (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                              msg.confidence === "high"
                                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                : msg.confidence === "medium"
                                  ? "border-amber-200 bg-amber-50 text-amber-800"
                                  : "border-rose-200 bg-rose-50 text-rose-800"
                            }`}
                          >
                            {msg.confidence === "low" ? (
                              <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                            ) : (
                              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                            )}
                            {msg.confidence === "high"
                              ? `HIGH CONFIDENCE${
                                  msg.citations[0]
                                    ? ` · Page ${msg.citations[0].page_number}`
                                    : ""
                                }`
                              : msg.confidence === "medium"
                                ? "MEDIUM CONFIDENCE"
                                : "LOW CONFIDENCE"}
                          </span>
                        )}
                      </div>
                    )}
                    {msg.role === "assistant" &&
                      msg.confidence === "low" &&
                      msg.confidence_note && (
                        <p className="mb-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-800">
                          {msg.confidence_note}
                        </p>
                      )}
                    <div className="whitespace-pre-wrap break-words">
                      {msg.content}
                    </div>

                    {/* Grounded Source Citations */}
                    {msg.role === "assistant" && msg.citations.length > 0 && (
                      <div className="mt-3 space-y-1.5 border-t border-border/70 pt-2.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                          Sources from your notes
                        </p>
                        <div className="space-y-1.5">
                          {msg.citations.map((cit, idx) => (
                            <div
                              key={`${cit.document_name}-${cit.page_number}-${idx}`}
                              className="rounded-lg border border-border/80 bg-surface px-2.5 py-2 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-1.5 font-semibold text-primary">
                                  <FileText
                                    className="h-3.5 w-3.5 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span className="truncate">
                                    Source: {cit.document_name} — Page{" "}
                                    {cit.page_number}
                                  </span>
                                </div>
                                {cit.document_id && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setSourceModal({
                                        documentId: cit.document_id!,
                                        page: cit.page_number,
                                      })
                                    }
                                    className="shrink-0 rounded-md border border-primary/30 px-2 py-0.5 text-[11px] font-semibold text-primary hover:bg-primary/5"
                                  >
                                    View Source
                                  </button>
                                )}
                              </div>
                              {cit.excerpt && (
                                <p className="mt-1 text-ink-muted">
                                  &ldquo;{cit.excerpt}&rdquo;
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Suggested Follow-up Chips */}
                    {msg.role === "assistant" &&
                      msg.follow_up_prompts &&
                      msg.follow_up_prompts.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5 pt-1">
                          {msg.follow_up_prompts.map((followUp) => (
                            <button
                              key={followUp}
                              type="button"
                              onClick={() => void askQuestion(followUp)}
                              disabled={loading}
                              className="rounded-lg border border-primary/25 bg-surface px-2.5 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/5 disabled:opacity-50"
                            >
                              {followUp}
                            </button>
                          ))}
                        </div>
                      )}
                  </div>
                </div>
              ))
            )}

            {loading && (
              <div className="flex items-start">
                <div className="rounded-2xl border border-border bg-surface-muted/70 px-4 py-3 text-sm text-ink-muted">
                  <div className="flex items-center gap-2 font-medium text-ink">
                    <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-primary" />
                    Reading your uploaded notes...
                  </div>
                  <p className="mt-1 text-xs text-ink-muted">
                    Finding exact page citations in{" "}
                    {activeModeMeta.label.toLowerCase()}.
                  </p>
                </div>
              </div>
            )}

            <div ref={bottomRef} />
          </div>

          {/* Error Banner + Composer */}
          <div className="border-t border-border bg-surface/80 p-4">
            {error && (
              <div
                role="alert"
                className="mb-3 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{error}</span>
              </div>
            )}

            <form
              onSubmit={handleFormSubmit}
              className="flex items-end gap-2"
            >
              <label htmlFor="tutor-question-input" className="sr-only">
                Ask a question about your course notes
              </label>
              <textarea
                id="tutor-question-input"
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void askQuestion(input);
                  }
                }}
                placeholder="Ask anything about your course notes (e.g., Where did we discuss transfer functions?)"
                className="input-field min-h-[48px] flex-1 resize-none py-2.5 text-sm"
                disabled={loading || courseDocs.length === 0}
              />
              <button
                type="submit"
                disabled={loading || !input.trim() || courseDocs.length === 0}
                className="btn-primary inline-flex shrink-0 items-center gap-1.5 px-4 disabled:opacity-50"
                aria-label="Send question"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Ask</span>
              </button>
            </form>
          </div>
        </section>

        {/* Recent Conversations Sidebar */}
        <aside className="panel space-y-3 h-fit">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            Recent study chats
          </div>

          {conversations.length === 0 ? (
            <p className="text-xs leading-relaxed text-ink-muted">
              Your study conversations with NotePulse will appear here once you
              ask your first question.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {conversations.map((conv) => {
                const isActive = conv.id === activeConversationId;
                return (
                  <li key={conv.id}>
                    <button
                      type="button"
                      onClick={() => void loadConversation(conv)}
                      className={`w-full rounded-lg border px-3 py-2 text-left transition-colors ${
                        isActive
                          ? "border-primary/40 bg-primary/10 text-primary"
                          : "border-transparent bg-surface-muted/50 text-ink hover:border-border hover:bg-surface-muted"
                      }`}
                    >
                      <p className="truncate text-xs font-semibold">
                        {conv.title}
                      </p>
                      <p className="mt-0.5 text-[11px] text-ink-muted capitalize">
                        {conv.teaching_mode} mode
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>
      </div>

      {sourceModal && (
        <SourceViewerModal
          open={Boolean(sourceModal)}
          onClose={() => setSourceModal(null)}
          documentId={sourceModal.documentId}
          pageNumber={sourceModal.page}
        />
      )}
    </div>
  );
}
