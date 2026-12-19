"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  BookOpen,
  BookText,
  CalendarClock,
  ClipboardCheck,
  Compass,
  Fingerprint,
  FolderKanban,
  GraduationCap,
  Home,
  Layers,
  LogOut,
  Menu,
  MessageSquareText,
  SlidersHorizontal,
  Sun,
  Timer,
  X,
} from "lucide-react";
import { signOutAction } from "@/app/(auth)/actions";
import { NotePulseLogo } from "@/components/ui/notepulse-logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { GlobalSearch } from "@/components/layout/global-search";
import { NotificationBell } from "@/components/layout/notification-bell";

interface AppShellProps {
  userEmail: string;
  displayName: string;
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: Sun },
  { href: "/courses", label: "My Courses", icon: FolderKanban },
  { href: "/learn", label: "Learn Topic", icon: Compass },
  { href: "/session", label: "Focus Session", icon: Timer },
  { href: "/study", label: "Study", icon: BookOpen },
  { href: "/flashcards", label: "Flashcards", icon: Layers },
  { href: "/quizzes", label: "Quizzes", icon: ClipboardCheck },
  { href: "/tutor", label: "Tutor", icon: MessageSquareText },
  { href: "/exams", label: "Exam Mode", icon: GraduationCap },
  { href: "/summarize", label: "Study Studio", icon: BookText },
  { href: "/schedule", label: "Schedule", icon: CalendarClock },
  { href: "/progress", label: "Progress", icon: BarChart3 },
  { href: "/security", label: "Passkeys", icon: Fingerprint },
] as const;

const MOBILE_PRIMARY_TABS = [
  { href: "/dashboard", label: "Home", icon: Home },
  { href: "/courses", label: "Courses", icon: FolderKanban },
  { href: "/study", label: "Study", icon: BookOpen },
  { href: "/progress", label: "Progress", icon: BarChart3 },
] as const;

const MOBILE_MORE_LINKS = [
  { href: "/learn", label: "Learn This Topic", icon: Compass },
  { href: "/session", label: "Focus Study Session", icon: Timer },
  { href: "/tutor", label: "Ask NotePulse Tutor", icon: MessageSquareText },
  { href: "/quizzes", label: "Quizzes", icon: ClipboardCheck },
  { href: "/exams", label: "Exam Mode & Mock Exams", icon: GraduationCap },
  { href: "/flashcards", label: "Flashcards", icon: Layers },
  { href: "/summarize", label: "Summaries, Formulas & Definitions", icon: BookText },
  { href: "/schedule", label: "Weekly Schedule", icon: CalendarClock },
  { href: "/onboarding", label: "Study Preferences", icon: SlidersHorizontal },
  { href: "/security", label: "Passkeys & Biometrics", icon: Fingerprint },
] as const;

export function AppShell({ userEmail, displayName, children }: AppShellProps) {
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);

  const isActive = (href: string) => {
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const isMoreActive = MOBILE_MORE_LINKS.some((item) => isActive(item.href));

  return (
    <div className="min-h-screen w-full overflow-x-clip text-[#070141] lg:flex">
      {/* Desktop transparent sidebar + compact mobile top bar */}
      <aside className="glass-sidebar safe-top sticky top-0 z-30 border-b text-[#070141] lg:flex lg:h-screen lg:w-[220px] lg:shrink-0 lg:flex-col lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between gap-2 px-4 py-3 lg:border-b lg:border-[#d8e0f5] lg:px-4 lg:py-4">
          <Link
            href="/dashboard"
            aria-label="NotePulse dashboard"
            className="flex min-w-0 items-center rounded-[8px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0a6de4]"
          >
            <NotePulseLogo variant="adaptive" size="sm" />
          </Link>

          <div className="flex shrink-0 items-center gap-1">
            <div className="lg:hidden">
              <GlobalSearch compact />
            </div>
            <NotificationBell />
            <ThemeToggle variant="transparent" />
          </div>
        </div>

        {/* Desktop Global Search trigger */}
        <div className="hidden px-3 pt-3 lg:block">
          <GlobalSearch />
        </div>

        {/* Desktop Sidebar Navigation */}
        <nav
          aria-label="Main navigation"
          className="hidden lg:flex lg:flex-1 lg:flex-col lg:gap-1 lg:overflow-y-auto lg:p-3"
        >
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active = isActive(href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`type-nav flex h-10 shrink-0 items-center gap-2.5 rounded-[8px] px-3 text-[14.5px] transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0a6de4] ${
                  active
                    ? "bg-[#0a6de4] !font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_6px_14px_-6px_rgba(10,109,228,0.5)]"
                    : "text-[#46507a] hover:bg-[#0a6de4]/12 hover:text-[#070141]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Desktop Footer Profile & Sign Out */}
        <div className="hidden space-y-2 border-t border-[#d8e0f5] p-3.5 lg:block">
          <div className="truncate px-1">
            <p className="type-nav truncate text-[#070141]">{displayName}</p>
            <p className="type-badge mt-0.5 truncate !font-normal text-[#46507a]">
              {userEmail}
            </p>
          </div>
          <Link
            href="/onboarding"
            className="type-badge flex h-9 items-center gap-2 rounded-[8px] px-2.5 text-[#46507a] transition hover:bg-[#0a6de4]/10 hover:text-[#070141]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            Study preferences
          </Link>
          <form action={signOutAction}>
            <button type="submit" className="btn-secondary !h-10 w-full cursor-pointer !text-sm">
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Sign out
            </button>
          </form>
        </div>
      </aside>

      {/* Main Content */}
      <main
        id="main-content"
        className="mx-auto w-full min-w-0 max-w-6xl flex-1 px-4 py-5 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] sm:p-6 sm:pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] lg:p-8 lg:pb-8"
      >
        {children}
      </main>

      {/* Mobile Bottom Navigation Bar (< lg) */}
      <nav
        aria-label="Mobile navigation"
        className="mobile-bottom-nav fixed inset-x-0 bottom-0 z-40 lg:hidden"
      >
        <div className="grid grid-cols-5 px-1 pt-1.5 pb-1.5">
          {MOBILE_PRIMARY_TABS.map(({ href, label, icon: Icon }) => {
            const active = isActive(href);
            return (
              <Link
                key={href}
                href={href}
                onClick={() => setMoreOpen(false)}
                aria-current={active ? "page" : undefined}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-[10px] py-1.5 text-[11px] font-semibold transition ${
                  active
                    ? "text-[#0a6de4]"
                    : "text-[#46507a] hover:text-[#070141]"
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span>{label}</span>
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            aria-expanded={moreOpen}
            aria-label="More study tools and account"
            className={`flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-[10px] py-1.5 text-[11px] font-semibold transition ${
              moreOpen || isMoreActive
                ? "text-[#0a6de4]"
                : "text-[#46507a] hover:text-[#070141]"
            }`}
          >
            {moreOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
            <span>More</span>
          </button>
        </div>
      </nav>

      {/* Mobile "More" Drawer Sheet */}
      {moreOpen && (
        <div
          className="fixed inset-0 z-30 flex items-end bg-[#050026]/45 lg:hidden"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="panel w-full rounded-b-none rounded-t-[20px] pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] pt-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-[#e4eaf7] pb-3">
              <div className="min-w-0">
                <p className="type-nav truncate font-semibold text-[#070141]">
                  {displayName}
                </p>
                <p className="type-badge truncate !font-normal text-[#46507a]">
                  {userEmail}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close menu"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] text-[#46507a]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-1">
              {MOBILE_MORE_LINKS.map(({ href, label, icon: Icon }) => {
                const active = isActive(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={() => setMoreOpen(false)}
                    className={`type-nav flex h-11 items-center gap-3 rounded-[10px] px-3 transition ${
                      active
                        ? "bg-[#0a6de4] font-semibold text-white"
                        : "text-[#070141] hover:bg-[#edf1fb]"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{label}</span>
                  </Link>
                );
              })}
            </div>

            <form action={signOutAction} className="mt-4 border-t border-[#e4eaf7] pt-3">
              <button type="submit" className="btn-secondary w-full cursor-pointer">
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Sign out
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
