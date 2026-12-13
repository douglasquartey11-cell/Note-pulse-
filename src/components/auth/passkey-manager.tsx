"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Fingerprint,
  KeyRound,
  Laptop,
  Loader2,
  Pencil,
  QrCode,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";
import {
  detectPasskeyCapabilities,
  parseCreationOptions,
  serializeCredentialToJSON,
  signalAcceptedPasskeys,
  signalUnknownPasskey,
  signalUpdatedUserDetails,
  type PasskeyCapabilities,
} from "@/lib/webauthn/client";
import { resolvePasskeyProvider } from "@/lib/webauthn/aaguids";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

export interface ManagedPasskeyItem {
  id: string;
  name: string;
  aaguid: string;
  credential_device_type: "singleDevice" | "multiDevice";
  credential_backed_up: boolean;
  transports: string[];
  registered_at: string;
  last_used_at: string | null;
}

interface PasskeyManagerProps {
  initialRpId: string;
  initialUserId: string;
  userEmail: string;
  initialDisplayName: string;
  initialCredentials: ManagedPasskeyItem[];
  tableMissing: boolean;
}

function formatDateLabel(iso: string | null): string {
  if (!iso) return "Never used yet";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Unknown";
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function ProviderBadgeIcon({ aaguid }: { aaguid: string }) {
  const provider = resolvePasskeyProvider(aaguid);
  switch (provider.category) {
    case "apple":
      return <Fingerprint className="h-5 w-5 text-[#0a6de4]" aria-hidden="true" />;
    case "google":
      return <Smartphone className="h-5 w-5 text-[#1259cd]" aria-hidden="true" />;
    case "microsoft":
      return <Laptop className="h-5 w-5 text-[#1259cd]" aria-hidden="true" />;
    case "security-key":
      return <KeyRound className="h-5 w-5 text-[#330067]" aria-hidden="true" />;
    case "password-manager":
      return <ShieldCheck className="h-5 w-5 text-[#0a6de4]" aria-hidden="true" />;
    default:
      return <KeyRound className="h-5 w-5 text-[#1259cd]" aria-hidden="true" />;
  }
}

export function PasskeyManager({
  initialRpId,
  initialUserId,
  userEmail,
  initialDisplayName,
  initialCredentials,
  tableMissing,
}: PasskeyManagerProps) {
  const [rpId, setRpId] = useState(initialRpId);
  const [userId, setUserId] = useState(initialUserId);
  const [credentials, setCredentials] =
    useState<ManagedPasskeyItem[]>(initialCredentials);
  const [capabilities, setCapabilities] = useState<PasskeyCapabilities | null>(
    null
  );
  const [registeringMode, setRegisteringMode] = useState<
    "any" | "biometrics" | "cross_device" | null
  >(null);
  const [nicknameInput, setNicknameInput] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [savingRename, setSavingRename] = useState(false);
  const [deletingCred, setDeletingCred] = useState<ManagedPasskeyItem | null>(
    null
  );
  const [isDeleting, setIsDeleting] = useState(false);

  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [savingProfile, setSavingProfile] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Detect browser WebAuthn capabilities & synchronize accepted credentials via Signal API on load
  useEffect(() => {
    let active = true;
    void (async () => {
      const caps = await detectPasskeyCapabilities();
      if (!active) return;
      setCapabilities(caps);

      if (!tableMissing) {
        await signalAcceptedPasskeys(
          initialRpId,
          initialUserId,
          initialCredentials.map((c) => c.id)
        );
      }
    })();
    return () => {
      active = false;
    };
  }, [initialRpId, initialUserId, initialCredentials, tableMissing]);

  const refreshCredentials = async (syncWithSignalApi = false) => {
    const res = await fetch("/api/auth/passkeys", { cache: "no-store" });
    if (!res.ok) return;
    const json = (await res.json()) as {
      rpId?: string;
      userId?: string;
      credentials?: ManagedPasskeyItem[];
    };
    const nextRpId = json.rpId || rpId;
    const nextUserId = json.userId || userId;
    const nextCreds = json.credentials ?? [];
    setRpId(nextRpId);
    setUserId(nextUserId);
    setCredentials(nextCreds);

    if (syncWithSignalApi) {
      await signalAcceptedPasskeys(
        nextRpId,
        nextUserId,
        nextCreds.map((c) => c.id)
      );
    }
  };

  const handleRegister = async (mode: "any" | "biometrics" | "cross_device") => {
    setError(null);
    setNotice(null);
    setRegisteringMode(mode);

    try {
      const optRes = await fetch("/api/auth/passkeys/register/options", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      const optJson = (await optRes.json()) as {
        options?: Record<string, unknown>;
        error?: string;
      };
      if (!optRes.ok || !optJson.options) {
        setError(
          optJson.error || "Could not start passkey registration."
        );
        return;
      }

      const publicKey = parseCreationOptions(optJson.options);
      let created: Credential | null = null;

      try {
        created = await navigator.credentials.create({ publicKey });
      } catch (err) {
        if (err instanceof DOMException) {
          if (err.name === "InvalidStateError") {
            setError(
              "A passkey for this account is already saved on that device or authenticator."
            );
            return;
          }
          if (err.name === "NotAllowedError" || err.name === "AbortError") {
            return; // User cancelled prompt — safe exit, no Signal unknown call
          }
          if (err.name === "SecurityError") {
            setError(
              "Passkeys require a secure context (HTTPS or http://localhost)."
            );
            return;
          }
        }
        setError("Passkey creation was interrupted. Please try again.");
        return;
      }

      if (!created) return;

      // Segregated server verification try/catch for Signal API cleanup
      const encodedResponse = serializeCredentialToJSON(created);
      const serverRpId = publicKey.rp?.id || rpId;

      try {
        const verifyRes = await fetch("/api/auth/passkeys/register/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            response: encodedResponse,
            nickname: nicknameInput.trim() || undefined,
          }),
        });
        const verifyJson = (await verifyRes.json()) as {
          verified?: boolean;
          credential?: ManagedPasskeyItem;
          error?: string;
        };

        if (!verifyRes.ok) {
          await signalUnknownPasskey(serverRpId, encodedResponse.id);
          setError(
            verifyJson.error || "Could not verify the new passkey."
          );
          return;
        }

        setNicknameInput("");
        setNotice(
          mode === "biometrics"
            ? "Biometric login (Face ID / Fingerprint) added to your account."
            : mode === "cross_device"
              ? "Cross-device passkey added! You can now sign in from this or your linked device."
              : "Passkey added to your account."
        );
        await refreshCredentials(true);
      } catch {
        await signalUnknownPasskey(serverRpId, encodedResponse.id);
        setError("Network error while saving your passkey. Please try again.");
      }
    } finally {
      setRegisteringMode(null);
    }
  };

  const handleSaveRename = async (credentialId: string) => {
    const trimmed = renameDraft.trim();
    if (!trimmed) return;
    setSavingRename(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/auth/passkeys/${encodeURIComponent(credentialId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: trimmed }),
        }
      );
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "Could not rename passkey.");
      }
      setRenamingId(null);
      await refreshCredentials(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rename failed.");
    } finally {
      setSavingRename(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingCred) return;
    setIsDeleting(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/auth/passkeys/${encodeURIComponent(deletingCred.id)}`,
        { method: "DELETE" }
      );
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "Could not remove passkey.");
      }
      setDeletingCred(null);
      setNotice("Passkey removed and synced with your passkey provider.");
      await refreshCredentials(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleUpdateDisplayName = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = displayName.trim();
    if (!trimmed) return;
    setSavingProfile(true);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch("/api/auth/passkeys/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: trimmed }),
      });
      const json = (await res.json()) as {
        rpId?: string;
        userId?: string;
        name?: string;
        displayName?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || "Could not update account name.");
      }

      await signalUpdatedUserDetails({
        rpId: json.rpId || rpId,
        userId: json.userId || userId,
        name: json.name || userEmail,
        displayName: json.displayName || trimmed,
      });

      setNotice("Account name updated and synced with your passkey manager.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Profile update failed.");
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="type-h1">Passkeys &amp; Biometrics</h1>
          <p className="type-body mt-1 text-[#46507a]">
            Sign in passwordlessly with Face ID, Touch ID, Windows Hello, or a
            passkey from your phone or security key.
          </p>
        </div>
      </header>

      {tableMissing && (
        <div
          role="alert"
          className="panel border-[#1259cd]/45 bg-[#0a6de4]/15 text-sm text-[#070141]"
        >
          <p className="font-semibold">One-time Supabase SQL setup required</p>
          <p className="mt-1 text-xs leading-relaxed">
            Run{" "}
            <code className="rounded bg-white/70 px-1.5 py-0.5 font-mono">
              supabase/migrations/0004_passkeys.sql
            </code>{" "}
            in your Supabase SQL Editor to create the{" "}
            <code className="rounded bg-white/70 px-1.5 py-0.5 font-mono">
              user_passkeys
            </code>{" "}
            and{" "}
            <code className="rounded bg-white/70 px-1.5 py-0.5 font-mono">
              webauthn_challenges
            </code>{" "}
            tables, then refresh this page.
          </p>
        </div>
      )}

      {error && (
        <div
          role="alert"
          aria-live="assertive"
          className="flex items-start gap-2.5 rounded-[12px] border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-start gap-2.5 rounded-[12px] border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {/* Register Biometrics or Cross-Device Passkey */}
      <section aria-labelledby="add-passkey-heading" className="panel space-y-5">
        <div>
          <h2 id="add-passkey-heading" className="type-h3">
            Add a biometric or passkey login method
          </h2>
          <p className="type-badge mt-1 !font-normal text-[#46507a]">
            Register Face ID / Touch ID / Windows Hello on this device, or scan
            a QR code to add a passkey from your phone, tablet, or USB security
            key.
          </p>
        </div>

        {capabilities && !capabilities.supported ? (
          <div className="rounded-[10px] border border-dashed border-[#c4d0ee] bg-[#f6f8fc] p-5 text-sm text-[#46507a]">
            This browser does not support WebAuthn passkeys. Try Chrome, Edge,
            Safari, or Firefox on a device with Face ID, Fingerprint, or a
            security key.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="max-w-md">
              <label
                htmlFor="passkey-nickname"
                className="type-nav block text-[#070141]"
              >
                Optional device label
              </label>
              <input
                id="passkey-nickname"
                type="text"
                maxLength={80}
                value={nicknameInput}
                onChange={(e) => setNicknameInput(e.target.value)}
                placeholder="e.g. iPhone Face ID, MacBook Touch ID, Work Laptop"
                className="mt-1.5 block h-11 w-full rounded-[8px] border border-[#c4d0ee] bg-white px-3.5 text-[15px] text-[#070141] placeholder:text-[#6873a1] focus:border-[#1259cd] focus:outline-none focus:ring-2 focus:ring-[#1259cd]/20"
              />
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              {/* Option 1: Platform Biometrics (Face ID / Touch ID / Windows Hello / Fingerprint) */}
              {(!capabilities || capabilities.platformAuthenticator) && (
                <button
                  type="button"
                  disabled={Boolean(registeringMode) || tableMissing}
                  onClick={() => void handleRegister("biometrics")}
                  className="btn-primary !h-auto cursor-pointer flex-col !items-start !gap-1.5 !p-4 text-left"
                >
                  <span className="inline-flex items-center gap-2 font-semibold">
                    {registeringMode === "biometrics" ? (
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Fingerprint className="h-4.5 w-4.5" aria-hidden="true" />
                    )}
                    Face ID / Fingerprint
                  </span>
                  <span className="text-xs font-normal text-white/85">
                    Use biometrics built into this device (Touch ID, Face ID,
                    Windows Hello).
                  </span>
                </button>
              )}

              {/* Option 2: Cross-Device Passkey (Other Phone / Tablet QR / Security Key) */}
              <button
                type="button"
                disabled={Boolean(registeringMode) || tableMissing}
                onClick={() => void handleRegister("cross_device")}
                className="btn-highlight !h-auto cursor-pointer flex-col !items-start !gap-1.5 !p-4 text-left"
              >
                <span className="inline-flex items-center gap-2 font-semibold">
                  {registeringMode === "cross_device" ? (
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <QrCode className="h-4.5 w-4.5" aria-hidden="true" />
                  )}
                  Passkey from another device
                </span>
                <span className="text-xs font-normal text-white/90">
                  Pair an iPhone, Android phone, tablet via QR code, or a USB
                  security key.
                </span>
              </button>

              {/* Option 3: Any Passkey Provider (unrestricted attachment) */}
              <button
                type="button"
                disabled={Boolean(registeringMode) || tableMissing}
                onClick={() => void handleRegister("any")}
                className="btn-secondary !h-auto cursor-pointer flex-col !items-start !gap-1.5 !p-4 text-left"
              >
                <span className="inline-flex items-center gap-2 font-semibold text-[#070141]">
                  {registeringMode === "any" ? (
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <KeyRound
                      className="h-4.5 w-4.5 text-[#0a6de4]"
                      aria-hidden="true"
                    />
                  )}
                  Any passkey provider
                </span>
                <span className="text-xs font-normal text-[#46507a]">
                  Let your browser choose between this device, password
                  managers, or another device.
                </span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Registered Passkeys List */}
      <section aria-labelledby="saved-passkeys-heading" className="panel space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 id="saved-passkeys-heading" className="type-h3">
              Registered passkeys ({credentials.length})
            </h2>
            <p className="type-badge mt-1 !font-normal text-[#46507a]">
              Rename or revoke access for any device at any time.
            </p>
          </div>
        </div>

        {credentials.length === 0 ? (
          <div className="rounded-[12px] border border-dashed border-[#c4d0ee] bg-[#f6f8fc] px-5 py-10 text-center">
            <Fingerprint
              className="mx-auto h-8 w-8 text-[#46507a]"
              aria-hidden="true"
            />
            <p className="type-nav mt-2.5 text-[#070141]">
              No passkeys registered yet
            </p>
            <p className="type-badge mt-1 !font-normal text-[#46507a]">
              Add Face ID, Fingerprint, or a phone passkey above to sign in
              faster without typing your password.
            </p>
          </div>
        ) : (
          <ul className="space-y-3">
            {credentials.map((cred) => {
              const isEditing = renamingId === cred.id;
              return (
                <li
                  key={cred.id}
                  className="glass-inset flex flex-col justify-between gap-3 rounded-[12px] p-4 sm:flex-row sm:items-center"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-[#0a6de4]/15">
                      <ProviderBadgeIcon aaguid={cred.aaguid} />
                    </span>

                    <div className="min-w-0 flex-1">
                      {isEditing ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <label
                            htmlFor={`rename-${cred.id}`}
                            className="sr-only"
                          >
                            Passkey name
                          </label>
                          <input
                            id={`rename-${cred.id}`}
                            type="text"
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            maxLength={80}
                            className="h-9 rounded-[8px] border border-[#c4d0ee] bg-white px-2.5 text-sm text-[#070141] focus:border-[#0a6de4] focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={savingRename}
                            onClick={() => void handleSaveRename(cred.id)}
                            className="type-badge inline-flex h-9 cursor-pointer items-center gap-1 rounded-[8px] bg-[#0a6de4] px-3 text-white hover:bg-[#1259cd]"
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingId(null)}
                            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-[8px] border border-[#c4d0ee] text-[#46507a] hover:text-[#070141]"
                            aria-label="Cancel rename"
                          >
                            <X className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      ) : (
                        <p className="type-nav truncate font-semibold text-[#070141]">
                          {cred.name}
                        </p>
                      )}

                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <span className="type-badge rounded-full bg-[#1259cd]/12 px-2.5 py-0.5 text-[#070141]">
                          {cred.credential_device_type === "multiDevice" ||
                          cred.credential_backed_up
                            ? "Synced passkey"
                            : "Device-bound"}
                        </span>
                        <span className="type-badge !font-normal text-[#46507a]">
                          Added {formatDateLabel(cred.registered_at)}
                        </span>
                        <span className="type-badge !font-normal text-[#46507a]">
                          · Last used: {formatDateLabel(cred.last_used_at)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {!isEditing && (
                    <div className="flex shrink-0 items-center gap-1.5 self-end sm:self-center">
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(cred.id);
                          setRenameDraft(cred.name);
                        }}
                        aria-label={`Rename ${cred.name}`}
                        className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-[8px] text-[#46507a] hover:bg-white hover:text-[#070141] focus-visible:outline-2 focus-visible:outline-[#0a6de4]"
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingCred(cred)}
                        aria-label={`Delete ${cred.name}`}
                        className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-[8px] text-[#46507a] hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-red-600"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Account Display Name Sync (Signal API signalCurrentUserDetails) */}
      <section aria-labelledby="account-sync-heading" className="panel space-y-4">
        <div>
          <h2 id="account-sync-heading" className="type-h3 flex items-center gap-2">
            <UserCheck className="h-5 w-5 text-[#1259cd]" aria-hidden="true" />
            Account display name
          </h2>
          <p className="type-badge mt-1 !font-normal text-[#46507a]">
            Updating your name here also keeps your saved passkeys up to date in
            supported password managers.
          </p>
        </div>

        <form
          onSubmit={(e) => void handleUpdateDisplayName(e)}
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
        >
          <div className="flex-1 sm:max-w-sm">
            <label
              htmlFor="account-display-name"
              className="type-nav block text-[#070141]"
            >
              Full name
            </label>
            <input
              id="account-display-name"
              type="text"
              required
              maxLength={80}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="mt-1.5 block h-11 w-full rounded-[8px] border border-[#c4d0ee] bg-white px-3.5 text-[15px] text-[#070141] focus:border-[#1259cd] focus:outline-none focus:ring-2 focus:ring-[#1259cd]/20"
            />
          </div>
          <button
            type="submit"
            disabled={savingProfile || !displayName.trim()}
            className="btn-secondary cursor-pointer"
          >
            {savingProfile && (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            )}
            Save &amp; sync name
          </button>
        </form>
      </section>

      <ConfirmDialog
        open={Boolean(deletingCred)}
        title={`Remove "${deletingCred?.name ?? "passkey"}"?`}
        description="You will no longer be able to sign in with this passkey unless you register it again. Your password login will still work."
        confirmLabel="Remove passkey"
        destructive
        loading={isDeleting}
        onCancel={() => setDeletingCred(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
