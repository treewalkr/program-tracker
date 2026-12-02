import type { Locale } from "$lib/portal/messages";
import type { GuideFig, ProgramsGuide } from "./programsWeeks";

/** The guide's drawn figures (one component each on its page). */
export type PlanChatFig = Extract<GuideFig, `plan-${string}`>;

/**
 * The "Plan chat" guide: one conversation per member where you ask about their
 * training, brief the AI, edit its draft and approve it. The feature is large,
 * so drawn figures carry most of it and the text stays short. Same block format
 * as Programs & weeks; trainer buttons stay in English.
 */
export const PLAN_CHAT_GUIDE_IDS = ["start", "ask", "brief", "writing", "edit", "review", "starts", "panel", "rules", "phone", "answers"] as const;
const [start, ask, brief, writing, edit, review, starts, panel, rules, phone, answers] = PLAN_CHAT_GUIDE_IDS;

const en: ProgramsGuide = {
  title: "Plan chat",
  sub: "Ask about a member, have the AI draft their next block or week, change it by hand, and approve it, all in one conversation.",
  crumbs: ["Guide", "Plan chat"],
  onThisPage: "On this page",
  intro:
    "*Plan* is a chat about one member at a time. Ask a question and you get an answer. Ask for a block or a week and the AI writes a draft beside the chat; you change what you like, then approve it. **Nothing reaches the member until you approve a draft.**",
  sections: [
    {
      id: start,
      h: "Turn it on and find it",
      blocks: [
        {
          p: "Plan chat is off until an admin turns it on in *Settings › Features › Plan chat*. Once it's on, every trainer sees *Plan* in the sidebar. The program builder and *Generate* stay as they are.",
        },
        { p: "*Plan* opens on *Who are we planning for?* Pick a member. Members who need a plan come first." },
        {
          fig: "plan-screen",
          caption: "The plan chat on a wide screen, with a draft open. On a smaller screen the member list folds into a drawer behind the chats button (sample member).",
        },
      ],
    },
    {
      id: ask,
      h: "Ask, or plan",
      blocks: [
        {
          p: "Each member has one conversation, shared with *Draft chat* on their member page. *Clear chat* in the ⋯ menu removes the messages; it tells you what stays: the draft and its versions, the member's programs and your rules.",
        },
        {
          fig: "plan-flow",
          caption: "The life of a draft. Nothing is sent until you press the brief's button, and nothing reaches the member until you approve.",
        },
        {
          defs: [
            {
              dt: "A question gets an answer",
              dd: "“Which sessions did Maya miss this block?” You get an answer and nothing changes. *Draft instead* under it turns the same words into a brief.",
            },
            {
              dt: "A plan request opens a brief",
              dd: "“Plan Maya's next block”, “Draft week 4” or a chip like *Plan next block*. The brief is the next section. *Just ask* sends the same words as a question instead.",
            },
            {
              dt: "With a draft open, you talk about the draft",
              dd: "A question about it is marked *Answer only · draft unchanged*. A change comes back as a proposal: *Build* makes the next version, *Adjust* puts your words back to rewrite, *Not this* leaves it unbuilt.",
            },
            {
              dt: "Pick the model",
              dd: "The menu under the message box works as on *Generate*: a tick marks the model, and *Thinking effort* sits in its submenu. Your pick is kept on this device.",
            },
          ],
        },
      ],
    },
    {
      id: brief,
      h: "The brief",
      blocks: [
        {
          p: "A brief is what the AI writes from. You change it in the chat, and nothing is sent until you press its button: *Draft 6 weeks*, *Draft week 4* or *Fill W4–W6*.",
        },
        {
          fig: "plan-brief",
          caption: "A block brief. Sessions a week and training days come from the member's profile and can't be changed here (sample member).",
        },
        {
          defs: [
            { dt: "From the logs", dd: "The figures at the top: lift changes, sessions done and average RPE from the block before." },
            { dt: "Weeks and start date", dd: "Block length (2–12 weeks) as − / +, *Same every week* or *A/B weeks*, and *Starts*, a Monday. Approving carries the date to *Plans to start*." },
            { dt: "Schedule", dd: "*Sessions a week* and *Training days* are read-only, from the member's profile. *Edit profile* changes them." },
            { dt: "Scheme and evidence", dd: "*Progression scheme* sets the shape of the weeks. The evidence the AI reads folds open under *What the AI reads*." },
            { dt: "Focus and notes", dd: "Focus chips, then *Anything else* for a note. Tick *Keep this as the block's direction* to keep it for later weekly drafts." },
            {
              dt: "Coaching rules and templates",
              dd: "Your templates are chips under *Rules to follow*. *Read rules* lists what's on, plus the rules every draft for this member gets. *Manage templates* edits your own. The member's limitations always apply.",
            },
          ],
        },
        {
          aside:
            "A **week brief** drafts the live block's upcoming week. A **fill brief** writes the weeks still empty; your weeks and logged weeks stay as they are.",
        },
      ],
    },
    {
      id: writing,
      h: "While it writes",
      blocks: [
        {
          defs: [
            {
              dt: "The pin shows progress",
              dd: "At the top of the chat: `Writing the next block`, with *Cancel*. Every week arrives at once, so the draft card fills when it's done.",
            },
            {
              dt: "You can leave",
              dd: "The draft is written on the server. Work on another member, or another page: a notice says `Maya's draft is ready` (*Review*) or that it failed. The member's row in the list changes too.",
            },
            {
              dt: "Cancel",
              dd: "Nothing is saved and your brief stays, ready to send again.",
            },
            {
              dt: "If it fails",
              dd: "The card says why. *Try again* sends the brief again; *Change the brief* reopens it. After a provider error, *Retry with …* uses a stronger model for that retry only. Your model pick doesn't change.",
            },
          ],
        },
      ],
    },
    {
      id: edit,
      h: "Edit the draft",
      blocks: [
        {
          p: "The draft opens beside the chat with a tab for each week, and *Plan* for the block's phases. Tap a prescription to read it in plain words: `4 sets × 6 reps at 100 kg · RPE 7`.",
        },
        {
          fig: "plan-edit",
          caption: "Editing a draft. Sets change with − / +, the other figures are framed cells, and the changed row is tinted (sample draft).",
        },
        {
          list: [
            "**Press *Edit*.** Each row's figures become cells: sets, reps, load, RPE and rest. *Details* opens the rest of the row.",
            "**Every change is a new version**, with *Undo* at the top of the draft. The chat gets a line saying what changed.",
            "**Changed rows get a flat tint** and say what they were: `changed · was 4 × 8`.",
            "**Week tools:** *Copy this week to…*, *Deload this week* (the member's deload rule) and *Auto-place* (spreads sessions over the member's training days). *Edits apply to* sends structure edits to the later weeks too.",
            "**Restore:** open an older version from the version picker and press *Restore this version*. It comes back as the next version.",
          ],
        },
        {
          aside: "Only the newest version can be edited, and editing pauses while the chat answers or a version builds. An approved or rejected draft is read-only.",
        },
      ],
    },
    {
      id: review,
      h: "Review and approve",
      blocks: [
        { p: "*Review & approve*, at the foot of the draft or as a chip under it, puts the review card in the chat." },
        {
          fig: "plan-review",
          caption: "The review card. The figures compare Week 1 with the last week of the live block (sample draft).",
        },
        {
          defs: [
            { dt: "At a glance", dd: "*Kept*, *Added*, *Removed* and *Changed*, against the block the draft builds on: its Week 1 against that block's last week." },
            { dt: "Since the last version", dd: "What changed since the version before, with *Compare*." },
            { dt: "Checks", dd: "Sessions against the member's sessions a week, push against pull, the hardest RPE, working sets, a missing deload. *Go to week 3* jumps to a week with a check." },
          ],
        },
        {
          defs: [
            {
              dt: "Approve",
              dd: "The draft goes live now. Week 1 starts on the *Plans to start* date, and the live program moves to the archive with its logs.",
            },
            { dt: "Save as draft", dd: "Approves it without going live. *Activate now* makes it live later." },
            {
              dt: "Reject",
              dd: "Tap what's wrong and add a note if you like; later drafts learn from it. *Draft again* reopens the brief.",
            },
          ],
        },
        {
          fig: "plan-approve",
          caption: "What Approve does to the calendar. If the live block still has days left, the card warns that approving ends it now (sample dates).",
        },
        {
          aside:
            "A **week** or **fill** draft is written into the live program: the button reads *Apply v2 to week 4* or *Apply: rewrite W4–W6*, and the member sees it at once.",
        },
      ],
    },
    {
      id: starts,
      h: "Other ways to start a block",
      blocks: [
        { p: "Not every block needs the AI. Each of these makes a draft program; nothing goes live until you activate it." },
        {
          defs: [
            {
              dt: "A blank draft",
              dd: "*Start from a blank draft*: empty weeks in the member's sessions a week, built by hand beside the chat. It stays on this device until you save it: *Save as draft*, or *Save & fill with AI* for the weeks after it.",
            },
            {
              dt: "Copy the last block",
              dd: "*Reuse a block › Copy … and move the loads up*: the same weeks and sessions, working weights up 2.5% on the 0.5 kg grid, the same RPE targets.",
            },
            {
              dt: "An example program",
              dd: "*Start from an example* lists the examples that fit the member's goal, level and days. *Copy as a draft* puts it on the member's own training days.",
            },
            {
              dt: "A saved scheme",
              dd: "*Compare periodization schemes* shows yours and the presets week by week. *Use this* opens a blank draft on that scheme.",
            },
            { dt: "Your own notes", dd: "*Paste notes* by the message box turns a plan you wrote into a draft you finish by hand." },
          ],
        },
      ],
    },
    {
      id: panel,
      h: "The program panel",
      blocks: [
        {
          p: "*Programs* in the chat header lists every program the member has, live first, then drafts and the archive. Pick one and it opens beside the chat. So does *Open program* on a line in the chat.",
        },
        {
          fig: "plan-panel",
          caption: "A live program open beside the chat. Edits wait in the save bar until you press Save changes (sample member).",
        },
        {
          list: [
            "**Edit it as on the program page.** *Save changes* makes the next version; on a live program the member's portal updates.",
            "**A live program** has its *Direction* (every weekly draft follows it) and *Fill remaining weeks with AI*, which opens a fill brief in the chat.",
            "**The ⋯ menu:** *Add a week*, *Remove week 3* (logged weeks stay), *Mark as an example…* and *Delete program…*.",
            "**The week tools** as on a draft, plus *Deload rule* to see or change the member's rule.",
            "*More on the program page* opens the full page, with the whole log history.",
          ],
        },
      ],
    },
    {
      id: rules,
      h: "Coaching rules",
      blocks: [
        {
          defs: [
            {
              dt: "Remember this for next time?",
              dd: "Under a version the AI built from your change. It learns a rule from that change and shows it as a card.",
            },
            {
              dt: "Note on this",
              dd: "Select words in a reply or a draft's text. Say what's off and what instead, and whether it should apply again. A note on the newest draft can make the next version with just that change.",
            },
            {
              dt: "Keep or dismiss a rule card",
              dd: "*Keep for Maya*, *Keep for all members*, *Edit wording* or *Dismiss*. Nothing changes in later drafts until you keep it.",
            },
            { dt: "Read rules", dd: "On a brief, *Read rules* lists the member's rules. Edit, retire, delete or add one there." },
          ],
        },
      ],
    },
    {
      id: phone,
      h: "On a phone",
      blocks: [
        {
          fig: "plan-phone",
          caption: "The same chat on a phone: the chat, the draft as a sheet over it, and the ⋯ menu with Programs (sample member).",
        },
        {
          list: [
            "**The member list** sits behind the chats button at the top left.",
            "**The draft opens as a sheet** over the chat. *Hide draft* goes back to the chat; the draft button in the header (*v2*) opens it again.",
            "**Programs moves into the ⋯ menu** while the draft button shares the header, so the member's name still fits.",
            "**On the review card**, the decision buttons stay at the bottom of the screen while you read.",
          ],
        },
      ],
    },
    {
      id: answers,
      h: "Quick answers",
      blocks: [
        {
          table: {
            head: ["What happened", "What to do"],
            rows: [
              ["“Plan isn't in my menu.”", "Plan chat is off. Ask your admin to turn it on in *Settings › Features › Plan chat*."],
              ["“The draft failed.”", "Its card says why. *Try again*, or *Change the brief* first. After a provider error, *Retry with …* tries a stronger model once."],
              [
                "“Approve didn't make it live.”",
                "The card says *Approved, but it didn't go live* and why. Press *Activate now*. *Save as draft* never goes live; a week or fill draft is applied to the live program instead.",
              ],
              [
                "“My unsent brief.”",
                "A brief lives in this browser tab until you send it. Switching members keeps it; leaving the chat with changes asks first. A cancelled draft keeps its brief too.",
              ],
              ["“I can't edit the draft.”", "Only the newest version can be edited, and not while a reply or a version is on its way. Approved and rejected drafts are read-only: *Draft again*."],
              ["“Where's my half-built blank draft?”", "It's kept on this device until you save it. Open the member's chat: *A draft you started by hand* offers *Open it*."],
              ["“I cleared the chat. Are the drafts gone?”", "No. *Clear chat* removes the messages only. Drafts, programs and rules stay."],
            ],
          },
        },
      ],
    },
  ],
};

// The Thai pass follows the user's approval of the English.
const th: ProgramsGuide = en;

export const PLAN_CHAT_GUIDE: Record<Locale, ProgramsGuide> = { en, th };
