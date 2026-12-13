import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { schedulePreferencesSchema } from "@/lib/schedule/builder";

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

  const parsed = schedulePreferencesSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid preferences." },
      { status: 400 }
    );
  }

  const { error } = await supabase
    .from("profiles")
    .upsert(
      {
        id: user.id,
        email: user.email,
        weekly_availability_minutes: parsed.data.weeklyAvailabilityMinutes,
        daily_new_card_limit: parsed.data.dailyNewCardLimit,
      },
      { onConflict: "id" }
    );

  if (error) {
    return NextResponse.json(
      { error: "Failed to save study availability preferences." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    weeklyAvailabilityMinutes: parsed.data.weeklyAvailabilityMinutes,
    dailyNewCardLimit: parsed.data.dailyNewCardLimit,
  });
}
