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
export const PLAN_CHAT_GUIDE_IDS = [
  "steps",
  "words",
  "screen",
  "ask",
  "brief",
  "writing",
  "edit",
  "swap",
  "review",
  "starts",
  "panel",
  "rules",
  "phone",
  "setup",
  "answers",
] as const;
const [steps, words, screen, ask, brief, writing, edit, swap, review, starts, panel, rules, phone, setup, answers] = PLAN_CHAT_GUIDE_IDS;

/** Approve's one-way warning: said before the decisions, and again where you press it. */
const APPROVE_WARNING =
  "**Approve can't be undone.** Maya's current block moves to the archive now: its logs stay, but it can't go live again. Planning ahead? Press *Save as draft*, then *Activate now* when the current block ends.";

const en: ProgramsGuide = {
  title: "Plan chat",
  sub: "Ask about a member, have the AI draft their next block or week, change it by hand, and approve it, all in one conversation.",
  crumbs: ["Guide", "Plan chat"],
  onThisPage: "On this page",
  intro:
    "*Plan* is a chat about one member at a time. Ask a question and you get an answer. Ask for a block or a week and the AI writes a draft beside the chat; you change what you like, then approve it. **Nothing the AI writes reaches the member until you approve it.**",
  sections: [
    {
      id: steps,
      h: "Plan Maya's next block",
      blocks: [
        { p: "The whole job, start to finish. Maya is a sample member, and every step works the same on a phone." },
        {
          steps: [
            { h: "Open *Plan* and pick the member", p: "*Plan* is in the sidebar. It opens on *Who are we planning for?*, with the members who need a plan first." },
            { h: "Ask for the block", p: "Tap *Plan next block*, then *Plan Maya's next block*, or type the request in your own words. A brief opens in the chat." },
            {
              h: "Check the brief, then press *Draft 6 weeks*",
              p: "Check the weeks, the start date and the focus. The button shows your number of weeks. Writing takes a few minutes (about 4 for 6 weeks), and you can leave while it writes.",
            },
            {
              h: "Change what you like",
              p: "Ask for a change in the chat, for example “Lighter squats in week 3”, or press *Edit* on the draft and change it by hand. Each AI change makes a new version (v2, v3…); a run of hand edits saves as one.",
            },
            { h: "Press *Review & approve*", p: "The review card opens in the chat. Read its checks; *Go to week 3* opens a week that has one." },
            {
              h: "Press *Approve* or *Save as draft*",
              p: "*Approve* makes it live now, and **it can't be undone**: Maya's current block moves to the archive at once. *Save as draft* keeps it as a program Maya can't see yet; press *Activate now* when the current block ends.",
            },
          ],
        },
        {
          p: "On a phone the member list is behind the chats button, and the draft opens as a sheet over the chat. A brief you haven't sent stays in that browser tab only.",
        },
      ],
    },
    {
      id: words,
      h: "Words in this guide",
      blocks: [
        {
          defs: [
            { dt: "Brief", dd: "The form the AI writes from: weeks, start date, focus and rules. Nothing is sent until you press its button." },
            { dt: "Draft", dd: "What the AI wrote. Each AI change makes a new version: v1, v2, v3… The *Draft* button in the chat header opens it and shows its version, for example *Draft v2*." },
            { dt: "Draft program", dd: "A draft you saved with *Save as draft*, or a block you built yourself. It's a program now, but the member can't see it until you activate it." },
            { dt: "Live", dd: "The program the member sees in the portal and logs. A member has one live program; when a new one goes live, the old one moves to the archive." },
            { dt: "Pin", dd: "The status line at the top of the chat: writing, ready to review, or live." },
          ],
        },
      ],
    },
    {
      id: screen,
      h: "The screen",
      blocks: [
        { p: "Each member has one conversation, shared with *Draft chat* on their member page. Members who need a plan come first in the list." },
        {
          fig: "plan-screen",
          caption:
            "The plan chat with a draft open (sample member). On a wide screen the three parts sit side by side. On a narrow screen the member list folds into a drawer behind the chats button and the draft opens over the chat, so this picture stacks them.",
          key: [
            "**Members.** Who needs a plan comes first. Each row says where that member stands.",
            "**The header.** The member, *Programs*, the *Draft* button and ⋯.",
            "**The pin.** Where things stand now: writing, ready to review, or live.",
            "**The conversation.** Your messages, answers, briefs, draft cards and decisions.",
            "**The message box.** With the model menu and *Paste notes*.",
            "**The draft.** Versions, *Undo*, *Edit*, week tabs and *Review & approve*.",
          ],
        },
      ],
    },
    {
      id: ask,
      h: "Ask, or plan",
      blocks: [
        {
          fig: "plan-flow",
          caption: "The life of a draft. Nothing is sent until you press the brief's button, changing the draft is optional, and nothing reaches the member until you approve.",
        },
        {
          defs: [
            {
              dt: "A question gets an answer",
              dd: "“Which sessions did Maya miss this block?” You get an answer and nothing changes. *Draft instead* under the answer turns the same words into a brief.",
            },
            {
              dt: "A plan request opens a brief",
              dd: "“Plan Maya's next block”, “Draft week 4”, or a starter such as *Plan next block*. *Just ask* sends the same words as a question instead.",
            },
            {
              dt: "With a draft open, you talk about the draft",
              dd: "A question about it is marked *Answer only · draft unchanged*. A change comes back as a proposal: *Build* makes the next version, *Adjust* puts your words back so you can rewrite them, and *Not this* leaves it unbuilt.",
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
          p: "The brief is the form the AI writes from. Change it in the chat; nothing is sent until you press its button: *Draft 6 weeks*, *Draft week 4* or *Fill W4–W6*.",
        },
        {
          fig: "plan-brief",
          caption: "A block brief. Sessions a week and training days come from the member's profile and can't be changed here (sample member).",
        },
        {
          defs: [
            {
              dt: "From the logs",
              dd: "The figures at the top come from the live block: the top lift's change, sessions done and the average RPE. The AI itself reads the last 8 weeks of logs; *What the AI reads* lists them.",
            },
            {
              dt: "Weeks and start date",
              dd: "Block length (2–12 weeks) with − / +, then *Same every week* or *A/B weeks*. *Starts* is always a Monday; approving carries it to *Plans to start* on the review card.",
            },
            { dt: "Schedule", dd: "*Sessions a week* and *Training days* come from the member's profile and can't be changed here. *Edit profile* changes them." },
            { dt: "Progression scheme", dd: "Sets the shape of the weeks. Not sure? Leave it on *The AI picks*." },
            { dt: "Focus and notes", dd: "Tap the focus chips, then add a note in *Anything else*. Tick *Keep this as the block's direction* to keep it for later weekly drafts." },
            {
              dt: "Coaching rules and templates",
              dd: "Your templates are chips under *Rules to follow*. *Read rules* lists what's on, plus the rules every draft for this member gets. *Manage templates* edits your own. The member's limitations always apply.",
            },
          ],
        },
        {
          aside: "A **week brief** drafts the next week of the live block. A **fill brief** writes the weeks still empty; weeks you wrote and logged weeks stay as they are.",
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
              dt: "How long",
              dd: "A few minutes. The brief shows the estimate before you send it: about 4 min for 6 weeks. Every week arrives at once, so the draft card fills when it's done.",
            },
            { dt: "The pin shows progress", dd: "At the top of the chat: `Writing the next block`, with *Cancel*." },
            {
              dt: "You can leave",
              dd: "The draft is written on the server. Work on another member, or another page: a notice says `Maya's draft is ready` (*Review*) or that it failed. The member's row in the list changes too.",
            },
            { dt: "Cancel", dd: "Nothing is saved and your brief stays, ready to send again." },
            {
              dt: "If it fails",
              dd: "The card says why. *Try again* sends the brief again; *Change the brief* reopens it. If the AI service didn't answer, *Retry with …* uses a stronger model for that one retry. Your model choice doesn't change.",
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
          p: "The draft opens beside the chat with a tab for each week, and *Plan* for the block's phases. Tap a prescription to read it in plain words: `5 sets × 5 reps at 100 kg · RPE 7`.",
        },
        {
          fig: "plan-edit",
          caption: "Editing a draft. Sets change with − / +, the other figures are boxes you type in, and the changed row is tinted (sample draft).",
        },
        {
          list: [
            "Press *Edit*. Each row's figures become boxes: sets, reps, load, RPE and rest. *Details*, the arrow at the end of the row, opens the rest: the exercise, each set and the cue.",
            "Hand edits in a row make **one** new version, not one each. *Undo* at the top of the draft takes them back one at a time, and the chat gets a line saying what changed.",
            "*Undo* empties once the AI builds a newer version. To go back after that, open the older version from the version button beside the draft's name and press *Restore this version*. It comes back as the next version.",
            "Changed rows get a flat tint and say what they were: `changed · was 4 × 8`.",
            "Week tools: *Copy this week to…*, *Deload this week* (the member's deload rule) and *Auto-place* (spreads sessions over the member's training days).",
            "*Edits apply to* starts on *This week only*. Pick *This week and later* to send swaps, and added or removed exercises and sessions, to the later weeks too. Sets and loads stay in their week.",
          ],
        },
        {
          aside: "Only the newest version can be edited, and editing pauses while the chat answers or a version builds. An approved or rejected draft is read-only.",
        },
      ],
    },
    {
      id: swap,
      h: "Change one exercise",
      blocks: [
        {
          defs: [
            {
              dt: "By hand",
              dd: "Press *Edit*, then *Details* on the row (the arrow at its end). Pick another exercise in the *Exercise* box at the top. It's saved as soon as you pick, as a new version with *Undo*.",
            },
            {
              dt: "In the chat",
              dd: "Type the change, for example “Swap the RDL for hip thrusts”. The AI answers with a proposal; press *Build · makes v4* (the number is the next version) to build it.",
            },
            { dt: "In every week", dd: "By hand, set *Edits apply to* to *This week and later* first. In the chat, say so: “in every week”." },
          ],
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
          caption: "The review card for v3, after one hand edit. The four figures compare the draft's Week 1 with the last week of the live block (sample draft).",
        },
        {
          defs: [
            {
              dt: "At a glance",
              dd: "Four counts of exercises: *Kept*, *Added*, *Removed* and *Changed*. They compare the new Week 1 with the last week of the block the member is on now.",
            },
            { dt: "Since the last version", dd: "What changed since the version before, here *Since v2*. *Compare* shows the two versions side by side on the draft." },
            {
              dt: "Checks",
              dd: "Sessions against the member's sessions a week, push against pull, the hardest RPE, working sets, and a missing deload. *Go to week 3* opens a week that has a check.",
            },
          ],
        },
        { aside: APPROVE_WARNING },
        {
          defs: [
            {
              dt: "Approve",
              dd: "The draft goes live now, with Week 1 on the *Plans to start* date, and the member's current block moves to the archive. **If that block still has days left, approving ends it now**, and the member has nothing to log until Week 1 starts. The card warns you before you press it. After you approve, the card says: “Live. Maya sees week 1 in the portal now. Strength II moved to the archive. Week 1 starts Mon 28 Dec.”",
            },
            {
              dt: "Save as draft",
              dd: "Keeps it as a program the member can't see yet: a draft program. The current block stays live. When the new one should start, press *Activate now* on the card and pick the day Week 1 starts. Activating ends the current block at once, so do it when that block is over.",
            },
            { dt: "Reject", dd: "Tap what's wrong and add a note if you like; later drafts learn from it. *Draft again* reopens the brief." },
          ],
        },
        {
          fig: "plan-approve",
          caption:
            "What Approve does to the calendar. Approve on the old block's last day and nothing is cut. Approve on the Thursday before and its last 4 days are cut, with no sessions until Monday; the card warns you first (sample dates).",
        },
        {
          aside:
            "A **week** or **fill** draft is written straight into the live program: the button reads *Apply v2 to week 4* or *Apply: rewrite W4–W6*. **The member sees it as soon as you press it**, so check it first.",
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
              dd: "*Reuse a block › Copy … and move the loads up*: the same weeks and sessions, working weights up 2.5% (rounded to the nearest 0.5 kg), and the same RPE targets. It copies the live block, or the newest archived one when nothing is live.",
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
          p: "*Programs* in the chat header lists every program the member has: live first, then draft programs and the archive. Pick one and it opens beside the chat. So does *Open program* on a line in the chat.",
        },
        {
          fig: "plan-panel",
          caption: "A live program open beside the chat, with its ⋯ menu open. Week 3 has logs, so Remove week 3 is greyed out, and a live program can't be deleted (sample member).",
        },
        {
          list: [
            "Edit it as on the program page; edits wait in the save bar. *Save changes* makes the next version, and **on a live program the member sees your saved changes at once**.",
            "Here *Edits apply to* starts on *W3 and later*, not *This week only* as on a draft: swaps, and added or removed exercises and sessions, go to the later weeks the member hasn't finished. Logged sessions keep theirs. Pick *W3 only* to change one week.",
            "A live program has its *Direction* (every weekly draft follows it) and *Fill remaining weeks with AI*, which opens a fill brief in the chat.",
            "The ⋯ menu: *Add a week*, *Remove week 3*, *Mark as an example…* and *Delete program…*. You can't remove a week that has logs, or a week before one (the menu says *Logged weeks stay*), and you can't delete a live program: activate another one first.",
            "*Change*, after *Week 1 started…* under the name, moves a live program's start date.",
            "*Deload rule*, by the week tools, shows or changes the member's rule. *More on the program page* opens the full page, with the whole log history.",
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
            "The member list sits behind the chats button at the top left.",
            "The draft opens as a sheet over the chat. *Hide draft* goes back to the chat; the *Draft* button in the header, shown as just its version (*v2*), opens it again.",
            "*Programs* moves into the ⋯ menu while the *Draft* button is in the header, so the member's name still fits.",
            "On the review card, the decision buttons stay at the bottom of the screen while you read on a phone taller than about 700 px. On a shorter phone, scroll to the end of the card.",
            "A brief you haven't sent lives in that browser tab only.",
          ],
        },
      ],
    },
    {
      id: setup,
      h: "Turn it on, the model, Clear chat",
      blocks: [
        {
          defs: [
            {
              dt: "Turn it on",
              dd: "An admin turns it on in *Settings › Features › Plan chat*. Working alone? You're the admin. Then every trainer sees *Plan* in the sidebar; the program builder and *Generate* stay as they are.",
            },
            {
              dt: "The model",
              dd: "The default model is fine, so you can skip this. The menu under the message box lists the models, with a tick on the one in use; *Thinking effort*, in its submenu, sets how hard the AI thinks. Your choice is kept on this device.",
            },
            {
              dt: "Clear chat",
              dd: "In the ⋯ menu. It removes the messages and tells you what stays: the draft and its versions, the member's programs and your rules.",
            },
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
              ["“Plan isn't in my menu.”", "Plan chat is off. An admin turns it on in *Settings › Features › Plan chat*. Working alone? You're the admin."],
              ["“The draft failed.”", "Its card says why. *Try again*, or *Change the brief* first. If the AI service didn't answer, *Retry with …* tries a stronger model once."],
              ["“It's taking a long time.”", "A 6-week block takes about 4 minutes. You can leave: a notice says when it's ready. *Cancel* in the pin stops it and keeps your brief."],
              [
                "“I approved too early.”",
                "Approve can't be undone, and the old block can't go live again; its logs stay in the archive. If the member now has days with nothing to log, open the new block from *Programs* and press *Change* after *Week 1 starts…* to move Week 1 earlier, to today if you like.",
              ],
              [
                "“My member starts on Tuesdays.”",
                "The brief and the review card take a Monday. For another day, press *Save as draft*, then *Activate now*: *Week 1 starts on* takes any day. A live block's start moves with *Change* in the program panel.",
              ],
              [
                "“Approve didn't make it live.”",
                "The card says *Approved, but it didn't go live* and why. Press *Activate now*. *Save as draft* never goes live; a week or fill draft is written into the live program instead.",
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
