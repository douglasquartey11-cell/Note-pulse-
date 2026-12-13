import type { Metadata } from "next";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { encodePasskeyUserId } from "@/lib/webauthn/config";
import {
  PasskeyManager,
  type ManagedPasskeyItem,
} from "@/components/auth/passkey-manager";

export const metadata: Metadata = {
  title: "Passkeys & Biometrics",
};

export default async function SecurityPage() {
  const hdrs = await headers();
  const forwardedHost = hdrs.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || hdrs.get("host") || "localhost";
  const rpId = process.env.WEBAUTHN_RP_ID?.trim() || host.split(":")[0] || "localhost";

  let userId = "";
  let userEmail = "";
  let displayName = "Student";
  let credentials: ManagedPasskeyItem[] = [];
  let tableMissing = false;

  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      userId = encodePasskeyUserId(user.id);
      userEmail = user.email ?? "";

      const [{ data: profile }, { data: rows, error }] = await Promise.all([
        supabase
          .from("profiles")
          .select("full_name")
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

      displayName =
        profile?.full_name ||
        (typeof user.user_metadata?.full_name === "string"
          ? user.user_metadata.full_name
          : null) ||
        userEmail.split("@")[0] ||
        "Student";

      if (error) {
        if (error.code === "42P01" || error.message.includes("user_passkeys")) {
          tableMissing = true;
        }
      } else {
        credentials = (rows as ManagedPasskeyItem[] | null) ?? [];
      }
    }
  }

  return (
    <PasskeyManager
      initialRpId={rpId}
      initialUserId={userId}
      userEmail={userEmail}
      initialDisplayName={displayName}
      initialCredentials={credentials}
      tableMissing={tableMissing}
    />
  );
}
