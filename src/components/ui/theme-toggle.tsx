"use client";

import { useEffect } from "react";
import { Moon, Sun } from "lucide-react";

const STORAGE_KEY = "color-scheme";

function getMetaTag(): HTMLMetaElement | null {
  return document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
}

function getSystemScheme(): "light" | "dark" {
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function getRenderedScheme(): "light" | "dark" {
  const content = getMetaTag()?.content?.trim();
  if (content === "dark" || content === "light") return content;
  return getSystemScheme();
}

function applyScheme(value: "light" | "dark" | "light dark") {
  const meta = getMetaTag();
  if (meta) meta.content = value;
}

interface ThemeToggleProps {
  variant?: "dark-bar" | "surface" | "transparent";
  className?: string;
}

export function ThemeToggle({
  variant = "dark-bar",
  className = "",
}: ThemeToggleProps) {
  // Keep multiple tabs synchronized when localStorage changes
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY) return;
      const next =
        e.newValue === "light" || e.newValue === "dark"
          ? e.newValue
          : "light dark";
      applyScheme(next);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const handleToggle = () => {
    const current = getRenderedScheme();
    const target: "light" | "dark" = current === "dark" ? "light" : "dark";
    const system = getSystemScheme();

    try {
      if (target === system) {
        window.localStorage.removeItem(STORAGE_KEY);
        applyScheme("light dark");
      } else {
        window.localStorage.setItem(STORAGE_KEY, target);
        applyScheme(target);
      }
    } catch {
      // Storage blocked — still apply override for the active session
      applyScheme(target);
    }
  };

  const baseStyles =
    variant === "transparent"
      ? "theme-toggle-transparent inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] shadow-[0_2px_10px_-4px_rgba(7,1,65,0.2)] transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0a6de4]"
      : variant === "dark-bar"
        ? "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-[#7cc0ff]/55 bg-[#0a6de4]/25 text-[#7cc0ff] shadow-[0_2px_10px_-2px_rgba(0,0,0,0.4)] transition hover:bg-[#0a6de4] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7cc0ff]"
        : "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border border-[#7cc0ff]/50 bg-[#1259cd] text-white shadow-[0_6px_16px_-6px_rgba(10,109,228,0.5)] transition hover:bg-[#0a6de4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7cc0ff]";

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-label="Toggle dark mode"
      title="Toggle dark mode"
      className={`theme-toggle-btn cursor-pointer ${baseStyles} ${className}`}
    >
      {/* Shown when currently in Light mode -> invites switching to Dark mode */}
      <Moon
        className="theme-option-to-dark h-5 w-5 shrink-0"
        strokeWidth={2.2}
        aria-hidden="true"
      />

      {/* Shown when currently in Dark mode -> invites switching to Light mode */}
      <Sun
        className="theme-option-to-light h-5 w-5 shrink-0"
        strokeWidth={2.2}
        aria-hidden="true"
      />
    </button>
  );
}
