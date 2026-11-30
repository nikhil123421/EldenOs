# EldenOS Demo Script

Target length: **2 minutes 45 seconds**. Record on a physical Android phone with
the preview APK installed, the Docker backend running on the laptop, and both
devices on the same Wi-Fi.

> This script describes what to demonstrate. It does **not** claim that any
> operation succeeded unless it actually ran on the device during the recording.
> If an integration fails on camera, say so and show the honest status.

## Pre-flight checklist (before recording)

- [ ] `docker compose up -d` — `eldenos-db-1`, `eldenos-backend-1`,
      `eldenos-web-1` all healthy (`docker compose ps`).
- [ ] `http://localhost:8000/health` returns `{"status":"ok","db":"ok"}`.
- [ ] Laptop LAN IP confirmed with `ipconfig`; `EXPO_PUBLIC_API_URL` for the
      `preview` environment points at `http://<LAN-IP>:8000`.
- [ ] Phone and laptop on the same Wi-Fi network.
- [ ] Windows Firewall allows inbound TCP 8000 (private network).
- [ ] Preview APK installed; app opens without Metro.
- [ ] Connection indicator shows **Connected**.
- [ ] Wispr Flow installed and its floating button visible.
- [ ] A contact named **Rahul** exists in the phone's contacts with a phone
      number.
- [ ] WhatsApp installed and logged in.
- [ ] Notifications and Calendar permissions not yet granted (so the prompts
      appear on camera). If already granted, mention that they were granted
      earlier.
- [ ] Phone screen recording or a second camera ready; notifications visible.
- [ ] Do a silent dry run of the full flow once.

## The problem (0:00 – 0:20)

> "Many elderly people in India find it hard to type on a phone. They know what
> they want to do — take medicine, see the doctor, message a family member — but
> the phone makes it difficult. EldenOS lets them just say it."

Show the EldenOS home screen with the large text box.

## Voice dictation with Wispr Flow (0:20 – 0:45)

1. Tap the instruction text box (show the focus border).
2. Press the **Wispr Flow** floating button.
3. Say clearly:

   > "Remind me to take my medicine tomorrow at 8 AM, add my doctor's
   > appointment tomorrow at 10 AM to my calendar, and prepare a WhatsApp
   > message for Rahul saying I will meet him after the appointment."

4. Show the transcribed text in the box. Edit one word to prove it is a real,
   editable text field.

> "Wispr Flow is a separate dictation app. It types into EldenOS's own text box.
> EldenOS never records audio itself."

## Parsing into three actions (0:45 – 1:05)

1. Press **Prepare my plan**.
2. Show the three action cards: Reminder, Calendar event, WhatsApp message, each
   with the real date and time EldenOS understood.

> "EldenOS understood three separate actions, with the real dates and times."

## Spoken read-back (1:05 – 1:25)

1. Press **Listen to my plan**.
2. Let the phone read the summary aloud (it lists each action with its date and
   time).
3. Press **Stop speaking** partway through to show it can be stopped.
4. Point at the written summary under the button.

> "Everything it says is also written on screen, and you can stop it at any
> time."

If Hindi is installed, switch the language control to **हिन्दी** and press
**Listen to my plan** again to show the Hindi voice. If not, say:

> "This phone does not have a Hindi voice installed, so EldenOS keeps the
> written summary and tells you spoken Hindi is unavailable."

## Confirmation (1:25 – 1:40)

1. Press **Confirm these actions**.
2. Show the confirmation banner and the spoken confirmation
   (**Listen to my confirmation**).

> "Confirming approves the plan. Nothing has been carried out yet."

## Real reminder and calendar creation (1:40 – 2:05)

1. Press **Execute approved actions**.
2. Allow the notification permission prompt.
3. Allow the calendar permission prompt.
4. Show the reminder card change to **Reminder scheduled** and the calendar card
   to **Calendar event created**.
5. Open the phone's notification list or calendar app briefly to show the real
   entry.

> "These are real Android notifications and real calendar events, created on
> this phone."

## WhatsApp composer and manual send (2:05 – 2:30)

1. On the WhatsApp action, press **Choose recipient**.
2. Pick **Rahul** in the system contact picker.
3. Show the recipient, phone number and message for review.
4. Press **Open WhatsApp**.
5. WhatsApp opens with the message prefilled. Press **Send** manually.
6. Return to EldenOS; the action shows **WhatsApp composer opened**.

> "EldenOS opens WhatsApp with the message ready. You press Send yourself.
> EldenOS records that the composer opened — it never claims the message was
> sent."

## Honest final result (2:30 – 2:45)

1. Press **Listen to the results**.
2. Show the written result summary and the plan status.

> "EldenOS reports exactly what happened: the reminder is scheduled, the
> calendar event was created, and the WhatsApp message was prepared for you to
> send."

## Fallback plan

If something fails on camera, keep going and show the real state:

| Problem | What to do on camera |
| --- | --- |
| Phone cannot reach the backend | Show the **Offline** indicator, say the laptop and phone must be on the same Wi-Fi, then retry. If it still fails, switch to the browser demo at `http://localhost:8080` and state clearly that device integrations are Android-only. |
| Wispr Flow not working | Type the instruction manually and say dictation is handled by a separate app. |
| Notification permission denied | Show the message, say the plan stays confirmed, and offer **Retry execution** after enabling notifications. |
| Calendar permission denied | Show the failed calendar card; the reminder and WhatsApp still proceed. |
| No writable calendar | Show the clear error; do not claim the event was created. |
| Contact picker cancelled | Show that the action stays pending and can be retried. |
| WhatsApp not installed | Show the error; do not claim the composer opened. |
| Hindi voice missing | Show the "spoken Hindi not available" notice and the written summary. |

Never script a fake success. If an operation did not run, say so.

## YouTube recording checklist

- [ ] Screen recording captures the full phone screen, including permission
      prompts and the WhatsApp composer.
- [ ] Audio captures the spoken read-back and the narration.
- [ ] No personal phone numbers, contacts or messages of real people are
      visible (use a test contact).
- [ ] The final plan status shown matches what actually happened.
- [ ] Length is at or under 2:45.
- [ ] Video uploaded to YouTube and the link added to the submission.

> No video has been recorded or uploaded as part of this milestone.
