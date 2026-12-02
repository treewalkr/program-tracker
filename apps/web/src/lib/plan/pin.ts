import type { GenerationDto, ProgramDto } from "$lib/api/types";
import { approvedDraftVersion } from "$lib/generateForm";
import { revisionChain } from "$lib/generation";

/**
 * The plan chat's pin: the one status line above the thread (and on the landing), as the mock's
 * banner at the top of each member's chat. First match wins:
 * - a build or a draft being written (Watch progress, Cancel);
 * - the newest AI draft waiting for review (Review);
 * - a draft program, AI-approved or made by hand, not active yet (Open program, Activate);
 * - a draft cancelled on this visit, its brief kept (no action);
 * - the live program (Open program), compact once the chat has messages.
 * Pure, so the order is tested without a page.
 */

export type PinKey = "build" | "writing" | "ready" | "approved" | "draft" | "cancelled" | "live";

export interface PlanPin {
  key: PinKey;
  /** waiting = amber, done = green, quiet = gray (DraftBanner's tones). */
  tone: "waiting" | "done" | "quiet";
  title: string;
  /** null = a compact pin (the title alone). */
  text: string | null;
  /** The program Open program and Activate act on. */
  program: ProgramDto | null;
}

export interface PinInput {
  firstName: string;
  /** A version being built from a proposal: the version it makes. */
  building: { next: number } | null;
  /** The draft being written from a brief, and the words for what it writes ("the next block", "week 4"). */
  writing: { what: string } | null;
  /** The newest written AI draft (the one the chat revises). */
  target: GenerationDto | null;
  gens: readonly GenerationDto[];
  programs: readonly ProgramDto[];
  /** A draft cancelled on this visit, with no newer draft since. */
  cancelled: boolean;
  /** The chat has messages: the live pin is compact. */
  busy: boolean;
}

const BACKGROUND = "It keeps going even if you switch members.";

/** The draft program the pin offers to activate: the newest one made after the live program went live (an older one is stale). */
export function draftProgram(programs: readonly ProgramDto[]): ProgramDto | null {
  const live = programs.find((p) => p.status === "active") ?? null;
  const since = live ? (live.activatedAt ?? live.createdAt) : "";
  return [...programs].filter((p) => p.status === "draft" && p.createdAt > since).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

export function planPin(i: PinInput): PlanPin | null {
  if (i.building) {
    return { key: "build", tone: "waiting", title: `Building v${i.building.next}`, text: `The change is being built in the background. ${BACKGROUND}`, program: null };
  }
  if (i.writing) {
    return { key: "writing", tone: "waiting", title: `Writing ${i.writing.what}`, text: `The AI draft is written in the background. ${BACKGROUND}`, program: null };
  }
  if (i.target) {
    const t = i.target;
    const v = revisionChain([...i.gens], t.id).length;
    const text =
      t.kind === "week"
        ? `${i.firstName}'s week ${t.targetWeek ?? ""} is waiting for your review.`.replace(" week  ", " week ")
        : t.kind === "fill"
          ? `${i.firstName}'s fill is waiting for your review.`
          : `${i.firstName}'s next block is waiting for your review.`;
    return { key: "ready", tone: "waiting", title: `Draft v${v} ready`, text, program: null };
  }
  const draft = draftProgram(i.programs);
  if (draft) {
    const v = approvedDraftVersion([...i.gens], draft.id);
    const isAi = i.gens.some((g) => g.approvedProgramId === draft.id);
    return isAi
      ? {
          key: "approved",
          tone: "waiting",
          title: v ? `v${v} approved, not active` : "Approved, not active",
          text: `“${draft.name}”: ${i.firstName} can't see it yet, and new drafts can't build on it until you activate it.`,
          program: draft,
        }
      : {
          key: "draft",
          tone: "waiting",
          title: `“${draft.name}” · draft, not active`,
          text: `Made by hand. ${i.firstName} can't see it yet, and new drafts can't build on it until you activate it.`,
          program: draft,
        };
  }
  if (i.cancelled) return { key: "cancelled", tone: "quiet", title: "Generation cancelled", text: "Nothing was drafted. Your brief is kept.", program: null };
  const live = i.programs.find((p) => p.status === "active") ?? null;
  if (live) {
    return {
      key: "live",
      tone: "done",
      title: `“${live.name}” is live`,
      text: i.busy ? null : `${i.firstName} can see it now. New drafts build on it.`,
      program: live,
    };
  }
  return null;
}
