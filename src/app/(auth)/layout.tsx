import Link from "next/link";
import { NotePulseLogo } from "@/components/ui/notepulse-logo";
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
          aria-label="NotePulse home"
          className="flex items-center rounded-[8px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0a6de4]"
        >
          <NotePulseLogo variant="adaptive" size="md" showTagline />
        </Link>

        <ThemeToggle variant="surface" />
      </div>

      <main id="main-content" className="mt-10 flex w-full justify-center sm:mt-0">
        {children}
      </main>
    </div>
  );
}
