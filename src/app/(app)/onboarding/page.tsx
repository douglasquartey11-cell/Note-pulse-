import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { OnboardingWizard } from "@/components/onboarding/onboarding-wizard";
import type { StudyLevel } from "@/types/database";

export const metadata: Metadata = {
  title: "Personalize Your Study Plan",
};

export default async function OnboardingPage() {
  let initialLevel: StudyLevel | null = "university";
  let initialSubjects: string[] = [];
  let initialDailyMinutes = 60;

  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("weekly_availability_minutes, study_level, subjects, daily_study_minutes")
        .eq("id", user.id)
        .maybeSingle();

      if (profile) {
        if (
          profile.study_level === "university" ||
          profile.study_level === "high_school" ||
          profile.study_level === "self_learning"
        ) {
          initialLevel = profile.study_level;
        }
        if (Array.isArray(profile.subjects)) {
          initialSubjects = profile.subjects;
        }
        if (typeof profile.daily_study_minutes === "number") {
          initialDailyMinutes = profile.daily_study_minutes;
        } else if (
          profile.weekly_availability_minutes &&
          typeof profile.weekly_availability_minutes === "object"
        ) {
          const mon = (profile.weekly_availability_minutes as Record<string, number>).mon;
          if (typeof mon === "number" && mon >= 15) {
            initialDailyMinutes = mon;
          }
        }
      }
    }
  }

  return (
    <OnboardingWizard
      initialLevel={initialLevel}
      initialSubjects={initialSubjects}
      initialDailyMinutes={initialDailyMinutes}
    />
  );
}
