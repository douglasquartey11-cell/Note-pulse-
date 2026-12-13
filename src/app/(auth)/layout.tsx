import Link from "next/link";
import { NotePulseLogo } from "@/components/ui/notepulse-logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="auth-canvas safe-top safe-bottom flex min-h-dvh w-full flex-col overflow-x-clip px-4 py-4 sm:px-8 sm:py-6">
      <header className="flex w-full items-center justify-between gap-2 pb-4">
        <Link
          href="/"
          aria-label="NotePulse home"
          className="flex min-w-0 items-center rounded-[8px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0a6de4]"
        >
          <NotePulseLogo variant="adaptive" size="md" showTagline />
        </Link>

        <ThemeToggle variant="surface" />
      </header>

      <main
        id="main-content"
        className="flex w-full flex-1 items-center justify-center py-4 sm:py-8"
      >
        {children}
      </main>
    </div>
  );
}
