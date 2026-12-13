import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AmbientBackdrop } from "@/components/ui/ambient-backdrop";
import { OpeningIntro } from "@/components/ui/opening-intro";
import { PwaRegister } from "@/components/ui/pwa-register";

export const metadata: Metadata = {
  title: {
    default: "NotePulse — Lecture PDFs to Flashcards, Quizzes & Revision Schedules",
    template: "%s | NotePulse",
  },
  description:
    "Turn your lecture-note PDFs into source-cited flashcards, multiple-choice quizzes, spaced-repetition study sessions, and weekly revision schedules.",
  applicationName: "NotePulse",
  appleWebApp: {
    capable: true,
    title: "NotePulse",
    statusBarStyle: "black-translucent",
  },
  formatDetection: {
    telephone: false,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#1259cd" },
    { media: "(prefers-color-scheme: dark)", color: "#050026" },
  ],
};

// Tiny synchronous FOUC-prevention script strictly syncing <meta name="color-scheme">
const COLOR_SCHEME_INIT_SCRIPT = `try{var v=localStorage.getItem("color-scheme");if(v==="light"||v==="dark"){var m=document.querySelector('meta[name="color-scheme"]');if(m)m.content=v;}}catch(e){}`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" />
        <script
          dangerouslySetInnerHTML={{ __html: COLOR_SCHEME_INIT_SCRIPT }}
        />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@600;700&display=swap"
        />
      </head>
      <body
        suppressHydrationWarning
        className="min-h-screen text-[#070141] antialiased"
      >
        <OpeningIntro />
        <PwaRegister />
        <AmbientBackdrop />
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-[8px] focus:bg-[#1259cd] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
        >
          Skip to main content
        </a>
        {children}
      </body>
    </html>
  );
}
