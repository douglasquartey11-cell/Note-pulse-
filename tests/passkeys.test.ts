import { describe, expect, it } from "vitest";
import {
  resolvePasskeyProvider,
  ZERO_AAGUID,
} from "@/lib/webauthn/aaguids";
import { isValidBase64Url } from "@/lib/webauthn/client";
import { isProtectedPath } from "@/lib/auth/validation";

describe("passkey Base64URL and AAGUID helpers", () => {
  it("validates strict unpadded Base64URL strings for Signal API safety", () => {
    const encoded = Buffer.from("550e8400-e29b-41d4-a716-446655440000", "utf8").toString(
      "base64url"
    );
    expect(isValidBase64Url(encoded)).toBe(true);
    expect(isValidBase64Url("dGVzdC1jcmVkLTE")).toBe(true);

    // Padded, empty, illegal chars, or invalid length % 4 === 1 must be rejected
    expect(isValidBase64Url("")).toBe(false);
    expect(isValidBase64Url("abc=")).toBe(false);
    expect(isValidBase64Url("cred:01")).toBe(false);
    expect(isValidBase64Url("a")).toBe(false);
  });

  it("maps known AAGUIDs for UX hints and skips zeroed AAGUIDs", () => {
    const apple = resolvePasskeyProvider("fbfc3007-154e-4ecc-8c0b-6e020557d7bd");
    expect(apple.name).toContain("iCloud Keychain");
    expect(apple.category).toBe("apple");

    const winHello = resolvePasskeyProvider("08987058-cadc-4b81-b6e1-30de50dcbe96");
    expect(winHello.name).toBe("Windows Hello");
    expect(winHello.category).toBe("microsoft");

    // Zeroed AAGUID must not look up registry; uses User-Agent device fallback
    const zeroIphone = resolvePasskeyProvider(
      ZERO_AAGUID,
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"
    );
    expect(zeroIphone.name).toBe("iPhone Passkey");
    expect(zeroIphone.category).toBe("device");
  });

  it("protects /security behind auth middleware", () => {
    expect(isProtectedPath("/security")).toBe(true);
  });
});
