import { describe, expect, it } from "vitest";

import type {
  ActionDraft,
  ActionRecord,
  PlanDraft,
  PlanExecutionResponse,
} from "../api/client";
import {
  buildConfirmationSpeech,
  buildExecutionSpeech,
  buildPlanSpeech,
  buildVoiceUnavailableMessage,
  clampSpoken,
  MAX_SPOKEN_CHARACTERS,
  spokenDate,
  spokenTime,
} from "./speechSummary";

const TODAY = "2026-11-29";

function reminder(overrides: Partial<ActionDraft> = {}): ActionDraft {
  return {
    action_type: "reminder",
    title: "Take medicine",
    payload: {
      description: "Take medicine",
      date: "2026-11-30",
      time: "08:00",
      timezone: "Asia/Kolkata",
    },
    missing_fields: [],
    ...overrides,
  };
}

function calendar(overrides: Partial<ActionDraft> = {}): ActionDraft {
  return {
    action_type: "calendar_event",
    title: "Doctor appointment",
    payload: {
      title: "Doctor appointment",
      date: "2026-11-30",
      time: "10:00",
      timezone: "Asia/Kolkata",
    },
    missing_fields: [],
    ...overrides,
  };
}

function whatsapp(overrides: Partial<ActionDraft> = {}): ActionDraft {
  return {
    action_type: "whatsapp_message",
    title: "Message Rahul",
    payload: {
      recipient_name: "Rahul",
      message_body: "I will meet him after the appointment.",
    },
    missing_fields: [],
    ...overrides,
  };
}

function draft(actions: ActionDraft[], clarifications: string[] = []): PlanDraft {
  return {
    source_text: "instruction",
    summary: "summary",
    actions,
    clarifications,
  };
}

function record(
  action: ActionDraft,
  overrides: Partial<ActionRecord> = {}
): ActionRecord {
  return {
    ...action,
    id: `id-${action.action_type}`,
    plan_id: "plan-1",
    position: 0,
    status: "succeeded",
    result: null,
    error_message: null,
    created_at: "2026-11-29T00:00:00Z",
    updated_at: "2026-11-29T00:00:00Z",
    ...overrides,
  };
}

describe("spokenDate", () => {
  it("uses relative words for today and tomorrow", () => {
    expect(spokenDate("2026-11-29", "en-IN", TODAY)).toBe("today");
    expect(spokenDate("2026-11-30", "en-IN", TODAY)).toBe("tomorrow");
    expect(spokenDate("2026-11-29", "hi-IN", TODAY)).toBe("आज");
    expect(spokenDate("2026-11-30", "hi-IN", TODAY)).toBe("कल");
  });

  it("spells out other dates with the weekday", () => {
    expect(spokenDate("2026-12-05", "en-IN", TODAY)).toBe(
      "Saturday, 5 December"
    );
    expect(spokenDate("2027-01-02", "en-IN", TODAY)).toBe(
      "Saturday, 2 January 2027"
    );
    expect(spokenDate("2026-12-05", "hi-IN", TODAY)).toBe(
      "शनिवार, 5 दिसंबर"
    );
  });

  it("returns an empty string for missing or malformed dates", () => {
    expect(spokenDate(undefined, "en-IN", TODAY)).toBe("");
    expect(spokenDate("not-a-date", "en-IN", TODAY)).toBe("not-a-date");
  });
});

describe("spokenTime", () => {
  it("speaks a calm 12-hour clock", () => {
    expect(spokenTime("08:00", "en-IN")).toBe("eight in the morning");
    expect(spokenTime("10:00", "en-IN")).toBe("ten in the morning");
    expect(spokenTime("13:30", "en-IN")).toBe("one thirty in the afternoon");
    expect(spokenTime("20:15", "en-IN")).toBe("eight fifteen at night");
    expect(spokenTime("00:00", "en-IN")).toBe("twelve at night");
  });

  it("speaks Hindi times with the period word", () => {
    expect(spokenTime("08:00", "hi-IN")).toBe("सुबह 8 बजे");
    expect(spokenTime("19:00", "hi-IN")).toBe("शाम 7 बजे");
    expect(spokenTime("13:30", "hi-IN")).toBe("दोपहर 1 बजे 30 मिनट");
  });

  it("passes through unknown formats", () => {
    expect(spokenTime(undefined, "en-IN")).toBe("");
    expect(spokenTime("evening", "en-IN")).toBe("evening");
  });
});

describe("buildPlanSpeech", () => {
  it("reads back the three real actions with their dates and times", () => {
    const text = buildPlanSpeech(
      draft([reminder(), calendar(), whatsapp()]),
      "en-IN",
      TODAY
    );

    expect(text).toContain("You asked me to do three things.");
    expect(text).toContain("One. remind you to take medicine tomorrow at eight in the morning.");
    expect(text).toContain("Two. add Doctor appointment to your calendar tomorrow at ten in the morning.");
    expect(text).toContain("Three. prepare a WhatsApp message for Rahul.");
    expect(text).toContain("Please check the actions on screen, then confirm.");
  });

  it("uses the actual payload values, not the title", () => {
    const text = buildPlanSpeech(
      draft([
        reminder({
          title: "Placeholder",
          payload: {
            description: "Drink water",
            date: "2026-12-01",
            time: "18:45",
            timezone: "Asia/Kolkata",
          },
        }),
      ]),
      "en-IN",
      TODAY
    );

    expect(text).toContain("drink water");
    expect(text).toContain("Tuesday, 1 December at six forty-five in the evening");
    expect(text).not.toContain("Placeholder");
  });

  it("speaks the clarification instead of claiming the plan is ready", () => {
    const text = buildPlanSpeech(
      draft(
        [
          reminder({
            payload: { description: "Take medicine", timezone: "Asia/Kolkata" },
            missing_fields: ["date", "time"],
          }),
        ],
        ["When should I remind you about \"Take medicine\"?"]
      ),
      "en-IN",
      TODAY
    );

    expect(text).toContain("I need a little more information");
    expect(text).toContain("When should I remind you");
    expect(text).not.toContain("You asked me to do");
    expect(text).not.toContain("confirm");
  });

  it("derives clarification wording from missing fields when questions are absent", () => {
    const text = buildPlanSpeech(
      draft([
        whatsapp({
          payload: { recipient_name: "Rahul" },
          missing_fields: ["message_body"],
        }),
      ]),
      "en-IN",
      TODAY
    );

    expect(text).toContain("Please provide the message.");
  });

  it("speaks Hindi when requested", () => {
    const text = buildPlanSpeech(draft([reminder()]), "hi-IN", TODAY);
    expect(text).toContain("आपने एक काम कहा है।");
    expect(text).toContain("कल सुबह 8 बजे");
  });

  it("handles an empty action list without throwing", () => {
    expect(buildPlanSpeech(draft([]), "en-IN", TODAY)).toBe(
      "I could not find any actions in that instruction."
    );
  });
});

describe("buildConfirmationSpeech", () => {
  it("confirms approval without claiming completion", () => {
    const text = buildConfirmationSpeech(3, "en-IN");
    expect(text).toContain("Your plan is confirmed.");
    expect(text).toContain("Three actions are approved and ready to execute.");
    expect(text).not.toMatch(/done|completed|scheduled/i);
  });

  it("uses the singular form for one action", () => {
    expect(buildConfirmationSpeech(1, "en-IN")).toContain(
      "One action is approved"
    );
  });

  it("speaks Hindi confirmation", () => {
    expect(buildConfirmationSpeech(2, "hi-IN")).toContain("प्लान पक्का हो गया");
  });
});

describe("buildExecutionSpeech", () => {
  function execution(actions: ActionRecord[]): PlanExecutionResponse {
    return {
      plan_id: "plan-1",
      status: "completed",
      actions,
      message: "recorded",
    };
  }

  it("announces only operations the backend recorded as succeeded", () => {
    const text = buildExecutionSpeech(
      execution([
        record(reminder(), {
          result: { operation: "notification_scheduled" },
        }),
        record(calendar(), {
          result: { operation: "calendar_event_created" },
        }),
        record(whatsapp(), {
          result: { operation: "whatsapp_composer_opened" },
        }),
      ]),
      "en-IN"
    );

    expect(text).toContain("All your actions are done.");
    expect(text).toContain("Your reminder to take medicine is scheduled.");
    expect(text).toContain("Your calendar event, Doctor appointment, was created.");
    expect(text).toContain("Your WhatsApp message is ready.");
    expect(text).toContain("press Send in WhatsApp");
    expect(text).not.toContain("I will meet him");
  });

  it("describes failed and pending actions honestly", () => {
    const text = buildExecutionSpeech(
      execution([
        record(reminder(), {
          status: "failed",
          error_message: "Notifications are blocked.",
        }),
        record(calendar(), {
          status: "awaiting_device_execution",
        }),
        record(whatsapp(), {
          status: "awaiting_device_execution",
        }),
      ]),
      "en-IN"
    );

    expect(text).toContain("None of the actions are complete yet.");
    expect(text).toContain("One action could not be completed.");
    expect(text).toContain("Notifications are blocked.");
    expect(text).toContain("still waiting to be carried out");
    expect(text).toContain("not ready yet");
    expect(text).not.toContain("is scheduled");
  });

  it("does not claim a WhatsApp message was sent", () => {
    const text = buildExecutionSpeech(
      execution([
        record(whatsapp(), {
          result: { operation: "whatsapp_composer_opened" },
        }),
      ]),
      "en-IN"
    );
    expect(text.toLowerCase()).not.toContain("sent");
  });

  it("handles an empty result list", () => {
    expect(buildExecutionSpeech(execution([]), "en-IN")).toBe(
      "No execution results have arrived yet."
    );
  });

  it("speaks Hindi results", () => {
    const text = buildExecutionSpeech(
      execution([
        record(reminder(), { result: { operation: "notification_scheduled" } }),
      ]),
      "hi-IN"
    );
    expect(text).toContain("काम पूरे हो गए।");
    expect(text).toContain("रिमाइंडर सेट हो गया");
  });
});

describe("clampSpoken", () => {
  it("leaves short text untouched", () => {
    expect(clampSpoken("  Hello   there.  ")).toBe("Hello there.");
  });

  it("trims long text at a sentence boundary", () => {
    const sentence = "This is a sentence. ";
    const text = clampSpoken(sentence.repeat(60));
    expect(text.length).toBeLessThanOrEqual(MAX_SPOKEN_CHARACTERS + 1);
    expect(text.endsWith(".")).toBe(true);
  });
});

describe("buildVoiceUnavailableMessage", () => {
  it("explains the fallback in both languages", () => {
    expect(buildVoiceUnavailableMessage("hi-IN")).toContain("हिन्दी");
    expect(buildVoiceUnavailableMessage("hi-IN")).toContain("Hindi");
    expect(buildVoiceUnavailableMessage("en-IN")).toContain("not available");
  });
});
