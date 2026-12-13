/**
 * Strict server-side SVG sanitizer for AI-generated educational diagrams.
 * Allows only safe static SVG geometry & text elements with no scripts,
 * event handlers, foreignObject, or external network references.
 */

const ALLOWED_TAGS = new Set([
  "svg",
  "g",
  "title",
  "desc",
  "defs",
  "marker",
  "lineargradient",
  "radialgradient",
  "stop",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "path",
  "text",
  "tspan",
]);

const FORBIDDEN_BLOCK_PATTERN =
  /<(script|style|foreignObject|iframe|object|embed|audio|video|image|use|a)\b[\s\S]*?<\/\1\s*>|<(script|style|foreignObject|iframe|object|embed|audio|video|image|use|a)\b[^>]*\/?>/gi;

export function sanitizeSvgMarkup(raw: string): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  const startIdx = trimmed.search(/<svg\b/i);
  const endIdx = trimmed.search(/<\/svg\s*>/i);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    return null;
  }

  let svg = trimmed.slice(startIdx, endIdx + 6);
  if (svg.length > 24_000) {
    return null;
  }

  // Strip dangerous elements completely
  svg = svg.replace(FORBIDDEN_BLOCK_PATTERN, "");

  // Strip XML processing instructions & comments
  svg = svg.replace(/<!--[\s\S]*?-->/g, "").replace(/<\?[\s\S]*?\?>/g, "");

  // Strip inline event handlers (onload, onclick, etc.)
  svg = svg.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");

  // Strip javascript:, data:, or http(s): URIs in href/xlink:href/style attributes
  svg = svg.replace(
    /\s+(?:xlink:)?href\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
    ""
  );
  svg = svg.replace(/url\(\s*['"]?(?:https?:|javascript:|data:)[^)]*\)/gi, "none");
  svg = svg.replace(/javascript:/gi, "");

  // Validate every remaining tag is in the strict static geometry allowlist
  const tagMatches = svg.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9:-]*)\b/g);
  for (const match of tagMatches) {
    const tag = match[1].toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) {
      return null;
    }
  }

  // Ensure responsive viewBox and clean sizing attributes on root <svg>
  if (!/viewBox\s*=/i.test(svg.slice(0, 240))) {
    svg = svg.replace(
      /<svg\b/i,
      '<svg viewBox="0 0 640 340"'
    );
  }

  return svg;
}
