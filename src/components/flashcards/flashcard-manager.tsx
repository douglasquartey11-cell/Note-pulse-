"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  BookOpen,
  FileText,
  ImageDown,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import type { Flashcard } from "@/types/database";
import { CARD_STATE_LABELS } from "@/lib/flashcards/validation";
import {
  downloadFlashcardAsPng,
  downloadFlashcardsAsImages,
} from "@/lib/flashcards/export-image";
import { CardEditDialog } from "@/components/flashcards/card-edit-dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

export interface FlashcardListItem extends Flashcard {
  courseTitle?: string;
  documentName?: string | null;
}

interface FlashcardManagerProps {
  initialCards: FlashcardListItem[];
  courseId?: string;
  courses?: Array<{ id: string; title: string }>;
  heading?: string;
}

export function FlashcardManager({
  initialCards,
  courseId,
  courses,
  heading = "Flashcards",
}: FlashcardManagerProps) {
  const router = useRouter();
  const [cards, setCards] = useState<FlashcardListItem[]>(initialCards);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCourseFilter, setSelectedCourseFilter] = useState<string>("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<FlashcardListItem | null>(null);
  const [deletingCard, setDeletingCard] = useState<FlashcardListItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [exportingCardId, setExportingCardId] = useState<string | null>(null);
  const [batchExportProgress, setBatchExportProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const courseNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of courses ?? []) map.set(c.id, c.title);
    return map;
  }, [courses]);

  const filteredCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cards.filter((card) => {
      if (
        !courseId &&
        selectedCourseFilter !== "all" &&
        card.course_id !== selectedCourseFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        card.front.toLowerCase().includes(q) ||
        card.back.toLowerCase().includes(q) ||
        (card.documentName ?? "").toLowerCase().includes(q) ||
        `page ${card.source_page}`.includes(q)
      );
    });
  }, [cards, searchQuery, selectedCourseFilter, courseId]);

  const handleSaved = (saved: Flashcard, mode: "create" | "edit") => {
    if (mode === "edit") {
      setCards((prev) =>
        prev.map((c) => (c.id === saved.id ? { ...c, ...saved } : c))
      );
    } else {
      const enriched: FlashcardListItem = {
        ...saved,
        courseTitle: courseNameMap.get(saved.course_id),
      };
      setCards((prev) => [enriched, ...prev]);
    }
    router.refresh();
  };

  const handleConfirmDelete = async () => {
    if (!deletingCard) return;
    setIsDeleting(true);
    setError(null);
    try {
      const res = await fetch(`/api/cards/${deletingCard.id}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "Could not delete flashcard.");
      }
      setCards((prev) => prev.filter((c) => c.id !== deletingCard.id));
      setDeletingCard(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExportSingle = async (card: FlashcardListItem) => {
    setExportingCardId(card.id);
    setError(null);
    try {
      await downloadFlashcardAsPng(card);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not export flashcard image."
      );
    } finally {
      setExportingCardId(null);
    }
  };

  const handleExportAll = async () => {
    if (filteredCards.length === 0) return;
    setError(null);
    setBatchExportProgress({ done: 0, total: filteredCards.length });
    try {
      const deckLabel =
        selectedCourseFilter !== "all"
          ? courseNameMap.get(selectedCourseFilter) ?? heading
          : heading;
      await downloadFlashcardsAsImages(
        filteredCards,
        deckLabel,
        (done, total) => setBatchExportProgress({ done, total })
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not export flashcard images."
      );
    } finally {
      setBatchExportProgress(null);
    }
  };

  const canCreateCard = Boolean(courseId || (courses && courses.length > 0));

  return (
    <section aria-labelledby="cards-heading" className="panel space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="cards-heading" className="type-h3">
            {heading} ({filteredCards.length})
          </h2>
          <p className="type-badge mt-1 !font-normal text-[#46507a]">
            Review, edit, or delete cards — every card links back to its source PDF page.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          {filteredCards.length > 0 && (
            <button
              type="button"
              onClick={() => void handleExportAll()}
              disabled={Boolean(batchExportProgress)}
              className="btn-secondary cursor-pointer"
            >
              {batchExportProgress ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Exporting {batchExportProgress.done}/{batchExportProgress.total}…
                </>
              ) : (
                <>
                  <ImageDown className="h-4 w-4" aria-hidden="true" />
                  {filteredCards.length === 1
                    ? "Export PNG"
                    : `Export images (${filteredCards.length})`}
                </>
              )}
            </button>
          )}
          {cards.length > 0 && (
            <Link
              href={courseId ? `/study?courseId=${courseId}` : "/study"}
              className="btn-highlight"
            >
              <BookOpen className="h-4 w-4" aria-hidden="true" />
              Study mode
            </Link>
          )}
          {canCreateCard && (
            <button
              type="button"
              onClick={() => {
                setEditingCard(null);
                setDialogOpen(true);
              }}
              className="btn-secondary"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add card
            </button>
          )}
        </div>
      </div>

      {cards.length > 0 && (
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#46507a]"
              aria-hidden="true"
            />
            <label htmlFor="card-search" className="sr-only">
              Search flashcards
            </label>
            <input
              id="card-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search questions, answers, lecture name, or page..."
              className="h-11 w-full rounded-[8px] border border-[#c4d0ee] bg-[#f6f8fc] pl-10 pr-3.5 text-[15px] text-[#070141] placeholder:text-[#6873a1] focus:border-[#1259cd] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1259cd]/20"
            />
          </div>

          {!courseId && courses && courses.length > 1 && (
            <div>
              <label htmlFor="course-filter" className="sr-only">
                Filter by course
              </label>
              <select
                id="course-filter"
                value={selectedCourseFilter}
                onChange={(e) => setSelectedCourseFilter(e.target.value)}
                className="h-11 w-full rounded-[8px] border border-[#c4d0ee] bg-white px-3.5 text-[15px] text-[#070141] focus:border-[#1259cd] focus:outline-none focus:ring-2 focus:ring-[#1259cd]/20 sm:w-52"
              >
                <option value="all">All courses</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[8px] border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {filteredCards.length === 0 ? (
        <div className="rounded-[12px] border border-dashed border-[#c4d0ee] bg-[#f6f8fc] px-5 py-10 text-center">
          <Layers
            className="mx-auto h-7 w-7 text-[#46507a]"
            aria-hidden="true"
          />
          <p className="type-nav mt-2.5 text-[#070141]">
            {cards.length === 0
              ? "No flashcards yet"
              : "No flashcards match your search"}
          </p>
          <p className="type-badge mt-1 !font-normal text-[#46507a]">
            {cards.length === 0
              ? "Click \"Generate cards\" on an uploaded lecture PDF to build your deck automatically."
              : "Try clearing your search or course filter."}
          </p>
        </div>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {filteredCards.map((card) => (
            <li
              key={card.id}
              className="glass-inset flex flex-col justify-between rounded-[12px] p-5 transition hover:border-[#0a6de4]"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="type-badge inline-flex items-center gap-1 rounded-full bg-[#0a6de4] px-2.5 py-1 text-white">
                      <FileText className="h-3 w-3" aria-hidden="true" />
                      Page {card.source_page}
                    </span>
                    <span className="type-badge rounded-full bg-[#1259cd]/12 px-2.5 py-1 text-[#070141]">
                      {CARD_STATE_LABELS[card.state] ?? "New"}
                    </span>
                    {!courseId && card.courseTitle && (
                      <span className="type-badge rounded-full bg-white px-2.5 py-1 text-[#46507a]">
                        {card.courseTitle}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleExportSingle(card)}
                      disabled={exportingCardId === card.id || Boolean(batchExportProgress)}
                      aria-label="Export flashcard as PNG image"
                      title="Export as PNG"
                      className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-[8px] text-[#46507a] hover:bg-white hover:text-[#0a6de4] focus-visible:outline-2 focus-visible:outline-[#1259cd] disabled:opacity-50"
                    >
                      {exportingCardId === card.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <ImageDown className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCard(card);
                        setDialogOpen(true);
                      }}
                      aria-label="Edit flashcard"
                      className="flex h-9 w-9 items-center justify-center rounded-[8px] text-[#46507a] hover:bg-white hover:text-[#070141] focus-visible:outline-2 focus-visible:outline-[#1259cd]"
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingCard(card)}
                      aria-label="Delete flashcard"
                      className="flex h-9 w-9 items-center justify-center rounded-[8px] text-[#46507a] hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-red-600"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <h3 className="type-h3 mt-3">{card.front}</h3>
                <p className="type-body mt-2 whitespace-pre-wrap text-[#1e2454]">
                  {card.back}
                </p>

                {card.source_excerpt && (
                  <blockquote className="type-badge mt-3 border-l-2 border-[#1259cd]/45 pl-3 !font-normal italic text-[#46507a]">
                    &ldquo;{card.source_excerpt}&rdquo;
                  </blockquote>
                )}
              </div>

              {card.documentName && (
                <p className="type-badge mt-4 border-t border-[#d8e0f5] pt-3 !font-normal text-[#46507a]">
                  Source: {card.documentName} · Page {card.source_page}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      <CardEditDialog
        open={dialogOpen}
        card={editingCard}
        courseId={courseId}
        courses={courses}
        onClose={() => setDialogOpen(false)}
        onSaved={handleSaved}
      />

      <ConfirmDialog
        open={Boolean(deletingCard)}
        title="Delete this flashcard?"
        description="This removes the flashcard and its spaced-repetition review history permanently."
        confirmLabel="Delete card"
        destructive
        loading={isDeleting}
        onCancel={() => setDeletingCard(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </section>
  );
}
