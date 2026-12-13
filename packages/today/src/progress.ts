import type { Task } from "@life/core";

/**
 * Minutes of work left on a task:
 * explicit `remainingMinutes` wins (set by re-estimation), otherwise estimate × (1 - progress).
 */
export function remainingMinutes(task: Task): number {
  if (task.status === "done" || task.status === "dropped") return 0;
  if (typeof task.remainingMinutes === "number") return Math.max(0, Math.round(task.remainingMinutes));
  const progress = clamp(task.progress ?? 0, 0, 1);
  return Math.max(0, Math.round(task.estimateMinutes * (1 - progress)));
}

/**
 * Record a work session. Partial progress counts: "did 30 of 90 min" or "about half done".
 * Returns the updated task (does not mutate).
 */
export function recordProgress(
  task: Task,
  session: { minutesSpent: number; fractionDone?: number; finished?: boolean; at?: string },
): Task {
  const actual = (task.actualMinutes ?? 0) + Math.max(0, session.minutesSpent);
  if (session.finished || session.fractionDone === 1) {
    return { ...task, actualMinutes: actual, progress: 1, remainingMinutes: 0, status: "done", completedAt: session.at ?? new Date().toISOString() };
  }
  let progress: number;
  let remaining: number;
  if (typeof session.fractionDone === "number" && session.fractionDone > 0) {
    // Your own sense of progress beats the original estimate for "how much is left".
    progress = clamp(session.fractionDone, 0.01, 0.99);
    const fromEstimate = task.estimateMinutes * (1 - progress);
    // Tracked time only predicts the total if it was tracked from the start of the task.
    const trackedFromStart = !task.progress && (task.actualMinutes ?? 0) === 0;
    remaining = Math.max(10, Math.round(trackedFromStart ? (fromEstimate + (actual / progress - actual)) / 2 : fromEstimate));
  } else {
    const base = task.remainingMinutes ?? task.estimateMinutes * (1 - (task.progress ?? 0));
    remaining = Math.max(10, Math.round(base - session.minutesSpent));
    progress = clamp(actual / (actual + remaining), 0, 0.99);
  }
  return { ...task, actualMinutes: actual, progress, remainingMinutes: remaining, status: "doing" };
}

export function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}
