import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { computeStudyStreak } from "@/lib/dashboard/analytics";
import {
  buildSmartNotifications,
  DEFAULT_NOTIFICATION_PREFERENCES,
} from "@/lib/progress/analytics";
import type { NotificationPreferences } from "@/types/database";

const updatePrefsSchema = z.object({
  due_cards: z.boolean(),
  exam_reminders: z.boolean(),
  streak_reminders: z.boolean(),
  progress_updates: z.boolean(),
});

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const todayUtc = nowIso.slice(0, 10);
  const thirtyDaysAgoIso = new Date(
    now.getTime() - 30 * 86_400_000
  ).toISOString();

  const [coursesRes, dueRes, reviewsRes, attemptsRes, profileRes] =
    await Promise.all([
      supabase
        .from("courses")
        .select("id, title, exam_date")
        .eq("user_id", user.id),
      supabase
        .from("flashcards")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .lte("due_at", nowIso),
      supabase
        .from("review_logs")
        .select("reviewed_at")
        .eq("user_id", user.id)
        .gte("reviewed_at", thirtyDaysAgoIso)
        .limit(500),
      supabase
        .from("quiz_attempts")
        .select("course_id, score, total_questions, completed_at")
        .eq("user_id", user.id)
        .order("completed_at", { ascending: false })
        .limit(20),
      supabase
        .from("profiles")
        .select("notification_preferences")
        .eq("id", user.id)
        .maybeSingle(),
    ]);

  let preferences: NotificationPreferences = DEFAULT_NOTIFICATION_PREFERENCES;
  if (
    !profileRes.error &&
    profileRes.data &&
    typeof (profileRes.data as { notification_preferences?: unknown })
      .notification_preferences === "object" &&
    (profileRes.data as { notification_preferences?: unknown })
      .notification_preferences !== null
  ) {
    preferences = {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      ...(profileRes.data as {
        notification_preferences: Partial<NotificationPreferences>;
      }).notification_preferences,
    };
  }

  const reviewDates = (
    (reviewsRes.data as Array<{ reviewed_at: string }> | null) ?? []
  ).map((r) => r.reviewed_at);
  const attemptRows =
    (attemptsRes.data as Array<{
      course_id: string;
      score: number;
      total_questions: number;
      completed_at: string;
    }> | null) ?? [];

  const allTimestamps = [
    ...reviewDates,
    ...attemptRows.map((a) => a.completed_at),
  ];
  const currentStreak = computeStudyStreak(allTimestamps, now);
  const studiedToday = allTimestamps.some((ts) => ts.startsWith(todayUtc));

  const notifications = buildSmartNotifications({
    dueCardsCount: dueRes.count ?? 0,
    studiedToday,
    currentStreak,
    courses:
      (coursesRes.data as Array<{
        id: string;
        title: string;
        exam_date: string | null;
      }> | null) ?? [],
    recentQuizAttempts: attemptRows,
    preferences,
    now,
  });

  return NextResponse.json({
    notifications,
    preferences,
  });
}

export async function PATCH(request: Request) {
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

  const parsed = updatePrefsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid notification preferences." },
      { status: 400 }
    );
  }

  const { error } = await supabase
    .from("profiles")
    .update({ notification_preferences: parsed.data })
    .eq("id", user.id);

  if (error) {
    // Gracefully tolerate missing column before migration 0006 is applied
    if (error.code === "42703" || error.message.includes("notification_preferences")) {
      return NextResponse.json({ preferences: parsed.data, persisted: false });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ preferences: parsed.data, persisted: true });
}
