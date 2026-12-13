/**
 * Curated local AAGUID registry for UX hints only (provider name & badge category).
 * Per WebAuthn best practices, AAGUID is NEVER used for cryptographic or access decisions.
 */

export interface PasskeyProviderMeta {
  name: string;
  category: "apple" | "google" | "microsoft" | "password-manager" | "security-key" | "device";
}

export const ZERO_AAGUID = "00000000-0000-0000-0000-000000000000";

const AAGUID_REGISTRY: Record<string, PasskeyProviderMeta> = {
  // Apple iCloud Keychain / Face ID / Touch ID
  "fbfc3007-154e-4ecc-8c0b-6e020557d7bd": { name: "iCloud Keychain (Face ID / Touch ID)", category: "apple" },
  "dd4ec289-e01d-41c9-bb89-70fa845d4bf2": { name: "iCloud Keychain (Managed)", category: "apple" },
  "adce0002-35bc-c60a-648b-0b25f1f05503": { name: "Chrome on Mac (Touch ID)", category: "apple" },

  // Google Password Manager & Android Biometrics
  "ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4": { name: "Google Password Manager", category: "google" },
  "b93fd961-f2e6-462f-b122-82002247de78": { name: "Android Fingerprint / Face Unlock", category: "google" },

  // Microsoft Windows Hello
  "08987058-cadc-4b81-b6e1-30de50dcbe96": { name: "Windows Hello", category: "microsoft" },
  "9ddd1817-af5a-4672-a2b9-3e3dd95000a9": { name: "Windows Hello (Software)", category: "microsoft" },
  "6028b017-b1d4-4c02-b4b3-afcdafc96bb2": { name: "Windows Hello (Hardware)", category: "microsoft" },

  // Major Password Managers
  "bada5566-a7aa-401f-bd96-45619a55120d": { name: "1Password", category: "password-manager" },
  "d548826e-79b4-db40-a3d8-11116f7e8349": { name: "Bitwarden", category: "password-manager" },
  "531126d6-e717-415c-9320-3d9aa6981239": { name: "Dashlane", category: "password-manager" },
  "0ea242b4-43c4-4a1b-8b17-dd6d0b6baec6": { name: "Keeper", category: "password-manager" },
  "de503f9c-21a4-4f76-b4b7-558eb55c6f89": { name: "Proton Pass", category: "password-manager" },

  // Hardware Security Keys
  "cb69481e-8ff7-4039-93ec-0a2729a154a8": { name: "YubiKey 5 Series", category: "security-key" },
  "2fc0579f-8113-47ea-b116-bb5a8db9202a": { name: "YubiKey 5 NFC", category: "security-key" },
  "d8522d9f-575b-4866-88a9-ba99fa02f35b": { name: "YubiKey Bio", category: "security-key" },
  "f8a011f3-8c0a-4d15-8006-17111f9edc7d": { name: "Security Key by Yubico", category: "security-key" },
};

export function inferDeviceFallbackName(userAgent: string | null | undefined): string {
  const ua = (userAgent ?? "").toLowerCase();
  if (ua.includes("iphone")) return "iPhone Passkey";
  if (ua.includes("ipad")) return "iPad Passkey";
  if (ua.includes("mac os") || ua.includes("macintosh")) return "Mac Passkey";
  if (ua.includes("android")) return "Android Passkey";
  if (ua.includes("windows")) return "Windows Hello Passkey";
  if (ua.includes("linux")) return "Linux Passkey";
  return "Passkey";
}

export function resolvePasskeyProvider(
  aaguid: string | null | undefined,
  userAgent?: string | null
): PasskeyProviderMeta {
  const normalized = (aaguid ?? "").trim().toLowerCase();
  if (!normalized || normalized === ZERO_AAGUID) {
    return {
      name: inferDeviceFallbackName(userAgent),
      category: "device",
    };
  }

  return (
    AAGUID_REGISTRY[normalized] ?? {
      name: inferDeviceFallbackName(userAgent),
      category: "device",
    }
  );
}
