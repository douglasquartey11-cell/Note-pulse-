import "server-only";

export const WEBAUTHN_RP_NAME = "NotePulse";
export const WEBAUTHN_CHALLENGE_COOKIE = "notepulse_webauthn_cid";
export const WEBAUTHN_CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutes

export function isValidBase64Url(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length % 4 !== 1 &&
    /^[A-Za-z0-9_-]+$/.test(value)
  );
}

/**
 * Encodes a Supabase user UUID as a valid unpadded Base64URL WebAuthn user handle.
 */
export function encodePasskeyUserId(userId: string): string {
  return Buffer.from(userId, "utf8").toString("base64url");
}

/**
 * Resolves the authoritative Relying Party ID and expected Origin strictly on the server.
 * Supports explicit WEBAUTHN_RP_ID / WEBAUTHN_ORIGIN env overrides for custom domains
 * while working seamlessly on http://localhost:3000 and Vercel deployments.
 */
export function getWebAuthnRpConfig(request: Request): {
  rpId: string;
  rpName: string;
  expectedOrigin: string;
} {
  const reqUrl = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const hostHeader = forwardedHost || request.headers.get("host") || reqUrl.host;
  const proto = forwardedProto || reqUrl.protocol.replace(":", "") || "http";

  const derivedOrigin = `${proto}://${hostHeader}`;
  const derivedHostname = hostHeader.split(":")[0];

  const envRpId = process.env.WEBAUTHN_RP_ID?.trim();
  const envOrigin = process.env.WEBAUTHN_ORIGIN?.trim();

  return {
    rpId: envRpId || derivedHostname || "localhost",
    rpName: WEBAUTHN_RP_NAME,
    expectedOrigin: envOrigin || derivedOrigin,
  };
}
