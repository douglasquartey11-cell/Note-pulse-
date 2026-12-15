"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/env";
import {
  sanitizeRedirectPath,
  signInSchema,
  signUpSchema,
} from "@/lib/auth/validation";

function getAppUrl(): string {
  if (process.env.NEXT_PUBLIC_APP_URL?.trim()) {
    return process.env.NEXT_PUBLIC_APP_URL.trim().replace(/\/$/, "");
  }
  const vercelHost =
    process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() ||
    process.env.VERCEL_URL?.trim();
  if (vercelHost) {
    return `https://${vercelHost.replace(/^https?:\/\//, "").replace(/\/$/, "")}`;
  }
  return "http://localhost:3000";
}

export interface AuthActionState {
  error?: string;
  fieldErrors?: Record<string, string>;
  message?: string;
}

export async function signInAction(
  _prevState: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  if (!isSupabaseConfigured()) {
    return {
      error:
        "Supabase is not configured yet. Copy .env.example to .env.local and add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.",
    };
  }

  const parsed = signInSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    next: formData.get("next") ?? undefined,
  });

  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "form");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return {
      error: "Please correct the highlighted fields.",
      fieldErrors,
    };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) {
    return { error: error.message };
  }

  const target = sanitizeRedirectPath(parsed.data.next, "/dashboard");
  revalidatePath("/", "layout");
  redirect(target);
}

export async function signUpAction(
  _prevState: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  if (!isSupabaseConfigured()) {
    return {
      error:
        "Supabase is not configured yet. Copy .env.example to .env.local and add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.",
    };
  }

  const rawConfirm = formData.get("confirmPassword");
  const parsed = signUpSchema.safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    password: formData.get("password"),
    confirmPassword:
      typeof rawConfirm === "string" ? rawConfirm : undefined,
  });

  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "form");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return {
      error: "Please correct the highlighted fields.",
      fieldErrors,
    };
  }

  const appUrl = getAppUrl();
  const supabase = await createClient();

  // Direct instant sign-up into /dashboard using server-only admin confirmation
  // (also avoids Supabase's strict built-in SMTP confirmation rate limit).
  if (process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    const admin = createAdminClient();
    const { error: createError } = await admin.auth.admin.createUser({
      email: parsed.data.email,
      password: parsed.data.password,
      email_confirm: true,
      user_metadata: {
        full_name: parsed.data.fullName,
      },
    });

    if (createError) {
      const msg = createError.message || "Could not create your account.";
      if (/already\s+(been\s+)?registered|already\s+exists|duplicate/i.test(msg)) {
        return {
          error:
            "An account with this email already exists. Please log in instead.",
        };
      }
      return { error: msg };
    }

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: parsed.data.email,
      password: parsed.data.password,
    });

    if (signInError) {
      return { error: signInError.message };
    }

    revalidatePath("/", "layout");
    redirect("/onboarding");
  }

  // Fallback when SUPABASE_SERVICE_ROLE_KEY is unavailable
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: {
        full_name: parsed.data.fullName,
      },
      emailRedirectTo: `${appUrl}/auth/callback`,
    },
  });

  if (error) {
    return { error: error.message };
  }

  if (data.session) {
    revalidatePath("/", "layout");
    redirect("/onboarding");
  }

  return {
    message:
      "Account created! Check your email inbox to confirm your address, then sign in.",
  };
}

export async function requestPasswordResetAction(
  emailRaw: string
): Promise<{ error?: string; message?: string }> {
  if (!isSupabaseConfigured()) {
    return {
      error: "Supabase is not configured yet.",
    };
  }

  const email = emailRaw.trim();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return {
      error: "Enter your email address above first, then click Forgot Password.",
    };
  }

  const appUrl = getAppUrl();

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${appUrl}/auth/callback`,
  });

  if (error) {
    return { error: error.message };
  }

  return {
    message: `Password reset link sent to ${email}. Check your inbox.`,
  };
}

export async function signOutAction(): Promise<void> {
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    await supabase.auth.signOut();
  }
  revalidatePath("/", "layout");
  redirect("/login");
}
