import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  verifyRegistrationResponse,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  encodePasskeyUserId,
  getWebAuthnRpConfig,
  WEBAUTHN_CHALLENGE_COOKIE,
} from "@/lib/webauthn/config";
import { resolvePasskeyProvider, ZERO_AAGUID } from "@/lib/webauthn/aaguids";

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const cookieStore = await cookies();
  const challengeId = cookieStore.get(WEBAUTHN_CHALLENGE_COOKIE)?.value;
  if (!challengeId) {
    return NextResponse.json(
      { error: "Passkey registration session expired. Please try again." },
      { status: 400 }
    );
  }

  let body: { response?: RegistrationResponseJSON; nickname?: string };
  try {
    body = (await request.json()) as {
      response?: RegistrationResponseJSON;
      nickname?: string;
    };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!body.response?.id) {
    return NextResponse.json(
      { error: "Missing passkey registration response." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: challengeRow } = await admin
    .from("webauthn_challenges")
    .select("*")
    .eq("id", challengeId)
    .eq("user_id", user.id)
    .eq("challenge_type", "registration")
    .maybeSingle();

  // Single-use: always delete challenge and clear cookie immediately
  await admin.from("webauthn_challenges").delete().eq("id", challengeId);
  cookieStore.delete(WEBAUTHN_CHALLENGE_COOKIE);

  if (
    !challengeRow ||
    new Date(challengeRow.expires_at).getTime() < Date.now()
  ) {
    return NextResponse.json(
      { error: "Passkey registration challenge expired. Please try again." },
      { status: 400 }
    );
  }

  const { rpId, expectedOrigin } = getWebAuthnRpConfig(request);
  const requireUV = challengeRow.expected_user_verification === "required";

  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response: body.response,
      expectedChallenge: challengeRow.challenge,
      expectedOrigin,
      expectedRPID: rpId,
      requireUserVerification: requireUV,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? `Passkey verification failed: ${err.message}`
            : "Passkey verification failed.",
      },
      { status: 400 }
    );
  }

  if (!verification.verified || !verification.registrationInfo) {
    return NextResponse.json(
      { error: "Passkey could not be verified." },
      { status: 400 }
    );
  }

  const {
    credential,
    credentialType,
    credentialDeviceType,
    credentialBackedUp,
    aaguid,
  } = verification.registrationInfo;

  const userAgent = request.headers.get("user-agent");
  const provider = resolvePasskeyProvider(aaguid, userAgent);
  const customNickname =
    typeof body.nickname === "string" && body.nickname.trim().length > 0
      ? body.nickname.trim().slice(0, 80)
      : null;

  const passkeyUserId = encodePasskeyUserId(user.id);
  const publicKeyBase64Url = Buffer.from(credential.publicKey).toString(
    "base64url"
  );
  const transports = Array.isArray(credential.transports)
    ? credential.transports
    : Array.isArray(body.response.response?.transports)
      ? body.response.response.transports
      : [];

  const { data: inserted, error: insertError } = await admin
    .from("user_passkeys")
    .insert({
      id: credential.id,
      user_id: user.id,
      passkey_user_id: passkeyUserId,
      credential_public_key: publicKeyBase64Url,
      credential_type: credentialType,
      credential_device_type: credentialDeviceType,
      credential_backed_up: credentialBackedUp,
      aaguid: aaguid || ZERO_AAGUID,
      name: customNickname || provider.name,
      transports,
      counter: credential.counter,
    })
    .select("*")
    .single();

  if (insertError) {
    if (insertError.code === "23505") {
      return NextResponse.json(
        { error: "This passkey is already registered." },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: `Could not save passkey: ${insertError.message}` },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      verified: true,
      rpId,
      userId: passkeyUserId,
      credential: inserted,
    },
    { status: 201 }
  );
}
