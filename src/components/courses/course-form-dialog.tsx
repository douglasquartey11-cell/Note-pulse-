"use client";

import { useActionState, useEffect, useId, useRef } from "react";
import { AlertCircle, Loader2, X } from "lucide-react";
import type { Course } from "@/types/database";
import {
  COURSE_COLORS,
  COURSE_COLOR_STYLES,
} from "@/lib/courses/validation";
import {
  createCourseAction,
  updateCourseAction,
  type CourseActionState,
} from "@/app/(app)/courses/actions";

interface CourseFormDialogProps {
  open: boolean;
  course?: Course | null;
  onClose: () => void;
}

const initialState: CourseActionState = {};

export function CourseFormDialog({
  open,
  course,
  onClose,
}: CourseFormDialogProps) {
  const isEditing = Boolean(course);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const formKey = course ? `edit-${course.id}-${course.updated_at}` : "create-new";

  const [state, formAction, isPending] = useActionState(
    isEditing ? updateCourseAction : createCourseAction,
    initialState
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (state.success && open) {
      onClose();
    }
  }, [state.success, open, onClose]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!isPending) onClose();
      }}
      className="app-dialog m-auto w-[min(92vw,500px)] rounded-[12px] p-5 text-[#070141]"
    >
      <div className="flex items-center justify-between gap-4">
        <h1 id={titleId} className="type-h2">
          {isEditing ? "Edit course" : "Create a course"}
        </h1>
        <button
          type="button"
          onClick={onClose}
          disabled={isPending}
          aria-label="Close dialog"
          className="flex h-11 w-11 items-center justify-center rounded-[8px] text-[#46507a] hover:bg-[#edf1fb] hover:text-[#070141] focus-visible:outline-2 focus-visible:outline-[#1259cd]"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {state.error && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-[8px] border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{state.error}</span>
        </div>
      )}

      <form key={formKey} action={formAction} className="mt-4 space-y-4">
        {course && <input type="hidden" name="id" value={course.id} />}

        <div>
          <label
            htmlFor="course-title"
            className="block text-sm font-semibold text-[#070141]"
          >
            Course name
          </label>
          <input
            id="course-title"
            name="title"
            type="text"
            required
            autoFocus
            maxLength={120}
            defaultValue={course?.title ?? ""}
            placeholder="e.g. Organic Chemistry 201"
            aria-invalid={state.fieldErrors?.title ? "true" : "false"}
            className="form-control mt-1.5 block h-11 w-full rounded-[8px] border border-[#c4d0ee] bg-white px-3.5 text-sm text-[#070141] placeholder:text-[#6873a1] focus:border-[#1259cd] focus:outline-none focus:ring-2 focus:ring-[#1259cd]/20"
          />
          {state.fieldErrors?.title && (
            <p className="mt-1 text-xs text-red-600">{state.fieldErrors.title}</p>
          )}
        </div>

        <div>
          <label
            htmlFor="course-description"
            className="block text-sm font-semibold text-[#070141]"
          >
            Description <span className="font-normal text-[#46507a]">(optional)</span>
          </label>
          <textarea
            id="course-description"
            name="description"
            rows={2}
            maxLength={500}
            defaultValue={course?.description ?? ""}
            placeholder="Professor, semester, or focus topics..."
            className="mt-1.5 block w-full rounded-[8px] border border-[#c4d0ee] bg-white px-3.5 py-2.5 text-sm text-[#070141] placeholder:text-[#6873a1] focus:border-[#1259cd] focus:outline-none focus:ring-2 focus:ring-[#1259cd]/20"
          />
          {state.fieldErrors?.description && (
            <p className="mt-1 text-xs text-red-600">
              {state.fieldErrors.description}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="course-exam-date"
            className="block text-sm font-semibold text-[#070141]"
          >
            Exam date <span className="font-normal text-[#46507a]">(optional)</span>
          </label>
          <p id="exam-date-hint" className="mt-0.5 text-xs text-[#46507a]">
            Used to prioritise your weekly revision schedule.
          </p>
          <input
            id="course-exam-date"
            name="examDate"
            type="date"
            defaultValue={course?.exam_date ?? ""}
            aria-describedby="exam-date-hint"
            className="mt-1.5 block h-11 w-full rounded-[8px] border border-[#c4d0ee] bg-white px-3.5 text-sm text-[#070141] focus:border-[#1259cd] focus:outline-none focus:ring-2 focus:ring-[#1259cd]/20"
          />
          {state.fieldErrors?.examDate && (
            <p className="mt-1 text-xs text-red-600">{state.fieldErrors.examDate}</p>
          )}
        </div>

        <fieldset>
          <legend className="text-sm font-semibold text-[#070141]">
            Course tag color
          </legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {COURSE_COLORS.map((color) => {
              const style = COURSE_COLOR_STYLES[color];
              const isDefault = (course?.color ?? "indigo") === color;
              return (
                <label
                  key={color}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-[8px] border border-[#d8e0f5] px-3 py-2 text-xs font-semibold text-[#070141] has-[:checked]:border-[#1259cd] has-[:checked]:bg-[#edf1fb]"
                >
                  <input
                    type="radio"
                    name="color"
                    value={color}
                    defaultChecked={isDefault}
                    className="sr-only"
                  />
                  <span
                    className={`h-3 w-3 rounded-full ${style.dot}`}
                    aria-hidden="true"
                  />
                  {style.label}
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            disabled={isPending}
            onClick={onClose}
            className="btn-secondary"
          >
            Cancel
          </button>
          <button type="submit" disabled={isPending} className="btn-primary">
            {isPending && (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            )}
            {isEditing ? "Save changes" : "Create course"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
