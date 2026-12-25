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
            { dt: "Training goal", dd: "What the block is for. It starts on the live block's goal: pick another, type a new one or choose *No goal*. Week and fill briefs follow their program's goal." },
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
            "*Training goal* is saved as soon as you pick it. It isn't a new version, and the member doesn't see it.",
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
              [
                "“It won't apply my week draft.”",
                "The message says why. A week with a logged session stays as it is, so a draft can't replace it. If the program was saved after the draft was written, draft the week again.",
              ],
              ["“Where's my half-built blank draft?”", "It's kept on this device until you save it. Open the member's chat: *A draft you started by hand* offers *Open it*."],
              ["“I cleared the chat. Are the drafts gone?”", "No. *Clear chat* removes the messages only. Drafts, programs and rules stay."],
            ],
          },
        },
      ],
    },
  ],
};

/** Approve's one-way warning in Thai: before the decisions, and again where you press it. */
const APPROVE_WARNING_TH =
  "**อนุมัติแล้วย้อนกลับไม่ได้** ระบบจะเก็บบล็อกปัจจุบันของ Maya เข้าคลังทันที บันทึกยังอยู่ครบ แต่บล็อกนั้นกลับมาใช้งานอีกไม่ได้ ถ้ายังไม่ถึงเวลาเริ่มบล็อกใหม่ ให้กด *Save as draft* ไว้ก่อน แล้วค่อยกด *Activate now* ตอนบล็อกปัจจุบันจบ";

const th: ProgramsGuide = {
  title: "Plan chat",
  sub: "ถามเรื่องเมมเบอร์ ให้ AI ร่างบล็อกหรือสัปดาห์ถัดไป แก้เองตรงไหนก็ได้ แล้วอนุมัติ จบในแชทเดียว",
  crumbs: ["คู่มือ", "Plan chat"],
  onThisPage: "ในหน้านี้",
  intro:
    "*Plan* คือแชทเรื่องเมมเบอร์ทีละคน ถามอะไรก็ได้คำตอบ ขอบล็อกหรือสัปดาห์ AI ก็จะเขียนร่างไว้ข้างแชท คุณแก้ตรงไหนก็ได้ แล้วค่อยอนุมัติ **ร่างที่ AI เขียนจะไม่ถึงเมมเบอร์จนกว่าคุณจะอนุมัติ**",
  sections: [
    {
      id: steps,
      h: "วางแผนบล็อกถัดไปของ Maya",
      blocks: [
        { p: "นี่คือขั้นตอนทั้งหมดตั้งแต่ต้นจนจบ โดยใช้ Maya เป็นเมมเบอร์ตัวอย่าง ทุกขั้นทำบนมือถือได้เหมือนกัน" },
        {
          steps: [
            { h: "เปิด *Plan* แล้วเลือกเมมเบอร์", p: "*Plan* อยู่ในแถบด้านข้าง เปิดมาจะเจอหน้า *Who are we planning for?* โดยเมมเบอร์ที่ต้องมีแผนจะขึ้นก่อน" },
            { h: "ขอบล็อก", p: "กด *Plan next block* แล้วกด *Plan Maya's next block* หรือจะพิมพ์ขอเองก็ได้ จากนั้นบรีฟจะเปิดขึ้นในแชท" },
            {
              h: "ตรวจบรีฟ แล้วกด *Draft 6 weeks*",
              p: "ตรวจจำนวนสัปดาห์ วันเริ่ม และจุดเน้น ตัวเลขบนปุ่มจะเปลี่ยนตามจำนวนสัปดาห์ที่ตั้งไว้ AI ใช้เวลาเขียนไม่กี่นาที (6 สัปดาห์ราว 4 นาที) ระหว่างนั้นจะออกไปทำอย่างอื่นก็ได้",
            },
            {
              h: "แก้ตรงที่อยากแก้",
              p: "พิมพ์ขอในแชท เช่น “สัปดาห์ 3 ให้ squat เบาลง” หรือกด *Edit* บนร่างแล้วแก้เอง ทุกครั้งที่ AI แก้จะได้เวอร์ชันใหม่ (v2, v3…) ส่วนการแก้เองติด ๆ กันจะรวมเป็นเวอร์ชันเดียว",
            },
            { h: "กด *Review & approve*", p: "การ์ดรีวิวจะขึ้นในแชท อ่านผลตรวจในการ์ด ผลตรวจข้อไหนเกี่ยวกับสัปดาห์ไหน กด *Go to week 3* ก็เปิดสัปดาห์นั้นได้เลย" },
            {
              h: "กด *Approve* หรือ *Save as draft*",
              p: "*Approve* ทำให้ร่างเริ่มใช้งานเลย และ**ย้อนกลับไม่ได้** ระบบจะเก็บบล็อกปัจจุบันของ Maya เข้าคลังทันที ส่วน *Save as draft* เก็บไว้เป็นโปรแกรมที่ Maya ยังมองไม่เห็น พอบล็อกปัจจุบันจบค่อยกด *Activate now*",
            },
          ],
        },
        {
          p: "บนมือถือ รายชื่อเมมเบอร์อยู่หลังปุ่มรายการแชท และร่างจะเปิดทับแชท บรีฟที่ยังไม่ได้ส่งจะอยู่แค่ในแท็บเบราว์เซอร์นั้น",
        },
      ],
    },
    {
      id: words,
      h: "คำที่ใช้ในคู่มือนี้",
      blocks: [
        {
          defs: [
            { dt: "บรีฟ (Brief)", dd: "ฟอร์มที่ AI ใช้เขียนร่าง มีจำนวนสัปดาห์ วันเริ่ม จุดเน้น และกฎ ระบบยังไม่ส่งอะไรจนกว่าคุณจะกดปุ่มของบรีฟ" },
            { dt: "ร่าง (Draft)", dd: "งานที่ AI เขียนออกมา ทุกครั้งที่ AI แก้ก็จะได้เวอร์ชันใหม่ v1, v2, v3… ปุ่ม *Draft* ที่หัวแชทใช้เปิดร่าง และบอกเวอร์ชันไว้ด้วย เช่น *Draft v2*" },
            { dt: "โปรแกรมร่าง (Draft program)", dd: "ร่างที่คุณกด *Save as draft* ไว้ หรือบล็อกที่คุณสร้างเอง ตอนนี้เป็นโปรแกรมแล้ว แต่เมมเบอร์จะยังไม่เห็นจนกว่าคุณจะเปิดใช้" },
            { dt: "ใช้งานอยู่ (Live)", dd: "โปรแกรมที่เมมเบอร์เห็นและบันทึกได้ในพอร์ทัล เมมเบอร์มีโปรแกรมที่ใช้งานอยู่ได้ทีละโปรแกรม พอโปรแกรมใหม่เริ่มใช้งาน ระบบก็จะเก็บโปรแกรมเดิมเข้าคลัง" },
            { dt: "แถบสถานะ (Pin)", dd: "บรรทัดบนสุดของแชท บอกว่ากำลังเขียน พร้อมให้รีวิว หรือใช้งานอยู่" },
          ],
        },
      ],
    },
    {
      id: screen,
      h: "หน้าจอ",
      blocks: [
        { p: "เมมเบอร์แต่ละคนมีบทสนทนาเดียว ใช้ร่วมกับ *Draft chat* ในหน้าเมมเบอร์ รายชื่อเมมเบอร์เรียงคนที่ต้องมีแผนไว้ก่อน" },
        {
          fig: "plan-screen",
          caption:
            "แชทวางแผนตอนเปิดร่างอยู่ (เมมเบอร์ตัวอย่าง) บนจอกว้าง ทั้งสามส่วนวางเรียงกัน แต่บนจอแคบ รายชื่อเมมเบอร์จะพับไปอยู่หลังปุ่มรายการแชท และร่างจะเปิดทับแชท ภาพนี้จึงเรียงทั้งสามส่วนต่อกันลงมาแทน",
          key: [
            "**เมมเบอร์** คนที่ต้องมีแผนขึ้นก่อน แต่ละแถวบอกว่าเมมเบอร์คนนั้นถึงไหนแล้ว",
            "**หัวแชท** ชื่อเมมเบอร์ *Programs* ปุ่ม *Draft* และ ⋯",
            "**แถบสถานะ** บอกสถานะตอนนี้ว่ากำลังเขียน พร้อมให้รีวิว หรือใช้งานอยู่",
            "**บทสนทนา** ข้อความของคุณ คำตอบ บรีฟ การ์ดร่าง และการตัดสินใจ",
            "**ช่องพิมพ์** มีเมนูเลือกโมเดลกับ *Paste notes*",
            "**ร่าง** เวอร์ชัน *Undo* *Edit* แท็บสัปดาห์ และ *Review & approve*",
          ],
        },
      ],
    },
    {
      id: ask,
      h: "ถาม หรือวางแผน",
      blocks: [
        {
          fig: "plan-flow",
          caption: "เส้นทางของร่าง ระบบยังไม่ส่งอะไรจนกว่าคุณจะกดปุ่มของบรีฟ จะแก้ร่างหรือไม่ก็ได้ และไม่มีอะไรถึงเมมเบอร์จนกว่าคุณจะอนุมัติ",
        },
        {
          defs: [
            {
              dt: "ถามคำถาม ได้คำตอบ",
              dd: "“บล็อกนี้ Maya ขาดเซสชันไหนบ้าง” คุณจะได้คำตอบ และไม่มีอะไรเปลี่ยน ถ้ากด *Draft instead* ใต้คำตอบ ข้อความเดิมจะกลายเป็นบรีฟ",
            },
            {
              dt: "ขอแผน ได้บรีฟ",
              dd: "พิมพ์คำขออย่าง “Plan Maya's next block” หรือ “Draft week 4” จะกดชิปเริ่มต้นอย่าง *Plan next block* ก็ได้ ถ้ากด *Just ask* ข้อความเดิมจะส่งไปเป็นคำถามแทน",
            },
            {
              dt: "เปิดร่างอยู่ ก็คุยเรื่องร่าง",
              dd: "ถ้าถามเรื่องร่าง คำตอบจะมีป้าย *Answer only · draft unchanged* ถ้าขอให้เปลี่ยน AI จะตอบเป็นข้อเสนอให้เลือก *Build* สร้างเวอร์ชันถัดไป *Adjust* คืนข้อความของคุณกลับมาให้เขียนใหม่ ส่วน *Not this* ปล่อยไว้ไม่สร้าง",
            },
          ],
        },
      ],
    },
    {
      id: brief,
      h: "บรีฟ",
      blocks: [
        {
          p: "บรีฟคือฟอร์มที่ AI ใช้เขียนร่าง แก้ได้ในแชท ระบบยังไม่ส่งอะไรจนกว่าคุณจะกดปุ่มของบรีฟ ปุ่มนั้นจะชื่อ *Draft 6 weeks* *Draft week 4* หรือ *Fill W4–W6* แล้วแต่บรีฟ",
        },
        {
          fig: "plan-brief",
          caption: "บรีฟของบล็อก จำนวนเซสชันต่อสัปดาห์และวันซ้อมดึงมาจากโปรไฟล์ของเมมเบอร์ แก้ตรงนี้ไม่ได้ (เมมเบอร์ตัวอย่าง)",
        },
        {
          defs: [
            {
              dt: "จากบันทึก",
              dd: "ตัวเลขด้านบนมาจากบล็อกที่ใช้งานอยู่ ได้แก่ น้ำหนักท่าหลักขยับไปเท่าไหร่ เซสชันที่ทำแล้ว และ RPE เฉลี่ย ตัว AI เองอ่านบันทึกย้อนหลัง 8 สัปดาห์ ดูรายการได้ใน *What the AI reads*",
            },
            {
              dt: "สัปดาห์และวันเริ่ม",
              dd: "ความยาวบล็อก (2–12 สัปดาห์) ปรับด้วย − / + แล้วเลือก *Same every week* หรือ *A/B weeks* ช่อง *Starts* เป็นวันจันทร์เสมอ แล้ววันที่เลือกจะตามไปขึ้นที่ *Plans to start* บนการ์ดรีวิวตอนอนุมัติ",
            },
            { dt: "ตารางซ้อม", dd: "*Sessions a week* กับ *Training days* ดึงมาจากโปรไฟล์ของเมมเบอร์ แก้ตรงนี้ไม่ได้ ถ้าจะเปลี่ยนให้กด *Edit profile*" },
            { dt: "รูปแบบการเพิ่มโหลด", dd: "กำหนดหน้าตาของแต่ละสัปดาห์ ถ้าไม่แน่ใจ ปล่อยไว้ที่ *The AI picks* ก็ได้" },
            { dt: "เป้าหมายของบล็อก", dd: "ช่อง *Training goal* บอกว่าบล็อกนี้ทำเพื่ออะไร ตอนเปิดบรีฟจะตั้งไว้ตามบล็อกที่ใช้งานอยู่ จะเลือกอันอื่น พิมพ์เพิ่มใหม่ หรือเลือก *No goal* ก็ได้ ส่วนบรีฟรายสัปดาห์กับบรีฟเติมสัปดาห์ใช้เป้าหมายของโปรแกรม" },
            { dt: "จุดเน้นและโน้ต", dd: "แตะชิปจุดเน้น แล้วเพิ่มโน้ตใน *Anything else* ถ้าติ๊ก *Keep this as the block's direction* ร่างรายสัปดาห์ครั้งต่อ ๆ ไปก็จะยึดโน้ตนี้ด้วย" },
            {
              dt: "กฎการโค้ชและเทมเพลต",
              dd: "เทมเพลตของคุณเป็นชิปอยู่ใต้ *Rules to follow* กด *Read rules* จะเห็นกฎที่เปิดอยู่ รวมถึงกฎที่ใช้กับทุกร่างของเมมเบอร์คนนี้ *Manage templates* ใช้แก้เทมเพลตของคุณเอง ส่วนข้อจำกัดของเมมเบอร์มีผลทุกครั้ง",
            },
          ],
        },
        {
          aside: "**บรีฟรายสัปดาห์** ใช้ร่างสัปดาห์ถัดไปของบล็อกที่ใช้งานอยู่ ส่วน**บรีฟเติมสัปดาห์** ใช้เขียนสัปดาห์ที่ยังว่าง สัปดาห์ที่คุณเขียนเองและสัปดาห์ที่มีบันทึกแล้วจะคงไว้ตามเดิม",
        },
      ],
    },
    {
      id: writing,
      h: "ระหว่าง AI เขียน",
      blocks: [
        {
          defs: [
            {
              dt: "ใช้เวลาเท่าไหร่",
              dd: "ไม่กี่นาที บรีฟจะบอกเวลาโดยประมาณไว้ก่อนส่ง เช่น 6 สัปดาห์ราว 4 นาที AI ส่งทุกสัปดาห์มาพร้อมกัน การ์ดร่างจึงขึ้นครบทีเดียวตอนเขียนเสร็จ",
            },
            { dt: "ดูความคืบหน้าที่แถบสถานะ", dd: "บนสุดของแชทจะขึ้น `Writing the next block` พร้อมปุ่ม *Cancel*" },
            {
              dt: "ออกไปทำอย่างอื่นได้",
              dd: "AI เขียนร่างบนเซิร์ฟเวอร์ ไปดูเมมเบอร์คนอื่นหรือหน้าอื่นก็ได้ พอเสร็จจะมีแจ้งเตือนว่า `Maya's draft is ready` (*Review*) หรือแจ้งว่าล้มเหลว แถวของเมมเบอร์ในรายการก็จะเปลี่ยนด้วย",
            },
            { dt: "Cancel", dd: "ระบบไม่บันทึกอะไรไว้ และบรีฟของคุณยังอยู่ พร้อมส่งอีกรอบ" },
            {
              dt: "ถ้าล้มเหลว",
              dd: "การ์ดจะบอกสาเหตุ กด *Try again* เพื่อส่งบรีฟเดิมอีกรอบ หรือ *Change the brief* เพื่อเปิดบรีฟมาแก้ ถ้าบริการ AI ไม่ตอบ *Retry with …* จะใช้โมเดลที่แรงกว่าเฉพาะรอบนั้นรอบเดียว ส่วนโมเดลที่คุณเลือกไว้ยังเหมือนเดิม",
            },
          ],
        },
      ],
    },
    {
      id: edit,
      h: "แก้ร่าง",
      blocks: [
        {
          p: "ร่างจะเปิดข้างแชท มีแท็บของแต่ละสัปดาห์ และแท็บ *Plan* สำหรับเฟสของบล็อก แตะตัวเลขที่สั่งไว้ แล้วจะเห็นเป็นประโยคอ่านง่าย เช่น `5 sets × 5 reps at 100 kg · RPE 7`",
        },
        {
          fig: "plan-edit",
          caption: "ตอนแก้ร่าง เซ็ตปรับด้วย − / + ตัวเลขอื่นเป็นช่องให้พิมพ์ และแถวที่เปลี่ยนจะมีสีพื้น (ร่างตัวอย่าง)",
        },
        {
          list: [
            "กด *Edit* แล้วตัวเลขในแต่ละแถวจะกลายเป็นช่องให้แก้ ได้แก่ เซ็ต จำนวนครั้ง น้ำหนัก RPE และเวลาพัก *Details* (ลูกศรท้ายแถว) เปิดรายละเอียดที่เหลือ คือท่า เซ็ตทีละเซ็ต และคิว",
            "การแก้เองติด ๆ กันจะรวมเป็นเวอร์ชันใหม่แค่**เวอร์ชันเดียว** ไม่ใช่แก้ครั้งละเวอร์ชัน ปุ่ม *Undo* ด้านบนของร่างใช้ย้อนทีละครั้ง และแชทจะมีบรรทัดบอกว่าเปลี่ยนอะไรไป",
            "พอ AI สร้างเวอร์ชันที่ใหม่กว่า *Undo* ก็จะไม่มีอะไรให้ย้อนแล้ว หลังจากนั้นถ้าอยากย้อนกลับ ให้เปิดเวอร์ชันเก่าจากปุ่มเวอร์ชันข้างชื่อร่าง แล้วกด *Restore this version* เวอร์ชันนั้นจะกลับมาเป็นเวอร์ชันถัดไป",
            "แถวที่เปลี่ยนจะมีสีพื้นเรียบ ๆ และบอกค่าเดิมไว้ เช่น `changed · was 4 × 8`",
            "เครื่องมือของสัปดาห์มี *Copy this week to…* *Deload this week* (ใช้กฎดีโหลดของเมมเบอร์) และ *Auto-place* (กระจายเซสชันลงวันซ้อมของเมมเบอร์)",
            "*Edits apply to* เริ่มที่ *This week only* ถ้าเลือก *This week and later* ท่าที่เปลี่ยน รวมถึงท่าหรือเซสชันที่เพิ่มหรือลบ จะเปลี่ยนตามไปถึงสัปดาห์หลัง ๆ ด้วย ส่วนเซ็ตและน้ำหนักยังอยู่ในสัปดาห์ของตัวเอง",
          ],
        },
        {
          aside: "แก้ได้เฉพาะเวอร์ชันล่าสุด และระหว่างที่แชทกำลังตอบหรือกำลังสร้างเวอร์ชัน จะแก้ไม่ได้ชั่วคราว ร่างที่อนุมัติหรือปฏิเสธแล้วอ่านได้อย่างเดียว",
        },
      ],
    },
    {
      id: swap,
      h: "เปลี่ยนท่าเดียว",
      blocks: [
        {
          defs: [
            {
              dt: "แก้เอง",
              dd: "กด *Edit* แล้วกด *Details* ที่แถวนั้น (ลูกศรท้ายแถว) เลือกท่าอื่นในช่อง *Exercise* ด้านบน ระบบบันทึกทันทีที่เลือก เป็นเวอร์ชันใหม่ที่กด *Undo* ได้",
            },
            {
              dt: "ในแชท",
              dd: "พิมพ์สิ่งที่อยากเปลี่ยน เช่น “เปลี่ยน RDL เป็น hip thrust” AI จะตอบเป็นข้อเสนอ กด *Build · makes v4* (เลขคือเวอร์ชันถัดไป) เพื่อสร้าง",
            },
            { dt: "ทุกสัปดาห์", dd: "ถ้าแก้เอง ตั้ง *Edits apply to* เป็น *This week and later* ก่อน ถ้าพิมพ์ในแชท ก็บอกไปเลยว่า “ทุกสัปดาห์”" },
          ],
        },
      ],
    },
    {
      id: review,
      h: "รีวิวและอนุมัติ",
      blocks: [
        { p: "*Review & approve* อยู่ท้ายร่าง และเป็นชิปใต้ร่างด้วย กดแล้วการ์ดรีวิวจะขึ้นในแชท" },
        {
          fig: "plan-review",
          caption: "การ์ดรีวิวของ v3 หลังแก้เองหนึ่งครั้ง ตัวเลขสี่ตัวเทียบ Week 1 ของร่างกับสัปดาห์สุดท้ายของบล็อกที่ใช้งานอยู่ (ร่างตัวอย่าง)",
        },
        {
          defs: [
            {
              dt: "ภาพรวม",
              dd: "นับจำนวนท่าสี่แบบ ได้แก่ *Kept* *Added* *Removed* และ *Changed* โดยเทียบ Week 1 ใหม่กับสัปดาห์สุดท้ายของบล็อกที่เมมเบอร์ใช้อยู่ตอนนี้",
            },
            { dt: "เทียบกับเวอร์ชันก่อน", dd: "สิ่งที่เปลี่ยนจากเวอร์ชันก่อนหน้า ในภาพคือ *Since v2* ส่วน *Compare* จะแสดงสองเวอร์ชันเทียบกันบนร่าง" },
            {
              dt: "ผลตรวจ",
              dd: "ตรวจจำนวนเซสชันเทียบกับเซสชันต่อสัปดาห์ของเมมเบอร์ สมดุลท่าดันกับท่าดึง RPE ที่หนักที่สุด จำนวนเซ็ตทำงาน และดูว่าขาดสัปดาห์ดีโหลดไหม ผลตรวจข้อไหนเกี่ยวกับสัปดาห์ไหน กด *Go to week 3* ก็เปิดสัปดาห์นั้นได้เลย",
            },
          ],
        },
        { aside: APPROVE_WARNING_TH },
        {
          defs: [
            {
              dt: "Approve",
              dd: "ร่างจะเริ่มใช้งานทันที โดย Week 1 นับจากวันใน *Plans to start* และระบบจะเก็บบล็อกปัจจุบันของเมมเบอร์เข้าคลัง **ถ้าบล็อกนั้นยังเหลือวันอยู่ อนุมัติตอนนี้ก็จะจบบล็อกนั้นทันที** และเมมเบอร์จะไม่มีอะไรให้บันทึกจนกว่า Week 1 จะเริ่ม การ์ดจะเตือนไว้ก่อนคุณกด พออนุมัติแล้ว การ์ดจะขึ้นว่า “Live. Maya sees week 1 in the portal now. Strength II moved to the archive. Week 1 starts Mon 28 Dec.”",
            },
            {
              dt: "Save as draft",
              dd: "เก็บไว้เป็นโปรแกรมที่เมมเบอร์ยังมองไม่เห็น เรียกว่าโปรแกรมร่าง บล็อกปัจจุบันยังใช้งานอยู่ตามเดิม ถึงเวลาเริ่มบล็อกใหม่เมื่อไหร่ ให้กด *Activate now* บนการ์ด แล้วเลือกวันเริ่ม Week 1 กดแล้วบล็อกปัจจุบันจะจบทันที จึงควรกดตอนบล็อกนั้นจบแล้ว",
            },
            { dt: "Reject", dd: "แตะเลือกว่าผิดตรงไหน จะเพิ่มโน้ตด้วยก็ได้ ร่างครั้งต่อ ๆ ไปจะเรียนรู้จากตรงนี้ *Draft again* เปิดบรีฟขึ้นมาอีกครั้ง" },
          ],
        },
        {
          fig: "plan-approve",
          caption:
            "Approve ทำอะไรกับปฏิทิน ถ้าอนุมัติในวันสุดท้ายของบล็อกเดิม จะไม่มีวันไหนถูกตัด แต่ถ้าอนุมัติวันพฤหัสก่อนหน้า บล็อกเดิมจะถูกตัด 4 วันท้าย และไม่มีเซสชันเลยจนถึงวันจันทร์ การ์ดจะเตือนคุณก่อน (วัน\u2060ที่ตัวอย่าง)",
        },
        {
          aside:
            "**ร่างรายสัปดาห์**หรือ**ร่างเติมสัปดาห์**จะเขียนลงโปรแกรมที่ใช้งานอยู่โดยตรง ปุ่มจะขึ้นว่า *Apply v2 to week 4* หรือ *Apply: rewrite W4–W6* **เมมเบอร์จะเห็นทันทีที่คุณกด** จึงควรตรวจก่อน",
        },
      ],
    },
    {
      id: starts,
      h: "เริ่มบล็อกแบบอื่น",
      blocks: [
        { p: "บางบล็อกก็ไม่ต้องใช้ AI ทุกทางด้านล่างจะได้ออกมาเป็นโปรแกรมร่าง และยังไม่มีอะไรใช้งานจนกว่าคุณจะเปิดใช้" },
        {
          defs: [
            {
              dt: "ร่างเปล่า",
              dd: "กด *Start from a blank draft* จะได้สัปดาห์ว่าง ๆ ตามจำนวนเซสชันต่อสัปดาห์ของเมมเบอร์ ให้คุณสร้างเองข้างแชท ร่างนี้อยู่บนเครื่องนี้เท่านั้นจนกว่าคุณจะบันทึก จะกด *Save as draft* ก็ได้ หรือกด *Save & fill with AI* ให้ AI เติมสัปดาห์ถัดจากนั้น",
            },
            {
              dt: "คัดลอกบล็อกล่าสุด",
              dd: "เลือก *Reuse a block › Copy … and move the loads up* จะได้สัปดาห์และเซสชันเหมือนเดิม น้ำหนักทำงานเพิ่ม 2.5% (ปัดเป็น 0.5 กก. ที่ใกล้ที่สุด) และ RPE เป้าหมายเท่าเดิม ระบบคัดลอกจากบล็อกที่ใช้งานอยู่ ถ้าไม่มี ก็คัดลอกบล็อกล่าสุดในคลังแทน",
            },
            {
              dt: "โปรแกรมตัวอย่าง",
              dd: "*Start from an example* แสดงตัวอย่างที่เข้ากับเป้าหมาย ระดับ และวันซ้อมของเมมเบอร์ *Copy as a draft* จะคัดลอกมาเป็นร่าง โดยจัดลงวันซ้อมของเมมเบอร์",
            },
            {
              dt: "scheme ที่เซฟไว้",
              dd: "*Compare periodization schemes* แสดง scheme ของคุณกับพรีเซ็ตเทียบกันทีละสัปดาห์ *Use this* เปิดร่างเปล่าที่ใช้ scheme นั้น",
            },
            { dt: "โน้ตของคุณเอง", dd: "*Paste notes* ข้างช่องพิมพ์ เปลี่ยนแผนที่คุณเขียนไว้ให้เป็นร่าง แล้วค่อยแก้ต่อเองให้เสร็จ" },
          ],
        },
      ],
    },
    {
      id: panel,
      h: "แผงโปรแกรม",
      blocks: [
        {
          p: "*Programs* ที่หัวแชทแสดงโปรแกรมทุกอันของเมมเบอร์ ที่ใช้งานอยู่ขึ้นก่อน ตามด้วยโปรแกรมร่างและโปรแกรมในคลัง เลือกอันไหน อันนั้นจะเปิดข้างแชท กด *Open program* ที่บรรทัดในแชทก็ได้ผลเหมือนกัน",
        },
        {
          fig: "plan-panel",
          caption: "โปรแกรมที่ใช้งานอยู่เปิดข้างแชท พร้อมเมนู ⋯ ที่เปิดอยู่ สัปดาห์ที่ 3 มีบันทึกแล้ว Remove week 3 จึงเป็นสีเทา และโปรแกรมที่ใช้งานอยู่ลบไม่ได้ (เมมเบอร์ตัวอย่าง)",
        },
        {
          list: [
            "แก้ได้เหมือนในหน้าโปรแกรม การแก้จะรออยู่ในแถบบันทึก พอกด *Save changes* ก็จะได้เวอร์ชันถัดไป และ**ถ้าเป็นโปรแกรมที่ใช้งานอยู่ เมมเบอร์จะเห็นการแก้ที่บันทึกแล้วทันที**",
            "ตรงนี้ *Edits apply to* เริ่มที่ *W3 and later* ไม่ใช่ *This week only* แบบในร่าง ท่าที่เปลี่ยน รวมถึงท่าหรือเซสชันที่เพิ่มหรือลบ จะเปลี่ยนตามไปถึงสัปดาห์หลัง ๆ ที่เมมเบอร์ยังซ้อมไม่จบ เซสชันที่บันทึกแล้วคงของเดิมไว้ ถ้าจะแก้แค่สัปดาห์เดียว ให้เลือก *W3 only*",
            "โปรแกรมที่ใช้งานอยู่มี *Direction* (ร่างรายสัปดาห์ทุกครั้งจะทำตาม) และ *Fill remaining weeks with AI* ซึ่งเปิดบรีฟเติมสัปดาห์ในแชท",
            "*Training goal* เลือกแล้วบันทึกทันที ไม่นับเป็นเวอร์ชันใหม่ และเมมเบอร์จะไม่เห็น",
            "เมนู ⋯ มี *Add a week* *Remove week 3* *Mark as an example…* และ *Delete program…* สัปดาห์ที่มีบันทึก หรือสัปดาห์ที่อยู่ก่อนสัปดาห์แบบนั้น ลบไม่ได้ (เมนูจะบอกว่า *Logged weeks stay*) และโปรแกรมที่ใช้งานอยู่ก็ลบไม่ได้ ต้องเปิดใช้โปรแกรมอื่นก่อน",
            "*Change* ที่อยู่ต่อจาก *Week 1 started…* ใต้ชื่อ ใช้ย้ายวันเริ่มของโปรแกรมที่ใช้งานอยู่",
            "*Deload rule* ข้างเครื่องมือของสัปดาห์ แสดงหรือเปลี่ยนกฎดีโหลดของเมมเบอร์ *More on the program page* เปิดหน้าโปรแกรมเต็ม พร้อมประวัติบันทึกทั้งหมด",
          ],
        },
      ],
    },
    {
      id: rules,
      h: "กฎการโค้ช",
      blocks: [
        {
          defs: [
            {
              dt: "Remember this for next time?",
              dd: "อยู่ใต้เวอร์ชันที่ AI สร้างจากการเปลี่ยนที่คุณขอ กดแล้ว AI จะสรุปกฎจากการเปลี่ยนนั้นออกมาเป็นการ์ด",
            },
            {
              dt: "Note on this",
              dd: "เลือกข้อความในคำตอบหรือในร่าง บอกว่าตรงไหนไม่ใช่ และควรเป็นแบบไหนแทน รวมถึงจะให้ใช้ครั้งต่อไปด้วยไหม โน้ตบนร่างล่าสุดจะสร้างเวอร์ชันถัดไปที่เปลี่ยนแค่ตรงนั้นก็ได้",
            },
            {
              dt: "เก็บหรือทิ้งการ์ดกฎ",
              dd: "เลือก *Keep for Maya* *Keep for all members* *Edit wording* หรือ *Dismiss* ร่างครั้งต่อ ๆ ไปจะยังไม่เปลี่ยนจนกว่าคุณจะเก็บกฎนั้น",
            },
            { dt: "Read rules", dd: "ในบรีฟ *Read rules* แสดงกฎของเมมเบอร์ แก้ เลิกใช้ ลบ หรือเพิ่มกฎได้ตรงนั้นเลย" },
          ],
        },
      ],
    },
    {
      id: phone,
      h: "บนมือถือ",
      blocks: [
        {
          fig: "plan-phone",
          caption: "แชทเดียวกันบนมือถือ มีแชท ร่างที่เปิดทับแชท และเมนู ⋯ ที่มี Programs (เมมเบอร์ตัวอย่าง)",
        },
        {
          list: [
            "รายชื่อเมมเบอร์อยู่หลังปุ่มรายการแชทที่มุมซ้ายบน",
            "ร่างจะเปิดทับแชท *Hide draft* พากลับไปที่แชท ส่วนปุ่ม *Draft* ที่หัวแชท ซึ่งขึ้นแค่เลขเวอร์ชัน (*v2*) ใช้เปิดร่างอีกครั้ง",
            "ระหว่างที่ปุ่ม *Draft* อยู่ที่หัวแชท *Programs* จะย้ายเข้าไปอยู่ในเมนู ⋯ ชื่อเมมเบอร์จะได้ยังแสดงครบ",
            "ถ้ามือถือสูงกว่าราว 700 px ปุ่มตัดสินใจบนการ์ดรีวิวจะค้างอยู่ด้านล่างจอระหว่างที่คุณเลื่อนอ่าน ถ้าจอเตี้ยกว่านั้น ให้เลื่อนลงไปท้ายการ์ด",
            "บรีฟที่ยังไม่ได้ส่งจะอยู่แค่ในแท็บเบราว์เซอร์นั้น",
          ],
        },
      ],
    },
    {
      id: setup,
      h: "เปิดใช้ โมเดล และ Clear chat",
      blocks: [
        {
          defs: [
            {
              dt: "เปิดใช้ฟีเจอร์",
              dd: "แอดมินเปิดได้ที่ *Settings › Features › Plan chat* ถ้าคุณทำงานคนเดียว คุณก็คือแอดมิน พอเปิดแล้ว เทรนเนอร์ทุกคนจะเห็น *Plan* ในแถบด้านข้าง ส่วนตัวสร้างโปรแกรมและ *Generate* ยังอยู่เหมือนเดิม",
            },
            {
              dt: "โมเดล",
              dd: "โมเดลเริ่มต้นใช้ได้ดีอยู่แล้ว ข้ามข้อนี้ไปก็ได้ เมนูใต้ช่องพิมพ์แสดงรายชื่อโมเดล โมเดลที่ใช้อยู่จะมีเครื่องหมายถูก ส่วน *Thinking effort* ในเมนูย่อยใช้ตั้งว่าจะให้ AI คิดหนักแค่ไหน ระบบจำตัวเลือกของคุณไว้บนเครื่องนี้",
            },
            {
              dt: "Clear chat",
              dd: "อยู่ในเมนู ⋯ ล้างข้อความในแชท และบอกว่าอะไรยังอยู่ ได้แก่ ร่างกับทุกเวอร์ชัน โปรแกรมของเมมเบอร์ และกฎของคุณ",
            },
          ],
        },
      ],
    },
    {
      id: answers,
      h: "คำตอบด่วน",
      blocks: [
        {
          table: {
            head: ["เกิดอะไรขึ้น", "ต้องทำยังไง"],
            rows: [
              ["“ไม่เห็น Plan ในเมนู”", "Plan chat ยังปิดอยู่ แอดมินเปิดได้ที่ *Settings › Features › Plan chat* ถ้าคุณทำงานคนเดียว คุณก็คือแอดมิน"],
              ["“ร่างล้มเหลว”", "การ์ดของร่างบอกสาเหตุไว้ กด *Try again* หรือกด *Change the brief* เพื่อแก้บรีฟก่อน ถ้าบริการ AI ไม่ตอบ *Retry with …* จะลองโมเดลที่แรงกว่าหนึ่งครั้ง"],
              ["“รอนานมาก”", "บล็อก 6 สัปดาห์ใช้เวลาราว 4 นาที ออกไปทำอย่างอื่นได้ พอเสร็จจะมีแจ้งเตือน ถ้าจะหยุด กด *Cancel* ที่แถบสถานะ แล้วบรีฟของคุณก็ยังอยู่"],
              [
                "“กดอนุมัติเร็วเกินไป”",
                "อนุมัติแล้วย้อนกลับไม่ได้ และบล็อกเดิมกลับมาใช้งานอีกไม่ได้ บันทึกของบล็อกนั้นยังอยู่ในคลัง ถ้าตอนนี้เมมเบอร์มีวันที่ไม่มีอะไรให้บันทึก ให้เปิดบล็อกใหม่จาก *Programs* แล้วกด *Change* ที่อยู่ต่อจาก *Week 1 starts…* เพื่อเลื่อน Week 1 ให้เร็วขึ้น จะเริ่มวันนี้เลยก็ได้",
              ],
              [
                "“เมมเบอร์เริ่มวันอังคาร”",
                "บรีฟกับการ์ดรีวิวรับแค่วันจันทร์ ถ้าจะเริ่มวันอื่น ให้กด *Save as draft* แล้วกด *Activate now* ซึ่งช่อง *Week 1 starts on* เลือกได้ทุกวัน ส่วนบล็อกที่ใช้งานอยู่ ย้ายวันเริ่มได้ด้วย *Change* ในแผงโปรแกรม",
              ],
              [
                "“อนุมัติแล้ว แต่โปรแกรมไม่ใช้งาน”",
                "การ์ดจะขึ้นว่า *Approved, but it didn't go live* พร้อมบอกสาเหตุ ให้กด *Activate now* ส่วน *Save as draft* ไม่เคยทำให้โปรแกรมใช้งาน และร่างรายสัปดาห์หรือร่างเติมสัปดาห์จะเขียนลงโปรแกรมที่ใช้งานอยู่แทน",
              ],
              [
                "“บรีฟที่ยังไม่ได้ส่ง”",
                "บรีฟอยู่ในแท็บเบราว์เซอร์นี้จนกว่าคุณจะส่ง สลับไปดูเมมเบอร์คนอื่นก็ยังอยู่ ถ้าแก้ไว้แล้วจะออกจากแชท ระบบจะถามก่อน ร่างที่ยกเลิกไปก็ยังเก็บบรีฟไว้ด้วย",
              ],
              ["“แก้ร่างไม่ได้”", "แก้ได้เฉพาะเวอร์ชันล่าสุด และแก้ไม่ได้ระหว่างที่คำตอบหรือเวอร์ชันใหม่กำลังมา ร่างที่อนุมัติหรือปฏิเสธแล้วอ่านได้อย่างเดียว ให้กด *Draft again*"],
              [
                "“กด Apply ร่างรายสัปดาห์แล้วไม่ผ่าน”",
                "ข้อความที่ขึ้นมาจะบอกสาเหตุ ถ้าสัปดาห์นั้นมีเซสชันที่บันทึกแล้ว ก็จะคงของเดิมไว้ ร่างเขียนทับไม่ได้ แต่ถ้ามีการแก้โปรแกรมหลังจากได้ร่างมาแล้ว ให้ร่างสัปดาห์นั้นใหม่อีกครั้ง",
              ],
              ["“ร่างเปล่าที่ทำค้างไว้อยู่ไหน”", "อยู่บนเครื่องนี้จนกว่าคุณจะบันทึก เปิดแชทของเมมเบอร์คนนั้น จะเห็น *A draft you started by hand* พร้อมปุ่ม *Open it*"],
              ["“ล้างแชทไปแล้ว ร่างหายด้วยไหม”", "ไม่หาย *Clear chat* ลบแค่ข้อความ ร่าง โปรแกรม และกฎยังอยู่ครบ"],
            ],
          },
        },
      ],
    },
  ],
};

export const PLAN_CHAT_GUIDE: Record<Locale, ProgramsGuide> = { en, th };
