import Link from "next/link";
import { BookOpen } from "lucide-react";
import { ThemeToggle } from "@/components/ui/theme-toggle";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="auth-canvas relative flex min-h-screen flex-col items-center justify-center px-5 py-12">
      <div className="absolute inset-x-0 top-0 flex items-center justify-between px-5 py-5 sm:px-8">
        <Link
          href="/"
          className="flex items-center gap-2.5 font-bold tracking-tight text-[#070141] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0a6de4]"
          style={{ fontFamily: "var(--font-heading)", fontSize: "1.2rem" }}
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-[#0a6de4] text-white shadow-[0_6px_16px_-6px_rgba(10,109,228,0.55)]">
            <BookOpen className="h-4.5 w-4.5" aria-hidden="true" />
          </span>
          NotePulse
        </Link>

        <ThemeToggle variant="surface" />
      </div>

      <main id="main-content" className="mt-10 flex w-full justify-center sm:mt-0">
        {children}
      </main>
    </div>
  );
}
