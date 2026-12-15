"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BookMarked,
  BookText,
  Calculator,
  ClipboardCheck,
  FileText,
  FolderKanban,
  Layers,
  Loader2,
  Search,
  X,
} from "lucide-react";
import type { GlobalSearchResultItem } from "@/app/api/search/route";

const TYPE_META: Record<
  GlobalSearchResultItem["type"],
  { label: string; icon: typeof Search }
> = {
  course: { label: "Course", icon: FolderKanban },
  lecture: { label: "Lecture", icon: FileText },
  flashcard: { label: "Flashcard", icon: Layers },
  quiz: { label: "Quiz", icon: ClipboardCheck },
  summary: { label: "Summary", icon: BookText },
  formula: { label: "Formula Sheet", icon: Calculator },
  definition: { label: "Definitions", icon: BookMarked },
};

interface GlobalSearchProps {
  compact?: boolean;
}

export function GlobalSearch({ compact = false }: GlobalSearchProps) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GlobalSearchResultItem[]>([]);
  const [loading, setLoading] = useState(false);

  // Global Cmd+K / Ctrl+K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      setTimeout(() => inputRef.current?.focus(), 20);
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(trimmed)}`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const json = (await res.json()) as {
          results?: GlobalSearchResultItem[];
        };
        setResults(json.results ?? []);
      } catch {
        // Ignore aborted searches
      } finally {
        setLoading(false);
      }
    }, 220);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const handleNavigate = (href: string) => {
    setOpen(false);
    setQuery("");
    setResults([]);
    router.push(href);
  };

  return (
    <>
      {compact ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Search courses, lectures, flashcards, and quizzes"
          className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-[8px] border border-[#d8e0f5] bg-white/70 text-[#070141] transition hover:border-[#0a6de4] focus-visible:outline-2 focus-visible:outline-[#0a6de4]"
        >
          <Search className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-[8px] border border-[#d8e0f5] bg-white/75 px-3 text-left text-xs text-[#46507a] transition hover:border-[#0a6de4] hover:text-[#070141] focus-visible:outline-2 focus-visible:outline-[#0a6de4]"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">Search notes…</span>
          </span>
          <kbd className="rounded bg-[#edf1fb] px-1.5 py-0.5 font-mono text-[10px] text-[#46507a]">
            ⌘K
          </kbd>
        </button>
      )}

      <dialog
        ref={dialogRef}
        onClose={() => setOpen(false)}
        aria-label="Search your study workspace"
        className="app-dialog m-auto w-[min(94vw,560px)] rounded-[16px] border border-[#d8e0f5] p-0 text-left shadow-2xl"
      >
        <div className="flex items-center gap-2.5 border-b border-[#e4eaf7] px-4 py-3.5">
          <Search className="h-4 w-4 shrink-0 text-[#46507a]" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search courses, lectures, flashcards, quizzes, summaries…"
            className="w-full bg-transparent text-sm text-[#070141] placeholder:text-[#6f7ca6] focus:outline-none"
          />
          {loading && (
            <Loader2
              className="h-4 w-4 shrink-0 animate-spin text-[#0a6de4]"
              aria-hidden="true"
            />
          )}
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close search"
            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-[#46507a] hover:bg-[#edf1fb]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-3">
          {query.trim().length < 2 ? (
            <p className="px-2 py-6 text-center text-xs text-[#46507a]">
              Type at least 2 characters to search across your courses, lectures,
              flashcards, quizzes, and summaries.
            </p>
          ) : results.length === 0 && !loading ? (
            <p className="px-2 py-6 text-center text-xs text-[#46507a]">
              No matches found for &ldquo;{query.trim()}&rdquo;.
            </p>
          ) : (
            <ul className="space-y-1">
              {results.map((item) => {
                const { label, icon: Icon } = TYPE_META[item.type];
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => handleNavigate(item.href)}
                      className="flex w-full cursor-pointer items-start gap-3 rounded-[10px] px-3 py-2.5 text-left transition hover:bg-[#edf1fb] focus-visible:outline-2 focus-visible:outline-[#0a6de4]"
                    >
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[#0a6de4]/12 text-[#1259cd]">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="type-nav truncate text-[#070141]">
                            {item.title}
                          </span>
                          <span className="type-badge shrink-0 rounded-full bg-[#edf1fb] px-2 py-0.5 text-[#46507a]">
                            {label}
                          </span>
                        </span>
                        <span className="type-badge mt-0.5 block truncate !font-normal text-[#46507a]">
                          {item.subtitle}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </dialog>
    </>
  );
}
