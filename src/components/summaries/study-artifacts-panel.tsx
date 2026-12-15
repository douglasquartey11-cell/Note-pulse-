"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  BookMarked,
  Calculator,
  Check,
  Copy,
  Download,
  FileText,
  Layers,
  Lightbulb,
  Loader2,
  Trash2,
  Upload,
} from "lucide-react";
import type { SummarizerDocumentOption } from "@/components/summaries/summarizer-hub";
import { ExplainThisDrawer } from "@/components/ui/explain-this-drawer";
import {
  formatDefinitionsMarkdown,
  formatFormulaSheetMarkdown,
  type FormulaItem,
  type FormulaSheetPayload,
  type KeyDefinitionItem,
  type KeyDefinitionsPayload,
  type StudyArtifactRecord,
} from "@/lib/tutor/modes";

interface StudyArtifactsPanelProps {
  artifactType: "formula_sheet" | "key_definitions";
  documents: SummarizerDocumentOption[];
  initialArtifacts: StudyArtifactRecord[];
  initialQuota: { used: number; remaining: number; limit: number };
  tableMissing: boolean;
}

function getCacheKey(artifactType: "formula_sheet" | "key_definitions") {
  return `notepulse_local_${artifactType}_v1`;
}

export function StudyArtifactsPanel({
  artifactType,
  documents,
  initialArtifacts,
  initialQuota,
  tableMissing,
}: StudyArtifactsPanelProps) {
  const isFormula = artifactType === "formula_sheet";
  const [selectedDocId, setSelectedDocId] = useState(documents[0]?.id ?? "");
  const [artifacts, setArtifacts] = useState<StudyArtifactRecord[]>(
    initialArtifacts.filter((a) => a.artifact_type === artifactType)
  );
  const [activeId, setActiveId] = useState<string | null>(
    initialArtifacts.find((a) => a.artifact_type === artifactType)?.id ?? null
  );
  const [quota, setQuota] = useState(initialQuota);
  const [generating, setGenerating] = useState(false);
  const [converting, setConverting] = useState(false);
  const [convertedMessage, setConvertedMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [explainTarget, setExplainTarget] = useState<{
    prompt: string;
    answer: string;
    courseId: string | null;
    sourceLabel: string;
  } | null>(null);

  useEffect(() => {
    if (!tableMissing) return;
    try {
      const raw = window.localStorage.getItem(getCacheKey(artifactType));
      if (!raw) return;
      const parsed = JSON.parse(raw) as StudyArtifactRecord[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        setArtifacts(parsed);
        setActiveId((prev) => prev ?? parsed[0]?.id ?? null);
      }
    } catch {
      // Ignore malformed cache
    }
  }, [artifactType, tableMissing]);

  const activeArtifact = useMemo(
    () => artifacts.find((a) => a.id === activeId) ?? artifacts[0] ?? null,
    [artifacts, activeId]
  );

  const docById = useMemo(
    () => new Map(documents.map((d) => [d.id, d])),
    [documents]
  );

  function saveCache(items: StudyArtifactRecord[]) {
    try {
      window.localStorage.setItem(
        getCacheKey(artifactType),
        JSON.stringify(items.slice(0, 15))
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  async function handleGenerate() {
    if (!selectedDocId || generating) return;
    setGenerating(true);
    setError(null);
    setConvertedMessage(null);

    try {
      const res = await fetch("/api/artifacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentId: selectedDocId,
          artifactType,
        }),
      });
      const data = (await res.json()) as {
        artifact?: StudyArtifactRecord;
        persisted?: boolean;
        quota?: { used: number; remaining: number; limit: number };
        error?: string;
      };

      if (data.quota) setQuota(data.quota);
      if (!res.ok || !data.artifact) {
        throw new Error(
          data.error ??
            `Could not generate ${isFormula ? "formula sheet" : "key definitions"} right now.`
        );
      }

      const nextList = [data.artifact, ...artifacts];
      setArtifacts(nextList);
      setActiveId(data.artifact.id);
      if (!data.persisted) {
        saveCache(nextList);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Generation failed unexpectedly. Please try again."
      );
    } finally {
      setGenerating(false);
    }
  }

  async function handleDelete(id: string) {
    setError(null);
    const remaining = artifacts.filter((a) => a.id !== id);
    setArtifacts(remaining);
    if (activeId === id) {
      setActiveId(remaining[0]?.id ?? null);
    }
    if (tableMissing) {
      saveCache(remaining);
      return;
    }
    try {
      await fetch(`/api/artifacts/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
    } catch {
      // Best-effort delete
    }
  }

  function buildMarkdown(artifact: StudyArtifactRecord): string {
    const doc = artifact.document_id ? docById.get(artifact.document_id) : null;
    if (artifact.artifact_type === "formula_sheet") {
      return formatFormulaSheetMarkdown(
        artifact.payload as FormulaSheetPayload,
        doc?.file_name
      );
    }
    return formatDefinitionsMarkdown(
      artifact.payload as KeyDefinitionsPayload,
      doc?.file_name
    );
  }

  async function handleCopyMarkdown(artifact: StudyArtifactRecord) {
    try {
      await navigator.clipboard.writeText(buildMarkdown(artifact));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not copy to clipboard.");
    }
  }

  function handleDownloadMarkdown(artifact: StudyArtifactRecord) {
    const md = buildMarkdown(artifact);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeName = artifact.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 50);
    a.href = url;
    a.download = `${safeName || artifactType}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleConvertDefinitionsToFlashcards(
    artifact: StudyArtifactRecord,
    defs: KeyDefinitionItem[]
  ) {
    if (!artifact.course_id || defs.length === 0 || converting) return;
    setConverting(true);
    setError(null);
    setConvertedMessage(null);

    try {
      const res = await fetch("/api/artifacts/to-flashcards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId: artifact.course_id,
          documentId: artifact.document_id,
          definitions: defs,
        }),
      });
      const data = (await res.json()) as {
        createdCount?: number;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Could not convert definitions to flashcards.");
      }
      setConvertedMessage(
        `Added ${data.createdCount ?? defs.length} flashcards to your FSRS study queue.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not convert definitions to flashcards."
      );
    } finally {
      setConverting(false);
    }
  }

  if (documents.length === 0) {
    return (
      <section className="panel flex flex-col items-center justify-center py-12 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
          {isFormula ? (
            <Calculator className="h-6 w-6" aria-hidden="true" />
          ) : (
            <BookMarked className="h-6 w-6" aria-hidden="true" />
          )}
        </div>
        <h2 className="mt-4 text-lg font-semibold text-ink">
          Upload a lecture first
        </h2>
        <p className="mt-1.5 max-w-md text-sm text-ink-muted">
          Upload a PDF or PowerPoint deck into any course to extract{" "}
          {isFormula
            ? "clean equations, variables, and units"
            : "exam-ready definitions you can turn into flashcards in one click"}
          .
        </p>
        <Link
          href="/courses"
          className="btn-primary mt-5 inline-flex items-center gap-2"
        >
          <Upload className="h-4 w-4" aria-hidden="true" />
          Go to courses
        </Link>
      </section>
    );
  }

  const activeDoc = activeArtifact?.document_id
    ? docById.get(activeArtifact.document_id) ?? null
    : null;
  const activeUnitLabel =
    activeDoc && /\.pptx?$/i.test(activeDoc.file_name) ? "Slide" : "Page";

  const formulaPayload =
    activeArtifact && isFormula
      ? (activeArtifact.payload as FormulaSheetPayload)
      : null;
  const definitionsPayload =
    activeArtifact && !isFormula
      ? (activeArtifact.payload as KeyDefinitionsPayload)
      : null;

  return (
    <div className="space-y-5">
      {/* Generator Card */}
      <section className="panel space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-ink">
              {isFormula ? "Formula Sheet Generator" : "Key Definitions Extractor"}
            </h2>
            <p className="mt-0.5 text-sm text-ink-muted">
              {isFormula
                ? "Extract every equation, variable meaning, unit, and source page directly from your lecture notes."
                : "Extract key terms, definitions, and concrete examples — then convert them straight into FSRS flashcards."}
            </p>
          </div>
          <span className="rounded-lg bg-surface-muted px-3 py-1 text-xs font-semibold text-ink-muted">
            {quota.remaining} / {quota.limit} runs left today
          </span>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label
              htmlFor={`${artifactType}-doc`}
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
            >
              Lecture file
            </label>
            <select
              id={`${artifactType}-doc`}
              value={selectedDocId}
              onChange={(e) => setSelectedDocId(e.target.value)}
              className="input-field"
              disabled={generating}
            >
              {documents.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.courseTitle} — {doc.file_name}
                  {doc.page_count ? ` (${doc.page_count}p)` : ""}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={generating || !selectedDocId}
            className="btn-primary inline-flex shrink-0 items-center justify-center gap-2 disabled:opacity-60"
          >
            {generating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Extracting...
              </>
            ) : isFormula ? (
              <>
                <Calculator className="h-4 w-4" aria-hidden="true" />
                Generate Formula Sheet
              </>
            ) : (
              <>
                <BookMarked className="h-4 w-4" aria-hidden="true" />
                Extract Key Definitions
              </>
            )}
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {convertedMessage && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200"
          >
            <span className="inline-flex items-center gap-1.5">
              <Check className="h-4 w-4" aria-hidden="true" />
              {convertedMessage}
            </span>
            {activeArtifact?.course_id && (
              <Link
                href={`/study?courseId=${encodeURIComponent(activeArtifact.course_id)}`}
                className="font-semibold underline"
              >
                Start studying now →
              </Link>
            )}
          </div>
        )}
      </section>

      {/* Saved List + Active Detail */}
      {artifacts.length > 0 && activeArtifact && (
        <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
          {/* History sidebar */}
          <aside className="panel space-y-2 h-fit">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Saved {isFormula ? "formula sheets" : "definition sets"} (
              {artifacts.length})
            </h3>
            <ul className="space-y-1.5">
              {artifacts.map((item) => {
                const selected = item.id === activeArtifact.id;
                return (
                  <li key={item.id} className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveId(item.id);
                        setConvertedMessage(null);
                      }}
                      className={`min-w-0 flex-1 rounded-lg border px-3 py-2 text-left transition ${
                        selected
                          ? "border-primary/40 bg-primary/10 text-primary"
                          : "border-transparent bg-surface-muted/50 text-ink hover:border-border"
                      }`}
                    >
                      <p className="truncate text-xs font-semibold">
                        {item.title}
                      </p>
                      <p className="mt-0.5 text-[11px] text-ink-muted">
                        {new Date(item.created_at).toLocaleDateString()}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(item.id)}
                      aria-label={`Delete ${item.title}`}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-muted transition hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>

          {/* Active Artifact Viewer */}
          <section className="panel space-y-5">
            <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h3 className="text-xl font-bold text-ink">
                  {activeArtifact.title}
                </h3>
                {activeDoc && (
                  <p className="mt-0.5 text-xs text-ink-muted">
                    {activeDoc.courseTitle} · {activeDoc.file_name}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!isFormula &&
                  definitionsPayload &&
                  definitionsPayload.definitions.length > 0 &&
                  activeArtifact.course_id && (
                    <button
                      type="button"
                      disabled={converting}
                      onClick={() =>
                        void handleConvertDefinitionsToFlashcards(
                          activeArtifact,
                          definitionsPayload.definitions
                        )
                      }
                      className="btn-primary !h-9 inline-flex items-center gap-1.5 px-3 text-xs"
                    >
                      {converting ? (
                        <Loader2
                          className="h-3.5 w-3.5 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      Convert to Flashcards
                    </button>
                  )}
                <button
                  type="button"
                  onClick={() => void handleCopyMarkdown(activeArtifact)}
                  className="btn-secondary !h-9 inline-flex items-center gap-1.5 px-3 text-xs"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {copied ? "Copied" : "Copy"}
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadMarkdown(activeArtifact)}
                  className="btn-secondary !h-9 inline-flex items-center gap-1.5 px-3 text-xs"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Export .md
                </button>
              </div>
            </div>

            {/* Formula Sheet Content */}
            {formulaPayload && (
              formulaPayload.formulas.length === 0 ? (
                <p className="rounded-xl border border-border bg-surface-muted/40 p-6 text-center text-sm text-ink-muted">
                  No mathematical equations were detected in this lecture file.
                </p>
              ) : (
                <div className="grid gap-4">
                  {formulaPayload.formulas.map((f: FormulaItem, idx: number) => (
                    <article
                      key={`${f.name}-${idx}`}
                      className="rounded-xl border border-border bg-surface-muted/35 p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-base font-bold text-ink">
                          {f.name}
                        </h4>
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                            <FileText className="h-3 w-3" aria-hidden="true" />
                            {activeUnitLabel} {f.source_page}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setExplainTarget({
                                prompt: `${f.name}: ${f.formula}`,
                                answer: `${f.meaning}. ${f.explanation}`,
                                courseId: activeArtifact.course_id,
                                sourceLabel: `${activeDoc?.file_name ?? activeArtifact.title} — ${activeUnitLabel} ${f.source_page}`,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-semibold text-ink transition hover:border-primary hover:text-primary"
                          >
                            <Lightbulb className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                            Explain
                          </button>
                        </div>
                      </div>

                      <div className="overflow-x-auto rounded-lg border border-primary/20 bg-surface px-4 py-3 font-mono text-sm font-semibold text-primary">
                        {f.formula}
                      </div>

                      <p className="text-sm text-ink">
                        <strong className="font-semibold">Meaning:</strong>{" "}
                        {f.meaning}
                      </p>

                      {f.variables && f.variables.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {f.variables.map((v, vIdx) => (
                            <span
                              key={`${v.symbol}-${vIdx}`}
                              className="rounded-lg border border-border bg-surface px-2.5 py-1 text-xs text-ink"
                            >
                              <code className="font-mono font-bold text-primary">
                                {v.symbol}
                              </code>{" "}
                              = {v.meaning}
                              {v.unit ? (
                                <span className="text-ink-muted"> ({v.unit})</span>
                              ) : null}
                            </span>
                          ))}
                        </div>
                      )}

                      <p className="text-xs leading-relaxed text-ink-muted">
                        <strong className="font-semibold text-ink">
                          When to use:
                        </strong>{" "}
                        {f.explanation}
                      </p>
                    </article>
                  ))}
                </div>
              )
            )}

            {/* Key Definitions Content */}
            {definitionsPayload && (
              <div className="grid gap-3.5 sm:grid-cols-2">
                {definitionsPayload.definitions.map((def, idx) => (
                  <article
                    key={`${def.term}-${idx}`}
                    className="flex flex-col justify-between rounded-xl border border-border bg-surface-muted/35 p-4 space-y-2.5"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="text-base font-bold text-ink">
                          {def.term}
                        </h4>
                        <span className="shrink-0 rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                          {activeUnitLabel} {def.source_page}
                        </span>
                      </div>
                      <p className="text-sm leading-relaxed text-ink">
                        {def.definition}
                      </p>
                      <p className="rounded-lg border border-border/70 bg-surface px-3 py-2 text-xs text-ink-muted">
                        <strong className="font-semibold text-ink">
                          Example:
                        </strong>{" "}
                        {def.example}
                      </p>
                    </div>
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          setExplainTarget({
                            prompt: def.term,
                            answer: `${def.definition} Example: ${def.example}`,
                            courseId: activeArtifact.course_id,
                            sourceLabel: `${activeDoc?.file_name ?? activeArtifact.title} — ${activeUnitLabel} ${def.source_page}`,
                          })
                        }
                        className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                      >
                        <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />
                        Explain this concept
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {explainTarget && (
        <ExplainThisDrawer
          open={Boolean(explainTarget)}
          onClose={() => setExplainTarget(null)}
          prompt={explainTarget.prompt}
          answer={explainTarget.answer}
          courseId={explainTarget.courseId}
          sourceLabel={explainTarget.sourceLabel}
        />
      )}
    </div>
  );
}
