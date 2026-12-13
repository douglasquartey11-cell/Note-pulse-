interface NotePulseLogoProps {
  /** "adaptive" switches between Light and Dark mode; "on-dark" forces crisp light ink on dark headers. */
  variant?: "adaptive" | "on-dark";
  /** Compact size for the 208px sidebar ("sm") or standard lockup for top headers ("md"). */
  size?: "sm" | "md";
  /** Optionally display the "Your notes. Smarter revision." tagline below the wordmark. */
  showTagline?: boolean;
  className?: string;
}

export function NotePulseLogo({
  variant = "adaptive",
  size = "md",
  showTagline = false,
  className = "",
}: NotePulseLogoProps) {
  const iconPx = size === "sm" ? 30 : 38;
  const wordmarkSize = size === "sm" ? "1.125rem" : "1.35rem";
  const onDark = variant === "on-dark";

  return (
    <span className={`inline-flex min-w-0 items-center gap-2 ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/notepulse-mark.png"
        alt=""
        aria-hidden="true"
        width={iconPx}
        height={iconPx}
        decoding="async"
        className="shrink-0 object-contain select-none"
        style={{ width: iconPx, height: iconPx }}
      />
      <span className="flex min-w-0 flex-col leading-none">
        <span
          className="truncate font-extrabold tracking-[-0.03em]"
          style={{
            fontFamily: "var(--font-heading)",
            fontSize: wordmarkSize,
            lineHeight: 1.05,
          }}
        >
          <span
            className={
              onDark ? "notepulse-wordmark-note-dark" : "notepulse-wordmark-note"
            }
          >
            Note
          </span>
          <span
            className={
              onDark
                ? "notepulse-wordmark-pulse-dark"
                : "notepulse-wordmark-pulse"
            }
          >
            Pulse
          </span>
        </span>
        {showTagline && (
          <span
            className={`hidden text-[10.5px] font-semibold tracking-[-0.01em] sm:block ${
              onDark
                ? "notepulse-wordmark-tagline-dark"
                : "notepulse-wordmark-tagline"
            }`}
            style={{ fontFamily: "var(--font-body)", marginTop: "2px" }}
          >
            Your notes. Smarter revision.
          </span>
        )}
      </span>
    </span>
  );
}
