"use client";

import { useEffect, useState } from "react";

interface GreetingBannerProps {
  displayName: string;
}

function getTimeOfDayGreeting(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export function GreetingBanner({ displayName }: GreetingBannerProps) {
  const [salutation, setSalutation] = useState("Welcome back");

  useEffect(() => {
    setSalutation(getTimeOfDayGreeting(new Date().getHours()));
  }, []);

  return (
    <div className="border-b border-[#d8e0f5] pb-4 sm:pb-5">
      <p
        className="break-words font-bold tracking-tight text-[#070141]"
        style={{
          fontFamily: "var(--font-heading)",
          fontSize: "clamp(1.375rem, 4.4vw, 2.35rem)",
          lineHeight: 1.2,
          letterSpacing: "-0.02em",
        }}
      >
        {salutation},{" "}
        <span className="text-[#1259cd]">{displayName}</span>
      </p>
      <p className="type-body mt-1.5 text-[#46507a]">
        Here&apos;s what you should focus on today.
      </p>
    </div>
  );
}
