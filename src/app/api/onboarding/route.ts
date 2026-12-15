import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const onboardingSchema = z.object({
  studyLevel: z.enum(["university", "high_school", "self_learning"]),
  subjects: z.array(z.string().trim().min(1).max(60)).max(12).default([]),
  dailyMinutes: z.number().int().min(15).max(360),
  exams: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(120),
        examDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable()
          .optional(),
      })
    )
    .max(8)
    .default([]),
});

const COURSE_COLORS = ["indigo", "sky", "violet", "emerald", "amber", "rose"] as const;

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = onboardingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid onboarding data." },
      { status: 400 }
    );
  }

  const { studyLevel, subjects, dailyMinutes, exams } = parsed.data;
  const weeklyAvailability = {
    mon: dailyMinutes,
    tue: dailyMinutes,
    wed: dailyMinutes,
    thu: dailyMinutes,
    fri: dailyMinutes,
    sat: Math.min(360, Math.round(dailyMinutes * 1.2)),
    sun: Math.min(360, Math.round(dailyMinutes * 1.2)),
  };

  // 1. Update core weekly_availability_minutes (always exists in migration 0001)
  await supabase
    .from("profiles")
    .update({ weekly_availability_minutes: weeklyAvailability })
    .eq("id", user.id);

  // 2. Persist extended onboarding columns if migration 0006 has been applied
  await supabase
    .from("profiles")
    .update({
      study_level: studyLevel,
      subjects,
      daily_study_minutes: dailyMinutes,
      onboarding_completed_at: new Date().toISOString(),
    })
    .eq("id", user.id);

  // 3. Create any initial courses / exam dates that don't already exist
  const { data: existingCourses } = await supabase
    .from("courses")
    .select("title")
    .eq("user_id", user.id);

  const existingNames = new Set(
    (existingCourses ?? []).map((c) => c.title.trim().toLowerCase())
  );

  const coursesToInsert: Array<{
    user_id: string;
    title: string;
    exam_date: string | null;
    color: (typeof COURSE_COLORS)[number];
  }> = [];

  for (const exam of exams) {
    const key = exam.title.toLowerCase();
    if (existingNames.has(key)) continue;
    existingNames.add(key);
    coursesToInsert.push({
      user_id: user.id,
      title: exam.title,
      exam_date: exam.examDate || null,
      color: COURSE_COLORS[coursesToInsert.length % COURSE_COLORS.length],
    });
  }

  // If user selected subjects but didn't enter explicit exam rows, create starter courses for up to 3 subjects
  if (coursesToInsert.length === 0 && existingNames.size === 0 && subjects.length > 0) {
    for (const subj of subjects.slice(0, 3)) {
      const key = subj.toLowerCase();
      if (existingNames.has(key)) continue;
      existingNames.add(key);
      coursesToInsert.push({
        user_id: user.id,
        title: subj,
        exam_date: null,
        color: COURSE_COLORS[coursesToInsert.length % COURSE_COLORS.length],
      });
    }
  }

  if (coursesToInsert.length > 0) {
    await supabase.from("courses").insert(coursesToInsert);
  }

  return NextResponse.json({
    ok: true,
    createdCourses: coursesToInsert.length,
  });
}
