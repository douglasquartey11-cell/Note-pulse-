import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  encodePasskeyUserId,
  getWebAuthnRpConfig,
} from "@/lib/webauthn/config";

export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { rpId } = getWebAuthnRpConfig(request);
  const passkeyUserId = encodePasskeyUserId(user.id);

  const [{ data: profile }, { data: credentials, error }] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name, email")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("user_passkeys")
      .select(
        "id, name, aaguid, credential_device_type, credential_backed_up, transports, registered_at, last_used_at"
      )
      .eq("user_id", user.id)
      .order("registered_at", { ascending: false }),
  ]);

  if (error) {
    if (error.code === "42P01" || error.message.includes("user_passkeys")) {
      return NextResponse.json({
        rpId,
        userId: passkeyUserId,
        email: user.email ?? "",
        displayName: profile?.full_name || user.email?.split("@")[0] || "Student",
        credentials: [],
        tableMissing: true,
      });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    rpId,
    userId: passkeyUserId,
    email: user.email ?? "",
    displayName:
      profile?.full_name ||
      (typeof user.user_metadata?.full_name === "string"
        ? user.user_metadata.full_name
        : null) ||
      user.email?.split("@")[0] ||
      "Student",
    credentials: credentials ?? [],
    tableMissing: false,
  });
}
