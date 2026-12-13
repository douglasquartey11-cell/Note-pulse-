import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  verifyAuthenticationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
} from "@simplewebauthn/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sanitizeRedirectPath } from "@/lib/auth/validation";
import {
  getWebAuthnRpConfig,
  WEBAUTHN_CHALLENGE_COOKIE,
} from "@/lib/webauthn/config";

export async function POST(request: Request) {
  const cookieStore = await cookies();
  const challengeId = cookieStore.get(WEBAUTHN_CHALLENGE_COOKIE)?.value;
  if (!challengeId) {
    return NextResponse.json(
      { error: "Passkey login challenge expired. Please try again." },
      { status: 400 }
    );
  }

  let body: { response?: AuthenticationResponseJSON; next?: string };
  try {
    body = (await request.json()) as {
      response?: AuthenticationResponseJSON;
      next?: string;
    };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!body.response?.id) {
    return NextResponse.json(
      { error: "Missing passkey authentication response." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: challengeRow } = await admin
    .from("webauthn_challenges")
    .select("*")
    .eq("id", challengeId)
    .eq("challenge_type", "authentication")
    .maybeSingle();

  // Single-use: consume challenge immediately
  await admin.from("webauthn_challenges").delete().eq("id", challengeId);
  cookieStore.delete(WEBAUTHN_CHALLENGE_COOKIE);

  if (
    !challengeRow ||
    new Date(challengeRow.expires_at).getTime() < Date.now()
  ) {
    return NextResponse.json(
      { error: "Passkey login challenge expired. Please try again." },
      { status: 400 }
    );
  }

  // Look up registered passkey by Base64URL credential ID
  const { data: passkey, error: pkError } = await admin
    .from("user_passkeys")
    .select("*")
    .eq("id", body.response.id)
    .maybeSingle();

  if (pkError) {
    return NextResponse.json({ error: pkError.message }, { status: 500 });
  }

  // Explicitly return HTTP 404 when credential is unknown so client can invoke Signal API
  if (!passkey) {
    return NextResponse.json(
      {
        error:
          "This passkey is not linked to any NotePulse account. Sign in with your password and add a passkey in Passkeys & Biometrics.",
      },
      { status: 404 }
    );
  }

  const { rpId, expectedOrigin } = getWebAuthnRpConfig(request);
  const requireUV = challengeRow.expected_user_verification === "required";

  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response: body.response,
      expectedChallenge: challengeRow.challenge,
      expectedOrigin,
      expectedRPID: rpId,
      requireUserVerification: requireUV,
      credential: {
        id: passkey.id as string,
        publicKey: new Uint8Array(
          Buffer.from(passkey.credential_public_key as string, "base64url")
        ),
        counter: Number(passkey.counter ?? 0),
        transports: Array.isArray(passkey.transports)
          ? (passkey.transports as AuthenticatorTransport[])
          : undefined,
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? `Passkey sign-in failed: ${err.message}`
            : "Passkey sign-in verification failed.",
      },
      { status: 401 }
    );
  }

  if (!verification.verified) {
    return NextResponse.json(
      { error: "Passkey signature verification failed." },
      { status: 401 }
    );
  }

  // Persist updated signature counter & last_used_at timestamp
  await admin
    .from("user_passkeys")
    .update({
      counter: verification.authenticationInfo.newCounter,
      last_used_at: new Date().toISOString(),
    })
    .eq("id", passkey.id);

  // Establish a genuine Supabase Auth session for the verified user
  const { data: userRes, error: userErr } =
    await admin.auth.admin.getUserById(passkey.user_id as string);

  if (userErr || !userRes.user?.email) {
    return NextResponse.json(
      { error: "Associated user account could not be found." },
      { status: 404 }
    );
  }

  const { data: linkData, error: linkErr } =
    await admin.auth.admin.generateLink({
      type: "magiclink",
      email: userRes.user.email,
    });

  const tokenHash = linkData?.properties?.hashed_token;
  if (linkErr || !tokenHash) {
    return NextResponse.json(
      { error: "Could not establish an authenticated session." },
      { status: 500 }
    );
  }

  const supabase = await createClient();
  const { error: otpErr } = await supabase.auth.verifyOtp({
    token_hash: tokenHash,
    type: "magiclink",
  });

  if (otpErr) {
    return NextResponse.json(
      { error: `Session creation failed: ${otpErr.message}` },
      { status: 500 }
    );
  }

  return NextResponse.json({
    verified: true,
    redirectTo: sanitizeRedirectPath(body.next, "/dashboard"),
  });
}
