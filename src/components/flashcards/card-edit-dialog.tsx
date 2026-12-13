"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, Loader2, X } from "lucide-react";
import type { Flashcard } from "@/types/database";
import { MAX_PDF_PAGES } from "@/lib/pdf/validation";

interface CardEditDialogProps {
  open: boolean;
  card?: Flashcard | null;
  courseId?: string;
  courses?: Array<{ id: string; title: string }>;
  onClose: () => void;
  onSaved: (card: Flashcard, mode: "create" | "edit") => void;
}

export function CardEditDialog({
  open,
  card,
  courseId,
  courses,
  onClose,
  onSaved,
}: CardEditDialogProps) {
  const isEditing = Boolean(card);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const [selectedCourseId, setSelectedCourseId] = useState(
    card?.course_id ?? courseId ?? courses?.[0]?.id ?? ""
  );
  const [front, setFront] = useState(card?.front ?? "");
  const [back, setBack] = useState(card?.back ?? "");
  const [sourcePage, setSourcePage] = useState(String(card?.source_page ?? 1));
  const [sourceExcerpt, setSourceExcerpt] = useState(card?.source_excerpt ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setSelectedCourseId(card?.course_id ?? courseId ?? courses?.[0]?.id ?? "");
      setFront(card?.front ?? "");
      setBack(card?.back ?? "");
      setSourcePage(String(card?.source_page ?? 1));
      setSourceExcerpt(card?.source_excerpt ?? "");
      setError(null);
    }
  }, [open, card, courseId, courses]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);

    try {
      const pageNum = Number.parseInt(sourcePage, 10);
      const endpoint = isEditing ? `/api/cards/${card!.id}` : "/api/cards";
      const method = isEditing ? "PATCH" : "POST";
      const payload = isEditing
        ? {
            front,
            back,
            sourcePage: pageNum,
            sourceExcerpt,
          }
        : {
            courseId: selectedCourseId,
            front,
            back,
            sourcePage: pageNum,
            sourceExcerpt,
          };

      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = (await res.json()) as { card?: Flashcard; error?: string };
      if (!res.ok || !json.card) {
        throw new Error(json.error || "Failed to save flashcard.");
      }

      onSaved(json.card, isEditing ? "edit" : "create");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save card.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) onClose();
      }}
      className="app-dialog m-auto w-[min(92vw,540px)] rounded-[12px] p-5 text-[#070141]"
    >
      <div className="flex items-center justify-between gap-4">
        <h1 id={titleId} className="type-h2">
          {isEditing ? "Edit flashcard" : "Add flashcard"}
        </h1>
        <button
          type="button"
          onClick={onClose}
          disabled={saving}
          aria-label="Close dialog"
          className="flex h-11 w-11 items-center justify-center rounded-[8px] text-[#46507a] hover:bg-[#edf1fb] hover:text-[#070141] focus-visible:outline-2 focus-visible:outline-[#1259cd]"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-[8px] border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4">
        {!isEditing && !courseId && courses && courses.length > 0 && (
          <div>
            <label htmlFor="card-course" className="type-nav block text-[#070141]">
              Course
            </label>
            <select
              id="card-course"
              value={selectedCourseId}
              onChange={(e) => setSelectedCourseId(e.target.value)}
              required
              className="mt-1.5 block h-11 w-full rounded-[8px] border border-[#c4d0ee] bg-white px-3 text-[15px] text-[#070141] focus:border-[#1259cd] focus:outline-none focus:ring-2 focus:ring-[#1259cd]/20"
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label htmlFor="card-front" className="type-nav block text-[#070141]">
            Front (Question / Prompt)
          </label>
          <textarea
            id="card-front"
            required
            autoFocus
            rows={2}
            maxLength={600}
            value={front}
            onChange={(e) => setFront(e.target.value)}
            placeholder="What is the primary role of..."
            className="mt-1.5 block w-full rounded-[8px] border border-[#c4d0ee] bg-white px-3.5 py-2.5 text-[15px] text-[#070141] focus:border-[#1259cd] focus:outline-none focus:ring-2 focus:ring-[#1259cd]/20"
          />
        </div>

        <div>
          <label htmlFor="card-back" className="type-nav block text-[#070141]">
            Back (Answer)
          </label>
          <textarea
            id="card-back"
            required
            rows={4}
            maxLength={1500}
            value={back}
            onChange={(e) => setBack(e.target.value)}
            placeholder="Concise answer grounded in your lecture notes..."
            className="mt-1.5 block w-full rounded-[8px] border border-[#c4d0ee] bg-white px-3.5 py-2.5 text-[15px] text-[#070141] focus:border-[#1259cd] focus:outline-none focus:ring-2 focus:ring-[#1259cd]/20"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label
              htmlFor="card-source-page"
              className="type-nav block text-[#070141]"
            >
              Source page
            </label>
            <input
              id="card-source-page"
              type="number"
              required
              min={1}
              max={MAX_PDF_PAGES}
              value={sourcePage}
              onChange={(e) => setSourcePage(e.target.value)}
              className="mt-1.5 block h-11 w-full rounded-[8px] border border-[#c4d0ee] bg-white px-3.5 text-[15px] text-[#070141] focus:border-[#1259cd] focus:outline-none focus:ring-2 focus:ring-[#1259cd]/20"
            />
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="card-excerpt"
              className="type-nav block text-[#070141]"
            >
              Source quote <span className="font-normal text-[#46507a]">(optional)</span>
            </label>
            <input
              id="card-excerpt"
              type="text"
              maxLength={300}
              value={sourceExcerpt}
              onChange={(e) => setSourceExcerpt(e.target.value)}
              placeholder="Short phrase from the PDF page"
              className="mt-1.5 block h-11 w-full rounded-[8px] border border-[#c4d0ee] bg-white px-3.5 text-[15px] text-[#070141] focus:border-[#1259cd] focus:outline-none focus:ring-2 focus:ring-[#1259cd]/20"
            />
          </div>
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="btn-secondary"
          >
            Cancel
          </button>
          <button type="submit" disabled={saving} className="btn-primary">
            {saving && (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            )}
            {isEditing ? "Save changes" : "Add card"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
