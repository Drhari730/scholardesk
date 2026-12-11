import { DEFAULT_THESIS_MILESTONES } from "@/lib/constants";

export const DEFAULT_SYNOPSIS_DAYS = 42;

function rid() {
  return Math.random().toString(36).slice(2, 10);
}

function iso(ms: number) {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Seed the default milestone timeline. The synopsis step is front-loaded: every
 * step up to and including the synopsis is fitted between the start date and the
 * synopsis due date, and the remaining steps share the time from then to the end.
 * If the due date is not strictly between start and end, steps are spread evenly.
 */
export function seedMilestones(degree: string, start: Date, end: Date, synopsisDue: Date) {
  const titles = DEFAULT_THESIS_MILESTONES[degree] ?? DEFAULT_THESIS_MILESTONES.MASTERS;
  const startMs = start.getTime();
  const endMs = end.getTime();
  const dueMs = synopsisDue.getTime();
  const synIdx = titles.findIndex((t) => /synopsis/i.test(t));

  const useFront = synIdx >= 0 && dueMs > startMs && dueMs < endMs && synIdx < titles.length - 1;
  return titles.map((title, i) => {
    let from: number;
    let to: number;
    if (useFront && i <= synIdx) {
      const seg = (dueMs - startMs) / (synIdx + 1);
      from = startMs + seg * i;
      to = startMs + seg * (i + 1);
    } else if (useFront) {
      const rest = titles.length - (synIdx + 1);
      const seg = (endMs - dueMs) / rest;
      from = dueMs + seg * (i - synIdx - 1);
      to = dueMs + seg * (i - synIdx);
    } else {
      const seg = (endMs - startMs) / titles.length;
      from = startMs + seg * i;
      to = startMs + seg * (i + 1);
    }
    return { id: rid(), title, start: iso(from), end: iso(to), status: "PLANNED" };
  });
}
