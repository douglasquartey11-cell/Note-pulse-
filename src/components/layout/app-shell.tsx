"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookText,
  CalendarClock,
  ClipboardCheck,
  Fingerprint,
  FolderKanban,
  Layers,
  LogOut,
  Sun,
} from "lucide-react";
import { signOutAction } from "@/app/(auth)/actions";
import { NotePulseLogo } from "@/components/ui/notepulse-logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";

interface AppShellProps {
  userEmail: string;
  displayName: string;
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { href: "/dashboard", label: "Today", icon: Sun },
  { href: "/courses", label: "Courses", icon: FolderKanban },
  { href: "/flashcards", label: "Flashcards", icon: Layers },
  { href: "/quizzes", label: "Quizzes", icon: ClipboardCheck },
  { href: "/summarize", label: "Summarize", icon: BookText },
  { href: "/schedule", label: "Schedule", icon: CalendarClock },
  { href: "/security", label: "Passkeys", icon: Fingerprint },
] as const;

export function AppShell({ userEmail, displayName, children }: AppShellProps) {
  const pathname = usePathname();

  const isActive = (href: string) => {
    if (href === "/flashcards" && pathname.startsWith("/study")) return true;
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <div className="min-h-screen w-full overflow-x-clip text-[#070141] lg:flex">
      {/* Transparent sidebar (~208px on desktop; stacks at top on narrow screens) */}
      <aside className="glass-sidebar safe-top sticky top-0 z-30 border-b text-[#070141] lg:flex lg:h-screen lg:w-[208px] lg:shrink-0 lg:flex-col lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between gap-2 px-4 py-3 lg:border-b lg:border-[#d8e0f5] lg:px-4 lg:py-5">
          <Link
            href="/dashboard"
            aria-label="NotePulse dashboard"
            className="flex min-w-0 items-center rounded-[8px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0a6de4]"
          >
            <NotePulseLogo variant="adaptive" size="sm" />
          </Link>

          <div className="flex shrink-0 items-center gap-2">
            <ThemeToggle variant="transparent" />
            <form action={signOutAction} className="lg:hidden">
              <button
                type="submit"
                className="btn-secondary !h-10 !px-3 !text-xs"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Sign out
              </button>
            </form>
          </div>
        </div>

        <nav
          aria-label="Main navigation"
          className="no-scrollbar flex gap-1.5 overflow-x-auto px-3 pb-2.5 lg:flex-1 lg:flex-col lg:gap-1.5 lg:overflow-visible lg:p-3"
        >
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active = isActive(href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`type-nav flex h-10 shrink-0 items-center gap-2 rounded-[8px] px-3 text-[13.5px] transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0a6de4] lg:h-11 lg:gap-2.5 lg:text-[15px] ${
                  active
                    ? "bg-[#0a6de4] !font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_8px_18px_-6px_rgba(10,109,228,0.55)]"
                    : "text-[#46507a] hover:bg-[#0a6de4]/12 hover:text-[#070141]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="hidden space-y-2.5 border-t border-[#d8e0f5] p-4 lg:block">
          <div className="mb-1 truncate">
            <p className="type-nav truncate text-[#070141]">{displayName}</p>
            <p className="type-badge mt-0.5 truncate !font-normal text-[#46507a]">
              {userEmail}
            </p>
          </div>
          <form action={signOutAction}>
            <button
              type="submit"
              className="btn-secondary w-full"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Sign out
            </button>
          </form>
        </div>
      </aside>

      <main
        id="main-content"
        className="mx-auto w-full min-w-0 max-w-6xl flex-1 px-4 py-5 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] sm:p-6 lg:p-8"
      >
        {children}
      </main>
    </div>
  );
}
