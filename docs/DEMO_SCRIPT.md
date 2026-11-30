# EldenOS Demo Script (PWA)

Target length: **2 minutes 45 seconds**. Record on a phone with the installed
PWA over **HTTPS**, with the Docker backend running on the laptop.

> This script describes what to demonstrate. It does **not** claim that any
> operation succeeded unless it actually ran. If voice transcription is not
> configured, say so and type the instruction instead.

## Pre-flight checklist

- [ ] `docker compose up -d` — db, backend and web healthy.
- [ ] `http://localhost:8080/api/v1/ping` returns `{"status":"ok","db":"ok"}`.
- [ ] The PWA is reachable over **HTTPS** (e.g. a Cloudflare Tunnel to
      `http://localhost:8080`). Microphone access requires HTTPS.
- [ ] `WISPR_FLOW_API_KEY` is set on the backend **if** you intend to show live
      transcription. If it is not set, the app will say voice transcription is
      not set up — that is expected and honest.
- [ ] The PWA is installed on the phone (Chrome → Menu → Install app).
- [ ] The connection indicator shows **Connected**.
- [ ] A test contact named **Rahul** exists (for the WhatsApp step).
- [ ] Screen recording ready.

## The problem (0:00 – 0:20)

> "Many elderly people in India find typing on a phone hard. EldenOS lets them
> just speak, and it turns that into clear, confirmable actions."

Show the EldenOS PWA home screen.

## In-app voice input (0:20 – 0:50)

1. Tap the large **microphone** button.
2. Allow microphone permission when the browser asks.
3. Say clearly:

   > "Remind me to take my medicine tomorrow at 8 AM, add my doctor's
   > appointment tomorrow at 10 AM to my calendar, and prepare a WhatsApp
   > message for Rahul saying I will meet him after the appointment."

4. Show the recording timer, then tap **Stop recording**.
5. Show **Transcribing with Wispr…**, then the transcript appearing in the
   instruction box.
6. Edit one word to prove it is editable.

> "The microphone is inside EldenOS. The audio goes to our server, which calls
> Wispr. The transcript lands in the text box and I can fix it before doing
> anything."

If Wispr is not configured, the app shows a clear message. Say:

> "Live transcription needs a Wispr API key on the server, which is not
> configured here. I'll type the instruction instead." Then type it.

## Parsing into three actions (0:50 – 1:10)

1. Press **Prepare my plan**.
2. Show the three action cards with their real dates and times.

## Spoken read-back (1:10 – 1:30)

1. Press **Listen to my plan**; let it read the summary.
2. Press **Stop speaking** partway.
3. Point at the written summary.

## Confirmation (1:30 – 1:45)

1. Press **Confirm these actions**.
2. Show the confirmation banner.

> "Confirming approves the plan. Nothing has run yet."

## Execution (1:45 – 2:20)

1. Press **Execute approved actions**.
2. Show the honest web behavior:
   - **Reminder:** stays awaiting execution; explain the browser cannot schedule
     a reliable background reminder.
   - **Calendar:** offer the Google Calendar draft link; explain the event is
     created only when the user saves it there.
   - **WhatsApp:** press **Open WhatsApp**; the composer opens with the message
     prefilled. Press **Send** manually.

> "On the web, EldenOS is honest about what it can and cannot do. It opens
> WhatsApp with the message ready, and it does not claim the reminder will fire
> when the app is closed."

## Honest final result (2:20 – 2:45)

1. Press **Listen to the results**.
2. Show the written result summary and the plan status.

> "EldenOS reports exactly what happened."

## Fallback plan

| Problem | What to do on camera |
| --- | --- |
| No HTTPS | Say microphone needs HTTPS; type the instruction. |
| Microphone denied | Show the message; type instead. |
| Wispr not configured | Show the clear message; type instead. |
| Wispr error/timeout | Show the error; retry once, then type. |
| Backend unreachable | Show the connection message; check Docker. |
| WhatsApp not installed | Show the error; do not claim it opened. |

Never script a fake success.

## Recording checklist

- [ ] Phone screen recording includes the mic, the transcript and the composer.
- [ ] Audio captures the spoken read-back and narration.
- [ ] No real personal data visible (use a test contact).
- [ ] Final status matches what actually happened.
- [ ] Length ≤ 2:45.
- [ ] Uploaded to YouTube and linked in the submission.

> No video has been recorded or uploaded as part of this milestone.
