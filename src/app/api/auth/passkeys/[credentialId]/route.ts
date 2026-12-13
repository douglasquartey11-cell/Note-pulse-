import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { isValidBase64Url } from "@/lib/webauthn/config";

const renameSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter a name for this passkey.")
    .max(80, "Name must be 80 characters or fewer."),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ credentialId: string }> }
) {
  const { credentialId } = await context.params;
  const decodedId = decodeURIComponent(credentialId);
  if (!isValidBase64Url(decodedId)) {
    return NextResponse.json({ error: "Invalid credential ID." }, { status: 400 });
  }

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

  const parsed = renameSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid name." },
      { status: 400 }
    );
  }

  const { data: updated, error } = await supabase
    .from("user_passkeys")
    .update({ name: parsed.data.name })
    .eq("id", decodedId)
    .eq("user_id", user.id)
    .select(
      "id, name, aaguid, credential_device_type, credential_backed_up, transports, registered_at, last_used_at"
    )
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!updated) {
    return NextResponse.json({ error: "Passkey not found." }, { status: 404 });
  }

  return NextResponse.json({ credential: updated });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ credentialId: string }> }
) {
  const { credentialId } = await context.params;
  const decodedId = decodeURIComponent(credentialId);
  if (!isValidBase64Url(decodedId)) {
    return NextResponse.json({ error: "Invalid credential ID." }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { error } = await supabase
    .from("user_passkeys")
    .delete()
    .eq("id", decodedId)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ deleted: true });
}
