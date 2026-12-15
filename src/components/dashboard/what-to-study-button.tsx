"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Clock, Compass, Target, X } from "lucide-react";
import type { StudyRecommendation } from "@/lib/dashboard/coach";

interface WhatToStudyButtonProps {
  recommendation: StudyRecommendation;
}

export function WhatToStudyButton({ recommendation }: WhatToStudyButtonProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const urgencyBadge =
    recommendation.urgency === "high"
      ? { label: "High priority", cls: "bg-[#0a6de4] text-white" }
      : recommendation.urgency === "medium"
        ? { label: "Recommended next", cls: "bg-[#1259cd]/15 text-[#1259cd]" }
        : { label: "On track", cls: "bg-emerald-50 text-emerald-800" };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="btn-secondary cursor-pointer whitespace-nowrap"
      >
        <Compass className="h-4 w-4 text-[#0a6de4]" aria-hidden="true" />
        What should I study?
      </button>

      <dialog
        ref={dialogRef}
        onClose={() => setOpen(false)}
        aria-labelledby="coach-rec-title"
        className="app-dialog m-auto w-[min(92vw,480px)] rounded-[16px] border border-[#d8e0f5] p-6 text-left shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-[#0a6de4]/12 text-[#0a6de4]">
              <Target className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <p className="type-badge uppercase tracking-wider text-[#46507a]">
                Your recommendation
              </p>
              <span
                className={`type-badge mt-0.5 inline-flex rounded-full px-2.5 py-0.5 ${urgencyBadge.cls}`}
              >
                {urgencyBadge.label}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close recommendation"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] text-[#46507a] hover:bg-[#edf1fb] hover:text-[#070141]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <h2 id="coach-rec-title" className="type-h2 mt-5 text-[#070141]">
          {recommendation.headline}
        </h2>

        <div className="glass-inset mt-4 rounded-[10px] p-4">
          <p className="type-badge uppercase tracking-wide text-[#1259cd]">
            Why this next
          </p>
          <p className="type-body mt-1 text-sm text-[#070141]">
            {recommendation.reason}
          </p>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#e7ecf8] pt-4">
          <span className="type-badge inline-flex items-center gap-1.5 text-[#46507a]">
            <Clock className="h-3.5 w-3.5 text-[#1259cd]" aria-hidden="true" />
            Estimated {recommendation.estimatedMinutes} min
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="btn-secondary !h-10 cursor-pointer !px-3.5 !text-sm"
            >
              Close
            </button>
            <Link
              href={recommendation.href}
              onClick={() => setOpen(false)}
              className="btn-primary !h-10 !px-4 !text-sm"
            >
              {recommendation.actionLabel}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </dialog>
    </>
  );
}
