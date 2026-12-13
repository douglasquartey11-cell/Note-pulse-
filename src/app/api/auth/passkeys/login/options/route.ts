import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { generateAuthenticationOptions } from "@simplewebauthn/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/env";
import {
  getWebAuthnRpConfig,
  WEBAUTHN_CHALLENGE_COOKIE,
  WEBAUTHN_CHALLENGE_TTL_MS,
} from "@/lib/webauthn/config";

export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: "Supabase is not configured yet." },
      { status: 503 }
    );
  }

  const { rpId } = getWebAuthnRpConfig(request);
  const expectedUserVerification = "preferred";

  // Discoverable credentials (allowCredentials: []) let the user authenticate via
  // Face ID, Touch ID, Windows Hello, OR a passkey from another device via QR code.
  const options = await generateAuthenticationOptions({
    rpID: rpId,
    allowCredentials: [],
    userVerification: expectedUserVerification,
  });

  const admin = createAdminClient();
  const expiresAt = new Date(
    Date.now() + WEBAUTHN_CHALLENGE_TTL_MS
  ).toISOString();

  const { data: challengeRow, error: chError } = await admin
    .from("webauthn_challenges")
    .insert({
      user_id: null,
      challenge: options.challenge,
      challenge_type: "authentication",
      expected_user_verification: expectedUserVerification,
      expires_at: expiresAt,
    })
    .select("id")
    .single();

  if (chError || !challengeRow) {
    if (
      chError?.code === "42P01" ||
      chError?.message?.includes("webauthn_challenges")
    ) {
      return NextResponse.json(
        {
          error:
            "Passkeys are not enabled in Supabase yet. Run supabase/migrations/0004_passkeys.sql in your SQL Editor.",
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: chError?.message || "Could not create login challenge." },
      { status: 500 }
    );
  }

  const cookieStore = await cookies();
  cookieStore.set(WEBAUTHN_CHALLENGE_COOKIE, challengeRow.id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(WEBAUTHN_CHALLENGE_TTL_MS / 1000),
  });

  return NextResponse.json({ options });
}
