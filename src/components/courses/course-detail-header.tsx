"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ArrowLeft, Calendar, Pencil, Trash2 } from "lucide-react";
import type { Course } from "@/types/database";
import {
  COURSE_COLOR_STYLES,
  getExamCountdown,
} from "@/lib/courses/validation";
import { deleteCourseAction } from "@/app/(app)/courses/actions";
import { CourseFormDialog } from "@/components/courses/course-form-dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

interface CourseDetailHeaderProps {
  course: Course;
  cardCount: number;
  documentCount: number;
}

export function CourseDetailHeader({
  course,
  cardCount,
  documentCount,
}: CourseDetailHeaderProps) {
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [isDeleting, startDeleteTransition] = useTransition();

  const colorStyle =
    COURSE_COLOR_STYLES[course.color] ?? COURSE_COLOR_STYLES.indigo;
  const countdown = getExamCountdown(course.exam_date);

  return (
    <>
      <div className="space-y-4">
        <Link
          href="/courses"
          className="type-nav inline-flex items-center gap-1.5 text-[#1259cd] hover:text-[#070141] hover:underline focus-visible:outline-2 focus-visible:outline-[#1259cd]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All courses
        </Link>

        <div className="panel flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`type-badge inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 ${colorStyle.badge}`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${colorStyle.dot}`}
                  aria-hidden="true"
                />
                {countdown.label}
              </span>
              {course.exam_date && (
                <span className="type-badge inline-flex items-center gap-1 text-[#46507a]">
                  <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                  {course.exam_date}
                </span>
              )}
            </div>

            <h1 className="type-h1 mt-2.5">{course.title}</h1>

            {course.description && (
              <p className="type-body mt-1.5 max-w-2xl text-[#46507a]">
                {course.description}
              </p>
            )}

            <p className="type-badge mt-3 text-[#46507a]">
              {documentCount} {documentCount === 1 ? "lecture PDF" : "lecture PDFs"} ·{" "}
              {cardCount} {cardCount === 1 ? "flashcard" : "flashcards"}
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => setEditOpen(true)}
              className="btn-secondary"
            >
              <Pencil className="h-4 w-4" aria-hidden="true" />
              Edit course
            </button>
            <button
              type="button"
              onClick={() => setDeleteOpen(true)}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-[8px] border border-red-200 bg-white px-4 text-sm font-semibold text-red-700 transition hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-red-600"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Delete
            </button>
          </div>
        </div>
      </div>

      <CourseFormDialog
        open={editOpen}
        course={course}
        onClose={() => setEditOpen(false)}
      />

      <ConfirmDialog
        open={deleteOpen}
        title={`Delete "${course.title}"?`}
        description="This permanently removes this course along with all uploaded lecture PDFs, flashcards, quizzes, and study history."
        confirmLabel="Delete course"
        destructive
        loading={isDeleting}
        onCancel={() => setDeleteOpen(false)}
        onConfirm={() => {
          startDeleteTransition(async () => {
            await deleteCourseAction(course.id, true);
          });
        }}
      />
    </>
  );
}
