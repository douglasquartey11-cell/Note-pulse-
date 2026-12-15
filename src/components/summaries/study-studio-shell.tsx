"use client";

import { useState } from "react";
import { BookMarked, BookText, Calculator } from "lucide-react";
import type { DocumentSummaryRecord } from "@/types/database";
import type { StudyArtifactRecord } from "@/lib/tutor/modes";
import {
  SummarizerHub,
  type SummarizerDocumentOption,
} from "@/components/summaries/summarizer-hub";
import { StudyArtifactsPanel } from "@/components/summaries/study-artifacts-panel";

export type StudyStudioTab = "summaries" | "formulas" | "definitions";

interface StudyStudioShellProps {
  initialTab: StudyStudioTab;
  initialSummaries: DocumentSummaryRecord[];
  initialArtifacts: StudyArtifactRecord[];
  documents: SummarizerDocumentOption[];
  initialQuota: { used: number; remaining: number; limit: number };
  activeModelLabel: string;
  summariesTableMissing: boolean;
  artifactsTableMissing: boolean;
}

const TABS: Array<{
  id: StudyStudioTab;
  label: string;
  icon: typeof BookText;
}> = [
  { id: "summaries", label: "Summaries", icon: BookText },
  { id: "formulas", label: "Formula Sheets", icon: Calculator },
  { id: "definitions", label: "Key Definitions", icon: BookMarked },
];

export function StudyStudioShell({
  initialTab,
  initialSummaries,
  initialArtifacts,
  documents,
  initialQuota,
  activeModelLabel,
  summariesTableMissing,
  artifactsTableMissing,
}: StudyStudioShellProps) {
  const [activeTab, setActiveTab] = useState<StudyStudioTab>(initialTab);

  return (
    <div className="space-y-5">
      {/* Studio Mode Tabs */}
      <div
        role="tablist"
        aria-label="Study material generators"
        className="inline-flex flex-wrap gap-1.5 rounded-xl border border-border bg-surface p-1.5 shadow-xs"
      >
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(id)}
              className={`inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-xs font-semibold transition sm:text-sm ${
                active
                  ? "bg-primary text-white shadow-xs"
                  : "text-ink-muted hover:bg-surface-muted hover:text-ink"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {label}
            </button>
          );
        })}
      </div>

      {activeTab === "summaries" && (
        <SummarizerHub
          initialSummaries={initialSummaries}
          documents={documents}
          initialQuota={initialQuota}
          activeModelLabel={activeModelLabel}
          tableMissing={summariesTableMissing}
        />
      )}

      {activeTab === "formulas" && (
        <StudyArtifactsPanel
          artifactType="formula_sheet"
          documents={documents}
          initialArtifacts={initialArtifacts}
          initialQuota={initialQuota}
          tableMissing={artifactsTableMissing}
        />
      )}

      {activeTab === "definitions" && (
        <StudyArtifactsPanel
          artifactType="key_definitions"
          documents={documents}
          initialArtifacts={initialArtifacts}
          initialQuota={initialQuota}
          tableMissing={artifactsTableMissing}
        />
      )}
    </div>
  );
}
