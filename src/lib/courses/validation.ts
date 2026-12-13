import { z } from "zod";

export const COURSE_COLORS = [
  "indigo",
  "emerald",
  "amber",
  "rose",
  "sky",
  "violet",
] as const;

export type CourseColorOption = (typeof COURSE_COLORS)[number];

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDate(dateStr: string): boolean {
  if (!ISO_DATE_RE.test(dateStr)) return false;
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

const optionalDateSchema = z
  .string()
  .trim()
  .optional()
  .transform((val) => (val && val.length > 0 ? val : null))
  .refine(
    (val) => val === null || isValidCalendarDate(val),
    "Enter a valid date (YYYY-MM-DD)."
  );

export const createCourseSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Course name is required.")
    .max(120, "Course name must be 120 characters or fewer."),
  description: z
    .string()
    .trim()
    .max(500, "Description must be 500 characters or fewer.")
    .optional()
    .transform((val) => (val && val.length > 0 ? val : null)),
  examDate: optionalDateSchema,
  color: z.enum(COURSE_COLORS).default("indigo"),
});

export const updateCourseSchema = createCourseSchema.extend({
  id: z.string().uuid("Invalid course ID."),
});

export interface ExamCountdown {
  daysRemaining: number | null;
  label: string;
  urgent: boolean;
}

export function getExamCountdown(
  examDate: string | null,
  now: Date = new Date()
): ExamCountdown {
  if (!examDate || !isValidCalendarDate(examDate)) {
    return { daysRemaining: null, label: "No exam date", urgent: false };
  }

  const [y, m, d] = examDate.split("-").map(Number);
  const examUtc = Date.UTC(y, m - 1, d);
  const todayUtc = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate()
  );
  const days = Math.round((examUtc - todayUtc) / 86_400_000);

  if (days < 0) {
    return { daysRemaining: days, label: "Exam passed", urgent: false };
  }
  if (days === 0) {
    return { daysRemaining: 0, label: "Exam today", urgent: true };
  }
  if (days === 1) {
    return { daysRemaining: 1, label: "Exam tomorrow", urgent: true };
  }
  return {
    daysRemaining: days,
    label: `${days} days to exam`,
    urgent: days <= 14,
  };
}

export const COURSE_COLOR_STYLES: Record<
  CourseColorOption,
  { dot: string; badge: string; label: string }
> = {
  indigo: {
    dot: "bg-[#1259cd]",
    badge: "bg-[#1259cd]/12 text-[#070141]",
    label: "Royal Cobalt",
  },
  emerald: {
    dot: "bg-[#070141]",
    badge: "bg-[#070141]/12 text-[#070141]",
    label: "Deep Midnight",
  },
  amber: {
    dot: "bg-[#0a6de4]",
    badge: "bg-[#0a6de4]/15 text-[#070141]",
    label: "Electric Azure",
  },
  rose: {
    dot: "bg-[#330067]",
    badge: "bg-[#330067]/12 text-[#070141]",
    label: "Cosmic Violet",
  },
  sky: {
    dot: "bg-[#174bbb]",
    badge: "bg-[#0a6de4]/15 text-[#070141]",
    label: "Ocean Indigo",
  },
  violet: {
    dot: "bg-[#2c1581]",
    badge: "bg-[#330067]/12 text-[#070141]",
    label: "Ultraviolet",
  },
};
