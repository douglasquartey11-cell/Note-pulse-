import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import {
  generateRegistrationOptions,
  type AuthenticatorTransport,
} from "@simplewebauthn/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  encodePasskeyUserId,
  getWebAuthnRpConfig,
  WEBAUTHN_CHALLENGE_COOKIE,
  WEBAUTHN_CHALLENGE_TTL_MS,
} from "@/lib/webauthn/config";

const bodySchema = z
  .object({
    mode: z.enum(["any", "biometrics", "cross_device"]).optional().default("any"),
  })
  .optional()
  .default({ mode: "any" });

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !user.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let parsedMode: "any" | "biometrics" | "cross_device" = "any";
  try {
    const raw: unknown = await request.json().catch(() => ({}));
    const parsed = bodySchema.safeParse(raw);
    if (parsed.success) parsedMode = parsed.data.mode;
  } catch {
    // Default to "any"
  }

  const { rpId, rpName } = getWebAuthnRpConfig(request);
  const admin = createAdminClient();

  const [{ data: profile }, { data: existingPasskeys, error: pkError }] =
    await Promise.all([
      supabase
        .from("profiles")
        .select("full_name")
        .eq("id", user.id)
        .maybeSingle(),
      admin
        .from("user_passkeys")
        .select("id, transports")
        .eq("user_id", user.id),
    ]);

  if (pkError) {
    if (pkError.code === "42P01" || pkError.message.includes("user_passkeys")) {
      return NextResponse.json(
        {
          error:
            "Passkeys database table is not set up yet. Run supabase/migrations/0004_passkeys.sql in Supabase SQL Editor first.",
        },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: pkError.message }, { status: 500 });
  }

  const displayName =
    profile?.full_name ||
    (typeof user.user_metadata?.full_name === "string"
      ? user.user_metadata.full_name
      : null) ||
    user.email.split("@")[0] ||
    "Student";

  const expectedUserVerification =
    parsedMode === "biometrics" ? "required" : "preferred";

  const authenticatorSelection: {
    residentKey: "required";
    requireResidentKey: boolean;
    userVerification: "required" | "preferred";
    authenticatorAttachment?: "platform" | "cross-platform";
  } = {
    residentKey: "required",
    requireResidentKey: true,
    userVerification: expectedUserVerification,
  };

  if (parsedMode === "biometrics") {
    authenticatorSelection.authenticatorAttachment = "platform";
  } else if (parsedMode === "cross_device") {
    authenticatorSelection.authenticatorAttachment = "cross-platform";
  }

  const options = await generateRegistrationOptions({
    rpName,
    rpID: rpId,
    userID: new Uint8Array(Buffer.from(user.id, "utf8")),
    userName: user.email,
    userDisplayName: displayName,
    attestationType: "none",
    excludeCredentials: (existingPasskeys ?? []).map((cred) => ({
      id: cred.id as string,
      transports: Array.isArray(cred.transports)
        ? (cred.transports as AuthenticatorTransport[])
        : undefined,
    })),
    authenticatorSelection,
  });

  // Ensure user.id in options is valid unpadded Base64URL matching encodePasskeyUserId
  options.user.id = encodePasskeyUserId(user.id);

  const expiresAt = new Date(Date.now() + WEBAUTHN_CHALLENGE_TTL_MS).toISOString();
  const { data: challengeRow, error: chError } = await admin
    .from("webauthn_challenges")
    .insert({
      user_id: user.id,
      challenge: options.challenge,
      challenge_type: "registration",
      expected_user_verification: expectedUserVerification,
      expires_at: expiresAt,
    })
    .select("id")
    .single();

  if (chError || !challengeRow) {
    return NextResponse.json(
      {
        error:
          chError?.message ||
          "Could not initialize passkey challenge. Ensure supabase/migrations/0004_passkeys.sql has been run.",
      },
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
