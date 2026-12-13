import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import {
  encodePasskeyUserId,
  getWebAuthnRpConfig,
} from "@/lib/webauthn/config";

const updateProfileSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, "Enter your display name.")
    .max(80, "Display name must be 80 characters or fewer."),
});

export async function PUT(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !user.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = updateProfileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid profile data." },
      { status: 400 }
    );
  }

  const { error } = await supabase
    .from("profiles")
    .update({ full_name: parsed.data.displayName })
    .eq("id", user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const { rpId } = getWebAuthnRpConfig(request);
  return NextResponse.json({
    rpId,
    userId: encodePasskeyUserId(user.id),
    name: user.email,
    displayName: parsed.data.displayName,
  });
}
