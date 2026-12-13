import { Inngest } from "inngest";

const isLocalDevWithoutKey =
  process.env.NODE_ENV !== "production" &&
  !process.env.INNGEST_EVENT_KEY?.trim();

export const inngest = new Inngest({
  id: "notepulse-study-app",
  isDev: isLocalDevWithoutKey ? true : undefined,
});
