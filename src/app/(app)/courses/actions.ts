"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  createCourseSchema,
  updateCourseSchema,
} from "@/lib/courses/validation";

export interface CourseActionState {
  error?: string;
  fieldErrors?: Record<string, string>;
  success?: boolean;
  courseId?: string;
}

export async function createCourseAction(
  _prevState: CourseActionState,
  formData: FormData
): Promise<CourseActionState> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "You must be signed in to create a course." };
  }

  const parsed = createCourseSchema.safeParse({
    title: formData.get("title"),
    description: formData.get("description") ?? undefined,
    examDate: formData.get("examDate") ?? undefined,
    color: formData.get("color") || "indigo",
  });

  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "form");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { error: "Please fix the highlighted fields.", fieldErrors };
  }

  const { data, error } = await supabase
    .from("courses")
    .insert({
      user_id: user.id,
      title: parsed.data.title,
      description: parsed.data.description,
      exam_date: parsed.data.examDate,
      color: parsed.data.color,
    })
    .select("id")
    .single();

  if (error) {
    return { error: error.message };
  }

  revalidatePath("/courses");
  revalidatePath("/dashboard");
  return { success: true, courseId: data.id };
}

export async function updateCourseAction(
  _prevState: CourseActionState,
  formData: FormData
): Promise<CourseActionState> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "You must be signed in to update a course." };
  }

  const parsed = updateCourseSchema.safeParse({
    id: formData.get("id"),
    title: formData.get("title"),
    description: formData.get("description") ?? undefined,
    examDate: formData.get("examDate") ?? undefined,
    color: formData.get("color") || "indigo",
  });

  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "form");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { error: "Please fix the highlighted fields.", fieldErrors };
  }

  const { error } = await supabase
    .from("courses")
    .update({
      title: parsed.data.title,
      description: parsed.data.description,
      exam_date: parsed.data.examDate,
      color: parsed.data.color,
    })
    .eq("id", parsed.data.id)
    .eq("user_id", user.id);

  if (error) {
    return { error: error.message };
  }

  revalidatePath("/courses");
  revalidatePath(`/courses/${parsed.data.id}`);
  revalidatePath("/dashboard");
  return { success: true, courseId: parsed.data.id };
}

export async function deleteCourseAction(
  courseId: string,
  redirectAfter = false
): Promise<{ error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "You must be signed in to delete a course." };
  }

  // Clean up stored PDFs for this course before cascading DB delete
  const { data: docs } = await supabase
    .from("documents")
    .select("storage_path")
    .eq("course_id", courseId)
    .eq("user_id", user.id);

  if (docs && docs.length > 0) {
    const paths = docs.map((d) => d.storage_path).filter(Boolean);
    if (paths.length > 0) {
      await supabase.storage.from("lecture-pdfs").remove(paths);
    }
  }

  const { error } = await supabase
    .from("courses")
    .delete()
    .eq("id", courseId)
    .eq("user_id", user.id);

  if (error) {
    return { error: error.message };
  }

  revalidatePath("/courses");
  revalidatePath("/dashboard");

  if (redirectAfter) {
    redirect("/courses");
  }

  return {};
}
