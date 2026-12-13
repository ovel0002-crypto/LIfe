/**
 * Core domain model for Life on Claude Duet.
 *
 * Duet is the brain (reads email, plans the calendar, browses, talks to you). Life is the
 * structured, undoable home for your to-dos, projects and steps that both Duet and the Life app
 * read and write. Every mutation is a revertible `Change`.
 */

export type ID = string;
/** ISO-8601 timestamp with offset, e.g. 2026-11-21T09:00:00+11:00 */
export type ISODateTime = string;
/** Local calendar date, e.g. 2026-11-21 */
export type ISODate = string;

export type AreaKind = "uni" | "work" | "social" | "personal" | "admin" | "health";

export type Energy = "low" | "medium" | "high";

export type Source =
  | "you"
  | "duet"
  | "moodle"
  | "gmail"
  | "uni-gmail"
  | "gcal"
  | "notion"
  | "discord"
  | "instagram"
  | "humanforce"
  | "screenshot"
  | "system";

export type TaskStatus = "todo" | "doing" | "waiting" | "done" | "dropped";

export interface Project {
  id: ID;
  title: string;
  area: AreaKind;
  /** Free-text current stage, e.g. "Stage 2: wiring". */
  stage?: string;
  stages?: string[];
  status: "active" | "paused" | "done";
  /** What "done" looks like. */
  doneWhen?: string;
  notes?: string;
  source?: Source;
  sourceUrl?: string;
}

export interface Task {
  id: ID;
  title: string;
  area: AreaKind;
  projectId?: ID;
  /** Parent task when produced by breakdown. */
  parentId?: ID;
  status: TaskStatus;
  /** Estimate in minutes. */
  estimateMinutes: number;
  /** Minutes actually spent so far. */
  actualMinutes?: number;
  /** 0..1 fraction complete (partial progress is first-class). */
  progress?: number;
  /** Explicit remaining override (set by re-estimation). */
  remainingMinutes?: number;
  due?: ISODateTime;
  /** "Not today" / push to later: hidden from today's list until then. */
  deferredUntil?: ISODateTime;
  energy?: Energy;
  /** 1 (low) .. 5 (critical). Default 3. */
  importance?: number;
  /** You said this must happen on this day, regardless of deadline. */
  mustToday?: ISODate;
  /** Manual ordering hint from reorder (lower = earlier). */
  manualRank?: number;
  /** Concrete definition of done. */
  doneWhen?: string;
  /** Who/what we're waiting on (status=waiting). */
  waitingOn?: string;
  source: Source;
  sourceUrl?: string;
  createdAt: ISODateTime;
  completedAt?: ISODateTime;
  notes?: string;
}

/** One line of the day Duet planned: a task (optionally with a time block) or a fixed event. */
export interface DayPlanItem {
  kind: "task" | "event";
  taskId?: ID;
  /** Title for events (shifts, classes, appointments) — tasks use their own title. */
  title?: string;
  start?: ISODateTime;
  end?: ISODateTime;
  /** Locked events (shifts, exams, appointments) show under "Must do". */
  locked?: boolean;
  /** One line: why this is on today's list. */
  why?: string;
}

/** Duet's plan for one day, written with `set_today_plan`. */
export interface DayPlan {
  date: ISODate;
  items: DayPlanItem[];
  /** Short brief, e.g. "Busy shift day — just the quiz and the Afterpay bill". */
  note?: string;
  mode?: "normal" | "low-energy" | "sick" | "busy" | "free";
  updatedAt: ISODateTime;
}

/** What Life (and Duet) know about how you like to work. Editable in the app and by Duet. */
export interface Profile {
  timezone: string;
  /** Local "HH:mm" */
  dayStart: string;
  dayEnd: string;
  quietStart: string;
  quietEnd: string;
  /** Fraction of free time Duet should plan (rest is slack). */
  capacityRatio: number;
  bestFocus: "morning" | "afternoon" | "evening";
  /** How check-ins sound: gentle (default), direct, or quiet (no check-ins, just the lists). */
  checkinStyle: "gentle" | "direct" | "quiet";
  /** Which kinds of email Duet should act on. */
  emailImportance: { payments: boolean; calendar: boolean; personal: boolean; uni: boolean; asks: boolean };
  /** Free text: anything Duet should know about you (work, units, routines, people). */
  about: string;
  /** Your Discord user ID and names, for the Tamarin inbox. */
  discord?: { userId: string; names: string[]; channels: string[] };
}

export const defaultProfile: Profile = {
  timezone: "Australia/Melbourne",
  dayStart: "08:00",
  dayEnd: "22:00",
  quietStart: "22:30",
  quietEnd: "07:30",
  capacityRatio: 0.65,
  bestFocus: "morning",
  checkinStyle: "gentle",
  emailImportance: { payments: true, calendar: true, personal: true, uni: true, asks: true },
  about: "",
};

/** An ambiguity waiting on you ("What time is the BBQ?"), shown under "Up in the air". */
export interface OpenQuestion {
  id: ID;
  question: string;
  /** Why it matters / what it affects. */
  context?: string;
  /** When the answer starts to matter. */
  relevantBy?: ISODateTime;
  options?: string[];
  relatedId?: ID;
  source: Source;
  status: "open" | "answered" | "dismissed";
  answer?: string;
  createdAt: ISODateTime;
}

/** A message for Duet to look at (e.g. a team Discord message forwarded by Tamarin). */
export interface InboxItem {
  id: ID;
  source: Source;
  from: string;
  text: string;
  channel?: string;
  url?: string;
  at: ISODateTime;
  /** Mentions you / replies to you. */
  aboutMe: boolean;
  status: "new" | "handled";
  /** What Duet did with it. */
  outcome?: string;
}

export type EntityType = "task" | "project" | "question" | "inbox" | "dayplan" | "profile";

/** Every mutation is a Change so it can be reviewed and undone. */
export interface Change {
  id: ID;
  at: ISODateTime;
  actor: "you" | "duet" | "system";
  entityType: EntityType;
  entityId: ID;
  op: "create" | "update" | "delete";
  before?: unknown;
  after?: unknown;
  reason?: string;
  /** proposed = waiting in Review; applied = live; reverted = undone. */
  status: "proposed" | "applied" | "rejected" | "reverted";
  /** Groups changes made together (one Duet tool call, one app action). */
  batchId?: ID;
}
