"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Calendar,
  FileText,
  Layers,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import type { Course } from "@/types/database";
import {
  COURSE_COLOR_STYLES,
  getExamCountdown,
} from "@/lib/courses/validation";
import { deleteCourseAction } from "@/app/(app)/courses/actions";
import { CourseFormDialog } from "@/components/courses/course-form-dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

export interface CourseWithCounts extends Course {
  documentCount: number;
  cardCount: number;
}

interface CoursesGridProps {
  courses: CourseWithCounts[];
}

export function CoursesGrid({ courses }: CoursesGridProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [deletingCourse, setDeletingCourse] = useState<Course | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeleting, startDeleteTransition] = useTransition();

  const openCreate = () => {
    setEditingCourse(null);
    setFormOpen(true);
  };

  const openEdit = (course: Course) => {
    setEditingCourse(course);
    setFormOpen(true);
  };

  const handleConfirmDelete = () => {
    if (!deletingCourse) return;
    setDeleteError(null);
    const id = deletingCourse.id;
    startDeleteTransition(async () => {
      const result = await deleteCourseAction(id, false);
      if (result.error) {
        setDeleteError(result.error);
      } else {
        setDeletingCourse(null);
      }
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="type-h1">Courses</h1>
          <p className="type-body mt-1 text-[#46507a]">
            Organise your lecture PDFs by course and track upcoming exam dates.
          </p>
        </div>

        <button type="button" onClick={openCreate} className="btn-primary">
          <Plus className="h-4 w-4" aria-hidden="true" />
          New course
        </button>
      </div>

      {deleteError && (
        <div
          role="alert"
          className="rounded-[12px] border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          {deleteError}
        </div>
      )}

      {courses.length === 0 ? (
        <div className="panel border-dashed border-[#1259cd]/45 py-12 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[12px] bg-[#0a6de4]/15 text-[#070141]">
            <FileText className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="type-h2 mt-4">Upload your first lecture</h2>
          <p className="type-body mx-auto mt-1.5 max-w-md text-[#46507a]">
            Create a course first (with an optional exam date), then upload PDF or
            PowerPoint lecture notes up to 100 MB and 100 pages/slides.
          </p>
          <div className="mt-6 flex justify-center">
            <button type="button" onClick={openCreate} className="btn-primary">
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create your first course
            </button>
          </div>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {courses.map((course) => {
            const colorStyle =
              COURSE_COLOR_STYLES[course.color] ?? COURSE_COLOR_STYLES.indigo;
            const countdown = getExamCountdown(course.exam_date);

            return (
              <article
                key={course.id}
                className="panel flex flex-col justify-between transition hover:border-[#0a6de4]"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={`type-badge inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 ${colorStyle.badge}`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${colorStyle.dot}`}
                        aria-hidden="true"
                      />
                      {countdown.label}
                    </span>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEdit(course)}
                        aria-label={`Edit ${course.title}`}
                        className="flex h-9 w-9 items-center justify-center rounded-[8px] text-[#46507a] hover:bg-[#edf1fb] hover:text-[#070141] focus-visible:outline-2 focus-visible:outline-[#1259cd]"
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingCourse(course)}
                        aria-label={`Delete ${course.title}`}
                        className="flex h-9 w-9 items-center justify-center rounded-[8px] text-[#46507a] hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-red-600"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <h2 className="type-h3 mt-3">
                    <Link
                      href={`/courses/${course.id}`}
                      className="hover:text-[#1259cd] focus-visible:outline-2 focus-visible:outline-[#1259cd]"
                    >
                      {course.title}
                    </Link>
                  </h2>

                  {course.description && (
                    <p className="type-body mt-1.5 line-clamp-2 text-[#46507a]">
                      {course.description}
                    </p>
                  )}

                  {course.exam_date && (
                    <p className="type-badge mt-3 flex items-center gap-1.5 text-[#46507a]">
                      <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                      Exam: {course.exam_date}
                    </p>
                  )}
                </div>

                <div className="mt-5 border-t border-[#e7ecf8] pt-4">
                  <div className="type-badge flex items-center justify-between text-[#46507a]">
                    <span className="inline-flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      {course.documentCount}{" "}
                      {course.documentCount === 1 ? "PDF" : "PDFs"}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                      {course.cardCount}{" "}
                      {course.cardCount === 1 ? "card" : "cards"}
                    </span>
                  </div>

                  <Link
                    href={`/courses/${course.id}`}
                    className="btn-secondary mt-4 w-full justify-between"
                  >
                    <span>Open course &amp; notes</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <CourseFormDialog
        open={formOpen}
        course={editingCourse}
        onClose={() => setFormOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(deletingCourse)}
        title={`Delete "${deletingCourse?.title ?? "course"}"?`}
        description="This permanently removes the course along with all uploaded lecture PDFs, flashcards, quizzes, and study history in it."
        confirmLabel="Delete course"
        destructive
        loading={isDeleting}
        onCancel={() => setDeletingCourse(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
