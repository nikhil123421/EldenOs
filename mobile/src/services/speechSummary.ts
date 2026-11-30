/**
 * Pure spoken-summary builders for EldenOS.
 *
 * Every sentence is derived from the actual backend response: parsed actions,
 * their payloads, clarification questions, confirmation state and per-action
 * execution results. Nothing here is hardcoded demo text, and nothing claims an
 * operation succeeded unless the backend recorded `succeeded` for it.
 *
 * This module has no native imports so it can be unit-tested directly.
 */

import type {
  ActionDraft,
  ActionRecord,
  PlanDraft,
  PlanExecutionResponse,
} from "../api/client";

export type SpeechLanguage = "en-IN" | "hi-IN";

export const SPEECH_LANGUAGES: {
  code: SpeechLanguage;
  label: string;
  nativeLabel: string;
}[] = [
  { code: "en-IN", label: "English", nativeLabel: "English" },
  { code: "hi-IN", label: "Hindi", nativeLabel: "हिन्दी" },
];

/** Keep utterances short so a calm rate does not turn into a long monologue. */
export const MAX_SPOKEN_CHARACTERS = 600;

const ORDINALS_EN = [
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
];

const NUMBER_WORDS_EN = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
  "twenty",
  "twenty-one",
  "twenty-two",
  "twenty-three",
  "twenty-four",
  "twenty-five",
  "twenty-six",
  "twenty-seven",
  "twenty-eight",
  "twenty-nine",
  "thirty",
  "thirty-one",
  "thirty-two",
  "thirty-three",
  "thirty-four",
  "thirty-five",
  "thirty-six",
  "thirty-seven",
  "thirty-eight",
  "thirty-nine",
  "forty",
  "forty-one",
  "forty-two",
  "forty-three",
  "forty-four",
  "forty-five",
  "forty-six",
  "forty-seven",
  "forty-eight",
  "forty-nine",
  "fifty",
  "fifty-one",
  "fifty-two",
  "fifty-three",
  "fifty-four",
  "fifty-five",
  "fifty-six",
  "fifty-seven",
  "fifty-eight",
  "fifty-nine",
];

const MONTHS_EN = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const MONTHS_HI = [
  "जनवरी",
  "फ़रवरी",
  "मार्च",
  "अप्रैल",
  "मई",
  "जून",
  "जुलाई",
  "अगस्त",
  "सितंबर",
  "अक्टूबर",
  "नवंबर",
  "दिसंबर",
];

const WEEKDAYS_EN = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const WEEKDAYS_HI = [
  "रविवार",
  "सोमवार",
  "मंगलवार",
  "बुधवार",
  "गुरुवार",
  "शुक्रवार",
  "शनिवार",
];

const FIELD_LABELS_EN: Record<string, string> = {
  description: "reminder description",
  title: "event title",
  date: "date",
  time: "time",
  time_period: "morning or evening",
  recipient_name: "recipient",
  message_body: "message",
  location: "location",
};

const FIELD_LABELS_HI: Record<string, string> = {
  description: "रिमाइंडर का विवरण",
  title: "इवेंट का नाम",
  date: "तारीख़",
  time: "समय",
  time_period: "सुबह या शाम",
  recipient_name: "किसे भेजना है",
  message_body: "संदेश",
  location: "जगह",
};

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function kolkataTodayIso(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    const now = new Date();
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }
}

function addDaysIso(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(
    date.getUTCDate()
  )}`;
}

function numberWordEn(value: number): string {
  if (value >= 0 && value < NUMBER_WORDS_EN.length) {
    return NUMBER_WORDS_EN[value];
  }
  return String(value);
}

/** Hindi speakers commonly use English numerals for clock times. */
function numberWordHi(value: number): string {
  return String(value);
}

function ordinalEn(index: number): string {
  return ORDINALS_EN[index] ?? `Action ${index + 1}`;
}

/**
 * Spoken date. Relative words ("today", "tomorrow") are computed against the
 * current date in Asia/Kolkata, matching the parser's timezone.
 */
export function spokenDate(
  iso: string | undefined,
  language: SpeechLanguage,
  today: string = kolkataTodayIso()
): string {
  if (!iso) {
    return "";
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) {
    return iso;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (iso === today) {
    return language === "hi-IN" ? "आज" : "today";
  }
  if (iso === addDaysIso(today, 1)) {
    return language === "hi-IN" ? "कल" : "tomorrow";
  }
  if (iso === addDaysIso(today, -1)) {
    return language === "hi-IN" ? "कल" : "yesterday";
  }

  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }

  if (language === "hi-IN") {
    return `${WEEKDAYS_HI[date.getUTCDay()]}, ${day} ${MONTHS_HI[month - 1]}`;
  }

  const todayYear = Number(today.slice(0, 4));
  const yearPart = year === todayYear ? "" : ` ${year}`;
  return `${WEEKDAYS_EN[date.getUTCDay()]}, ${day} ${
    MONTHS_EN[month - 1]
  }${yearPart}`;
}

/**
 * Spoken clock time. `08:00` becomes "eight in the morning" in English and
 * "सुबह आठ बजे" in Hindi, which is easier to follow than "zero eight hundred".
 */
export function spokenTime(
  value: string | undefined,
  language: SpeechLanguage
): string {
  if (!value) {
    return "";
  }

  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) {
    return value;
  }

  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (Number.isNaN(hour) || Number.isNaN(minute)) {
    return value;
  }

  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  const period = hour >= 12 ? "pm" : "am";

  if (language === "hi-IN") {
    const periodWord =
      hour === 0
        ? "रात"
        : hour < 12
          ? "सुबह"
          : hour < 16
            ? "दोपहर"
            : hour < 20
              ? "शाम"
              : "रात";
    const hourWord = numberWordHi(hour12);
    const minutePart = minute === 0 ? "" : ` ${numberWordHi(minute)} मिनट`;
    return `${periodWord} ${hourWord} बजे${minutePart}`;
  }

  const periodWord =
    hour === 0
      ? "at night"
      : hour < 12
        ? "in the morning"
        : hour < 16
          ? "in the afternoon"
          : hour < 20
            ? "in the evening"
            : "at night";
  const minutePart = minute === 0 ? "" : ` ${numberWordEn(minute)}`;
  return `${numberWordEn(hour12)}${minutePart} ${periodWord}`;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function joinWhen(
  date: string | undefined,
  time: string | undefined,
  language: SpeechLanguage,
  today: string
): string {
  const parts = [
    spokenDate(date, language, today),
    spokenTime(time, language),
  ].filter(Boolean);
  if (parts.length === 0) {
    return "";
  }
  if (language === "hi-IN") {
    return parts.join(" ");
  }
  return parts.join(" at ");
}

function describeAction(
  action: ActionDraft,
  language: SpeechLanguage,
  today: string
): string {
  const payload = action.payload ?? {};

  if (action.action_type === "reminder") {
    const description = asString(payload.description) ?? action.title;
    const when = joinWhen(
      asString(payload.date),
      asString(payload.time),
      language,
      today
    );
    if (language === "hi-IN") {
      return when
        ? `${when}, आपको याद दिलाना है: ${description}`
        : `आपको याद दिलाना है: ${description}`;
    }
    return when
      ? `remind you to ${lowerFirst(description)} ${when}`
      : `remind you to ${lowerFirst(description)}`;
  }

  if (action.action_type === "calendar_event") {
    const title = asString(payload.title) ?? action.title;
    const when = joinWhen(
      asString(payload.date),
      asString(payload.time),
      language,
      today
    );
    const location = asString(payload.location);
    if (language === "hi-IN") {
      const place = location ? `, जगह: ${location}` : "";
      return when
        ? `${when}, कैलेंडर में जोड़ना है: ${title}${place}`
        : `कैलेंडर में जोड़ना है: ${title}${place}`;
    }
    const place = location ? ` at ${location}` : "";
    return when
      ? `add ${title} to your calendar ${when}${place}`
      : `add ${title} to your calendar${place}`;
  }

  const recipient = asString(payload.recipient_name) ?? "the recipient";
  if (language === "hi-IN") {
    return `${recipient} के लिए WhatsApp संदेश तैयार करना है`;
  }
  return `prepare a WhatsApp message for ${recipient}`;
}

function lowerFirst(value: string): string {
  if (!value) {
    return value;
  }
  // Keep acronyms and names intact; only lower a leading ordinary word.
  if (/^[A-Z][a-z]/.test(value)) {
    return value[0].toLowerCase() + value.slice(1);
  }
  return value;
}

function missingFieldLabels(
  actions: ActionDraft[],
  language: SpeechLanguage
): string[] {
  const labels = language === "hi-IN" ? FIELD_LABELS_HI : FIELD_LABELS_EN;
  const fields = Array.from(
    new Set(actions.flatMap((action) => action.missing_fields ?? []))
  );
  return fields.map((field) => labels[field] ?? field);
}

/**
 * Spoken read-back of a parsed plan.
 *
 * - Incomplete plans speak the clarification questions instead of claiming the
 *   plan is ready.
 * - Complete plans list each actual action with its real date and time.
 */
export function buildPlanSpeech(
  draft: PlanDraft,
  language: SpeechLanguage = "en-IN",
  today: string = kolkataTodayIso()
): string {
  const actions = draft.actions ?? [];
  const clarifications = (draft.clarifications ?? []).filter(Boolean);
  const hasMissing = actions.some(
    (action) => (action.missing_fields ?? []).length > 0
  );
  const incomplete = clarifications.length > 0 || hasMissing;

  if (incomplete) {
    const questions =
      clarifications.length > 0
        ? clarifications
        : missingFieldLabels(actions, language).map((label) =>
            language === "hi-IN"
              ? `कृपया ${label} बताइए।`
              : `Please provide the ${label}.`
          );
    const intro =
      language === "hi-IN"
        ? "मुझे कुछ जानकारी और चाहिए।"
        : "I need a little more information before I can prepare your plan.";
    return clampSpoken(`${intro} ${questions.join(" ")}`);
  }

  if (actions.length === 0) {
    return language === "hi-IN"
      ? "मुझे कोई काम नहीं मिला।"
      : "I could not find any actions in that instruction.";
  }

  const count = actions.length;
  const intro =
    language === "hi-IN"
      ? count === 1
        ? "आपने एक काम कहा है।"
        : `आपने ${numberWordEn(count)} काम कहे हैं।`
      : count === 1
        ? "You asked me to do one thing."
        : `You asked me to do ${numberWordEn(count)} things.`;

  const items = actions.map((action, index) => {
    const description = describeAction(action, language, today);
    if (language === "hi-IN") {
      return `${numberWordHi(index + 1)}. ${description}.`;
    }
    return `${ordinalEn(index)}. ${description}.`;
  });

  const outro =
    language === "hi-IN"
      ? "कृपया जाँच करें और पुष्टि करें।"
      : "Please check the actions on screen, then confirm.";

  return clampSpoken(`${intro} ${items.join(" ")} ${outro}`);
}

/** Spoken confirmation after the backend records approval. */
export function buildConfirmationSpeech(
  actionCount: number,
  language: SpeechLanguage = "en-IN"
): string {
  if (language === "hi-IN") {
    return actionCount === 1
      ? "आपका प्लान पक्का हो गया। एक काम मंज़ूर है और अभी शुरू नहीं हुआ।"
      : `आपका प्लान पक्का हो गया। ${numberWordEn(
          actionCount
        )} काम मंज़ूर हैं और अभी शुरू नहीं हुए।`;
  }
  return actionCount === 1
    ? "Your plan is confirmed. One action is approved and ready to execute."
    : `Your plan is confirmed. ${capitalize(
        numberWordEn(actionCount)
      )} actions are approved and ready to execute.`;
}

function capitalize(value: string): string {
  return value ? value[0].toUpperCase() + value.slice(1) : value;
}

function resultOperation(action: ActionRecord): string | null {
  const result = action.result;
  if (!result || typeof result !== "object") {
    return null;
  }
  return asString((result as Record<string, unknown>).operation) ?? null;
}

function describeOutcome(
  action: ActionRecord,
  language: SpeechLanguage
): string {
  const payload = action.payload ?? {};
  const operation = resultOperation(action);

  if (action.status === "succeeded") {
    if (action.action_type === "reminder") {
      const description = asString(payload.description) ?? action.title;
      return language === "hi-IN"
        ? `आपका रिमाइंडर सेट हो गया: ${description}.`
        : `Your reminder to ${lowerFirst(description)} is scheduled.`;
    }
    if (action.action_type === "calendar_event") {
      const title = asString(payload.title) ?? action.title;
      return language === "hi-IN"
        ? `कैलेंडर में जोड़ दिया गया: ${title}.`
        : `Your calendar event, ${title}, was created.`;
    }
    if (operation === "whatsapp_composer_opened") {
      return language === "hi-IN"
        ? "WhatsApp संदेश तैयार है। कृपया उसे देखें और WhatsApp में भेजें दबाएँ।"
        : "Your WhatsApp message is ready. Please review it and press Send in WhatsApp.";
    }
    return language === "hi-IN"
      ? "एक काम पूरा हो गया।"
      : "One action was completed.";
  }

  if (action.status === "failed") {
    const reason = action.error_message
      ? ` ${action.error_message}`
      : "";
    if (language === "hi-IN") {
      return `एक काम पूरा नहीं हो सका।${reason}`;
    }
    return `One action could not be completed.${reason}`;
  }

  if (action.status === "skipped") {
    return language === "hi-IN"
      ? "एक काम छोड़ दिया गया।"
      : "One action was skipped.";
  }

  if (action.status === "awaiting_device_execution") {
    if (action.action_type === "whatsapp_message") {
      return language === "hi-IN"
        ? "WhatsApp संदेश अभी तैयार नहीं हुआ। कृपया संपर्क चुनें।"
        : "Your WhatsApp message is not ready yet. Please choose a recipient.";
    }
    return language === "hi-IN"
      ? "एक काम अभी बाकी है।"
      : "One action is still waiting to be carried out.";
  }

  return language === "hi-IN"
    ? "एक काम की स्थिति अभी साफ़ नहीं है।"
    : "One action is still in progress.";
}

/**
 * Spoken summary of actual execution results.
 *
 * Only actions whose backend status is `succeeded` are announced as done.
 * Failed and pending actions are described by their real state.
 */
export function buildExecutionSpeech(
  execution: PlanExecutionResponse,
  language: SpeechLanguage = "en-IN"
): string {
  const actions = execution.actions ?? [];
  if (actions.length === 0) {
    return language === "hi-IN"
      ? "अभी कोई नतीजा नहीं आया।"
      : "No execution results have arrived yet.";
  }

  const succeeded = actions.filter((action) => action.status === "succeeded");
  const failed = actions.filter((action) => action.status === "failed");
  const pending = actions.filter(
    (action) =>
      action.status !== "succeeded" &&
      action.status !== "failed" &&
      action.status !== "skipped"
  );

  const sentences: string[] = [];

  if (language === "hi-IN") {
    if (succeeded.length > 0) {
      sentences.push("काम पूरे हो गए।");
    } else {
      sentences.push("अभी कोई काम पूरा नहीं हुआ।");
    }
  } else if (succeeded.length === actions.length) {
    sentences.push("All your actions are done.");
  } else if (succeeded.length > 0) {
    sentences.push("Here is what happened.");
  } else {
    sentences.push("None of the actions are complete yet.");
  }

  for (const action of succeeded) {
    sentences.push(describeOutcome(action, language));
  }
  for (const action of failed) {
    sentences.push(describeOutcome(action, language));
  }
  for (const action of pending) {
    sentences.push(describeOutcome(action, language));
  }

  return clampSpoken(sentences.join(" "));
}

/** Short message used when the selected language has no device voice. */
export function buildVoiceUnavailableMessage(
  language: SpeechLanguage
): string {
  return language === "hi-IN"
    ? "इस फ़ोन में हिन्दी की आवाज़ नहीं मिली। लिखा हुआ सारांश नीचे पढ़ सकते हैं। Spoken Hindi is not available on this device."
    : "Spoken English is not available on this device. You can still read the written summary.";
}

/** Trim overly long utterances at a sentence boundary where possible. */
export function clampSpoken(
  text: string,
  limit: number = MAX_SPOKEN_CHARACTERS
): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= limit) {
    return normalized;
  }
  const slice = normalized.slice(0, limit);
  const lastStop = Math.max(
    slice.lastIndexOf(". "),
    slice.lastIndexOf("। "),
    slice.lastIndexOf("? ")
  );
  if (lastStop > limit * 0.5) {
    return slice.slice(0, lastStop + 1).trim();
  }
  return `${slice.trim()}…`;
}
