"use client";

import "webauthn-polyfills";

export interface PasskeyCapabilities {
  supported: boolean;
  platformAuthenticator: boolean;
  conditionalGet: boolean;
  hybridTransport: boolean;
}

interface PublicKeyCredentialExtended {
  getClientCapabilities?: () => Promise<Record<string, boolean | undefined>>;
  parseCreationOptionsFromJSON?: (
    options: Record<string, unknown>
  ) => PublicKeyCredentialCreationOptions;
  parseRequestOptionsFromJSON?: (
    options: Record<string, unknown>
  ) => PublicKeyCredentialRequestOptions;
  signalUnknownCredential?: (options: {
    rpId: string;
    credentialId: string;
  }) => Promise<void>;
  signalAllAcceptedCredentials?: (options: {
    rpId: string;
    userId: string;
    allAcceptedCredentialIds: string[];
  }) => Promise<void>;
  signalCurrentUserDetails?: (options: {
    rpId: string;
    userId: string;
    name: string;
    displayName: string;
  }) => Promise<void>;
}

function getPkc(): PublicKeyCredentialExtended | null {
  if (typeof window === "undefined" || !("PublicKeyCredential" in window)) {
    return null;
  }
  return window.PublicKeyCredential as unknown as PublicKeyCredentialExtended;
}

export function isValidBase64Url(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length % 4 !== 1 &&
    /^[A-Za-z0-9_-]+$/.test(value)
  );
}

/**
 * Feature-detects WebAuthn passkey, biometric platform authenticator,
 * hybrid cross-device QR transport, and Conditional UI autofill capabilities.
 */
export async function detectPasskeyCapabilities(): Promise<PasskeyCapabilities> {
  const pkc = getPkc();
  if (!pkc || typeof navigator === "undefined" || !navigator.credentials) {
    return {
      supported: false,
      platformAuthenticator: false,
      conditionalGet: false,
      hybridTransport: false,
    };
  }

  try {
    if (typeof pkc.getClientCapabilities === "function") {
      const caps = await pkc.getClientCapabilities();
      return {
        supported: true,
        platformAuthenticator: Boolean(
          caps.passkeyPlatformAuthenticator ?? caps.userVerifyingPlatformAuthenticator
        ),
        conditionalGet: Boolean(caps.conditionalGet),
        hybridTransport: Boolean(caps.hybridTransport ?? true),
      };
    }
  } catch {
    // Fall back to older feature checks if getClientCapabilities rejects
  }

  let platformAuthenticator = false;
  let conditionalGet = false;
  try {
    if (
      typeof window.PublicKeyCredential
        .isUserVerifyingPlatformAuthenticatorAvailable === "function"
    ) {
      platformAuthenticator =
        await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    }
    if (
      typeof window.PublicKeyCredential.isConditionalMediationAvailable ===
      "function"
    ) {
      conditionalGet =
        await window.PublicKeyCredential.isConditionalMediationAvailable();
    }
  } catch {
    // Ignore capability probe failures
  }

  return {
    supported: true,
    platformAuthenticator,
    conditionalGet,
    hybridTransport: true,
  };
}

export function parseCreationOptions(
  optionsJSON: Record<string, unknown>
): PublicKeyCredentialCreationOptions {
  const pkc = getPkc();
  if (!pkc?.parseCreationOptionsFromJSON) {
    throw new Error("Passkeys are not supported in this browser.");
  }
  return pkc.parseCreationOptionsFromJSON(optionsJSON);
}

export function parseRequestOptions(
  optionsJSON: Record<string, unknown>
): PublicKeyCredentialRequestOptions {
  const pkc = getPkc();
  if (!pkc?.parseRequestOptionsFromJSON) {
    throw new Error("Passkeys are not supported in this browser.");
  }
  return pkc.parseRequestOptionsFromJSON(optionsJSON);
}

export function serializeCredentialToJSON(
  credential: Credential
): Record<string, unknown> & { id: string } {
  const pkCred = credential as PublicKeyCredential & {
    toJSON?: () => Record<string, unknown> & { id: string };
  };
  if (typeof pkCred.toJSON !== "function") {
    throw new Error("This browser cannot serialize passkey responses.");
  }
  return pkCred.toJSON();
}

export async function signalUnknownPasskey(
  rpId: string | undefined,
  credentialId: string | undefined
): Promise<void> {
  const pkc = getPkc();
  if (!pkc?.signalUnknownCredential || !rpId || !isValidBase64Url(credentialId)) {
    return;
  }
  try {
    await pkc.signalUnknownCredential({ rpId, credentialId });
  } catch (err) {
    console.warn("SignalUnknownCredential sync warning:", err);
  }
}

export async function signalAcceptedPasskeys(
  rpId: string | undefined,
  userId: string | undefined,
  credentialIds: string[]
): Promise<void> {
  const pkc = getPkc();
  if (!pkc?.signalAllAcceptedCredentials) return;
  if (
    !rpId ||
    !isValidBase64Url(userId) ||
    !credentialIds.every(isValidBase64Url)
  ) {
    console.warn(
      "SignalAllAcceptedCredentials skipped: valid server rpId, userId, and Base64URL credential IDs required."
    );
    return;
  }
  try {
    await pkc.signalAllAcceptedCredentials({
      rpId,
      userId,
      allAcceptedCredentialIds: credentialIds,
    });
  } catch (err) {
    console.warn("SignalAllAcceptedCredentials sync warning:", err);
  }
}

export async function signalUpdatedUserDetails(params: {
  rpId: string | undefined;
  userId: string | undefined;
  name: string;
  displayName: string;
}): Promise<void> {
  const pkc = getPkc();
  if (!pkc?.signalCurrentUserDetails) return;
  if (!params.rpId || !isValidBase64Url(params.userId)) {
    console.warn(
      "SignalCurrentUserDetails skipped: valid server rpId and Base64URL userId required."
    );
    return;
  }
  try {
    await pkc.signalCurrentUserDetails({
      rpId: params.rpId,
      userId: params.userId,
      name: params.name,
      displayName: params.displayName,
    });
  } catch (err) {
    console.warn("SignalCurrentUserDetails sync warning:", err);
  }
}
