# Manifest Anything

A personal manifestation practice app for iPhone and Windows. One codebase, installable on both, works offline.

## What is inside

| Screen | What it does |
| --- | --- |
| Today | Greeting, streak, daily affirmation, focus intention, morning and evening practice checklists |
| Affirm | Affirmation library by life area, favourites, full-screen breathing practice with optional voice |
| Audio | Track builder: solfeggio tone (174 to 963 Hz, 432 Hz or custom), binaural beat, noise bed, and your own recorded voice from clear down to subliminal level. Plays with the screen locked and can be saved as a WAV file |
| Higher mind | Higher consciousness: five binaural tone journeys made on the device (alpha, theta, delta) that glide down, hold and bring you back, with an optional AI-voice guide in and out; plus a library for your own session recordings with resume, progress by series and a note after each session |
| Vision | Vision board with images and words, plus a full-screen focus slideshow |
| Trader focus | Identity affirmations, pre-market check-in and post-session review, written trading rules with a pre-trade checklist, trade journal comparing plan-followed vs plan-broken results, and a two-minute tilt reset |
| Quit nicotine | Live nicotine-free streak, money saved, health milestones, craving SOS (five-minute wave timer with reasons and coping steps), daily check-in, reasons, affirmations, craving log and free support lines |
| Intentions | Goals written with WOOP: wish, outcome, obstacle, if-then plan |
| Visualise | Guided, narrated sessions: breathing, WOOP, process rehearsal, living in the end, best possible self |
| Journal | Gratitude, scripting, best possible self, 3-6-9 writing, evidence and wins |
| Habits | Daily habit tracker with cues, streaks and a 66-day progress bar |
| Insights | Streaks, heatmap and practice totals |
| Research | Plain-language summary of the evidence behind every feature |
| Settings | AI voice, device voice, sync, calendar reminders, backup and restore |

## Install

Open the app's web address, then:

- **iPhone**: use Safari, tap Share, then **Add to Home Screen**.
- **Windows**: use Edge or Chrome, click the install icon in the address bar, or menu → Apps → **Install this site as an app**.

## Sync between devices

Data is stored on each device. Optional sync uses a private GitHub repository that only you can read.

1. Create a fine-grained personal access token at <https://github.com/settings/personal-access-tokens/new>. Under Repository access choose **Only select repositories** and pick your private data repository. Under Permissions → Repository permissions set **Contents** to **Read and write**.
2. In the app open Settings → Sync, enter the data repository (`owner/name`) and the token, and press **Turn on sync**.
3. Repeat step 2 on each device with the same values.

The app syncs when it opens, when you return to it, and shortly after changes.

## AI voice

Settings → AI voice downloads a neural text-to-speech model (Kokoro, about 88 MB, once) that runs entirely in the browser. Each spoken line is generated once, saved as a clip and synced, so other devices can play it without the model. Clips can also be added to audio studio tracks. See `THIRD_PARTY.md` for licenses.

## Tech

No build step: plain HTML, CSS and JavaScript modules, IndexedDB for storage, a service worker for offline use, Web Audio for rendering tracks. The only vendored code is the AI voice runtime in `tts/`. Any static host works. `.github/workflows/pages.yml` deploys to GitHub Pages.

Run locally with `python3 -m http.server` in this folder and open <http://localhost:8000>.

This app supports personal growth. It is not medical or mental health treatment.
