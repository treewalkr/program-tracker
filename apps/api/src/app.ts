import { Elysia } from "elysia";
import { cors } from "@elysiajs/cors";
import { openapi } from "@elysiajs/openapi";
import { z } from "zod";
import { KNOWN_PROVIDERS, AiProviderConfig } from "@pt/shared";
import { aiRoutes } from "./routes/ai";
import { importRoutes } from "./routes/imports";
import { vocabularyRoutes } from "./routes/vocabulary";
import { roleLabelRoutes } from "./routes/role-labels";
import { llmFeedbackRoutes } from "./routes/llm-feedback";
import { coachingRuleRoutes } from "./routes/coaching-rules";
import { clientRoutes } from "./routes/clients";
import { hrProfileRoutes } from "./routes/hr-profiles";
import { assessmentRoutes } from "./routes/assessments";
import { programRoutes } from "./routes/programs";
import { exampleRoutes } from "./routes/examples";
import { logRoutes } from "./routes/logs";
import { exerciseRoutes } from "./routes/exercises";
import { schemeRoutes } from "./routes/schemes";
import { sessionTypeRoutes } from "./routes/session-types";
import { trainingGoalRoutes } from "./routes/training-goals";
import { modalityRoutes } from "./routes/modalities";
import { cardioTemplateRoutes } from "./routes/cardio-templates";
import { chainRoutes } from "./routes/chains";
import { promptTemplateRoutes } from "./routes/prompt-templates";
import { notificationRoutes } from "./routes/notifications";
import { clientMessageRoutes } from "./routes/client-messages";
import { preferenceRoutes } from "./routes/preferences";
import { chatRoutes } from "./routes/chat";
import { planRoutes } from "./routes/plan";
import { feedbackRoutes } from "./routes/feedback";
import { agentFeedbackRoutes } from "./routes/agent-feedback";
import { accountRoutes } from "./routes/account";
import { authRoutes } from "./routes/auth";
import { emailRoutes } from "./routes/email";
import { adminRoutes } from "./routes/admin";
import { teamRoutes } from "./routes/team";
import { publicRoutes } from "./routes/public";
import { portalRoutes } from "./routes/portal";
import { portalPermissionRoutes } from "./routes/portal-permissions";
import { trainerContext } from "./lib/trainer-context";
import { assertWritesDeclared } from "./lib/permissions";
import { requestLog } from "./lib/request-log";
import { validationErrors } from "./lib/validation-errors";
import { internalErrors } from "./lib/internal-errors";
import { API_BUILD } from "./lib/build";

const corsOrigins = (process.env.CORS_ORIGINS ?? "http://localhost:5173")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const TAGS = [
  { name: "health", description: "Liveness and provider discovery" },
  { name: "auth", description: "Google sign-in for invited trainers; every other /v1 route needs a session" },
  { name: "portal", description: "Client portal — a trainer's client signs in (Google or access link) to see this week and log sessions; its own cookie, never a trainer session" },
  { name: "public", description: "Unauthenticated, read-only data for the signed-out app (the login page's theme)" },
  { name: "admin", description: "Platform admin console — invite, disable and remove trainer accounts" },
  { name: "ai", description: "AI draft generation, audit trail, and approval gate" },
  { name: "chat", description: "Conversational surface — client Q&A and draft revision over chat" },
  { name: "plan", description: "Plan chat (behind the plan_chat flag) — the thread list beside a member's conversation" },
  { name: "client-messages", description: "Client-facing weekly messages — AI-drafted, trainer-approved, copy-to-LINE" },
  { name: "prompt-templates", description: "Reusable instruction template library" },
  { name: "clients", description: "Client management" },
  { name: "programs", description: "Versioned program documents and lifecycle" },
  { name: "examples", description: "Gold-standard program library used as AI few-shot examples" },
  { name: "logs", description: "Session logging and history aggregation" },
  { name: "exercises", description: "Exercise catalog" },
  { name: "schemes", description: "Periodization scheme library" },
  { name: "session-types", description: "Session type labels over the exercises/cardio formats: locked presets plus the trainer's own" },
  { name: "training-goals", description: "What a training block is for: locked presets plus the trainer's own" },
  { name: "chains", description: "Kinetic chains — trainer-maintained muscle-group sets" },
  { name: "notifications", description: "Phase-change signals and snooze" },
  { name: "preferences", description: "Distilled trainer/client style preferences" },
  { name: "email", description: "Public unsubscribe links from feedback emails (token in the link, no session)" },
  { name: "account", description: "The signed-in trainer's own settings (email notifications)" },
  { name: "team", description: "The owner's own team (behind the teams flag): members, invites by email, roles, its history; a member leaving" },
  { name: "agent", description: "Feedback auto-reply agent — bearer FEEDBACK_AGENT_TOKEN, no session; reads tickets, writes AI notes and replies" },
  { name: "feedback", description: "Feedback mode — trainer comments pinned to UI elements, exported for coding agents" },
];

// Bun's max idle timeout — a held chat-revise POST (deepseek + one validation
// retry can take 30-45s) must not be dropped by the default 30s idle timeout.
// assertWritesDeclared: the API refuses to start while a write route behind the trainer guard
// doesn't say which team capability it needs (an assistant would otherwise reach it).
export const app = assertWritesDeclared(new Elysia({ serve: { idleTimeout: 255 } })
  .use(cors({ origin: corsOrigins }))
  // x-request-id on every response; failed and slow requests logged for the feedback agent
  .use(requestLog)
  // 422s name the field (production Elysia otherwise sends only { type, on, found })
  .use(validationErrors)
  // any other unhandled error: a plain 500 with the request id, never the message, SQL or stack
  .use(internalErrors)
  .use(
    openapi({
      path: "/openapi",
      documentation: {
        info: {
          title: "Program Tracker API",
          version: "0.1.0",
          description:
            "REST API for the trainer app. Programs are versioned jsonb documents; logs are normalized rows; AI drafts are zod-gated and require trainer approval.",
        },
        tags: TAGS,
      },
      // routes that validate with zod (Standard Schema) still render in the spec
      mapJsonSchema: { zod: z.toJSONSchema },
    }),
  )
  .get("/health", () => ({ ok: true, service: "program-tracker-api", build: API_BUILD, time: new Date().toISOString() }), {
    detail: { summary: "Liveness probe", tags: ["health"] },
  })
  /** The API's build id, under /v1 so the web proxy reaches it (it only forwards /v1/*). */
  .get("/v1/meta", () => ({ build: API_BUILD }), {
    detail: { summary: "API build id", tags: ["health"] },
  })
  .use(authRoutes)
  // public: what the login page needs before anyone signs in
  .use(publicRoutes)
  // public: the token in an email's unsubscribe link is the credential
  .use(emailRoutes)
  // the feedback auto-reply agent: its own bearer token, never a session — so before the trainer guard
  .use(agentFeedbackRoutes)
  // the client portal: its own pt_client cookie and client guard, never a trainer session
  .use(portalRoutes)
  // everything below needs a signed-in trainer and only sees that trainer's data
  .use(trainerContext)
  /**
   * Which AI providers are usable right now. API keys are read server-side
   * only — the response carries config, never secrets.
   */
  .get("/v1/ai/providers", () => {
    // a turned-off provider is never offered (nor warned about as unconfigured)
    const providers = Object.values(KNOWN_PROVIDERS).filter((p) => !("disabled" in p && p.disabled)).map((p) => {
      const parsed = AiProviderConfig.parse(p);
      const id = p.id.toUpperCase();
      const models = process.env[`${id}_MODELS`]?.split(",").map((s) => s.trim()).filter(Boolean)
        ?? parsed.models;
      const model = process.env[`${id}_MODEL`] ?? models[0];
      // the env default may sit outside the listed models — keep it pickable
      const pickable = models.includes(model) ? models : [model, ...models];
      return {
        ...parsed,
        configured: p.id === "mock" || Boolean(process.env[p.apiKeyEnvVar]),
        model,
        models: pickable,
        baseUrl: process.env[`${id}_BASE_URL`] ?? parsed.baseUrl,
      };
    });
    return { providers };
  }, {
    // AI is the coach's workspace: a role without ai.use reads none of it (an assistant)
    requires: "ai.use",
    detail: {
      summary: "List configured AI providers",
      description: "Which providers have a server-side API key. The response carries config, never secrets.",
      tags: ["health"],
    },
  })
  .use(adminRoutes)
  .use(aiRoutes)
  .use(importRoutes)
  .use(vocabularyRoutes)
  .use(roleLabelRoutes)
  .use(llmFeedbackRoutes)
  .use(coachingRuleRoutes)
  .use(clientMessageRoutes)
  .use(preferenceRoutes)
  .use(chatRoutes)
  .use(planRoutes)
  .use(clientRoutes)
  .use(portalPermissionRoutes)
  .use(hrProfileRoutes)
  .use(assessmentRoutes)
  .use(programRoutes)
  .use(exampleRoutes)
  .use(logRoutes)
  .use(exerciseRoutes)
  .use(schemeRoutes)
  .use(sessionTypeRoutes)
  .use(trainingGoalRoutes)
  .use(modalityRoutes)
  .use(cardioTemplateRoutes)
  .use(chainRoutes)
  .use(promptTemplateRoutes)
  .use(notificationRoutes)
  .use(feedbackRoutes)
  .use(accountRoutes)
  .use(teamRoutes));

export type App = typeof app;
