# Voice

With voice on, you can speak a prompt to a session, talk to Cora, and have replies read back to you. This page covers setting voice up, push to talk, "Hey Cora", and reading aloud.

Voice is off until you turn it on. It uses your own ElevenLabs account for speech.

## Set it up

1. Open **Settings › Voice** and turn on **Turn on voice**.
2. In ElevenLabs, open **Developers › API keys › Create key** and give the key the permissions below.
3. Paste the key into **ElevenLabs key** and choose **Save**.

| Permission | What it is for |
|---|---|
| **Text to Speech** | Reading replies aloud, and Cora's spoken answers |
| **Speech to Text** | Push to talk, talking to Cora, and "Hey Cora" |
| **Voices: read** | Listing your own voices in Settings |

Cora checks the key and marks what it can do: **read aloud**, **push-to-talk** and **your voice list**. The key stays with Cora on this PC. **Remove** takes it out.

## Talk to a session

Push to talk turns what you say into a prompt for the session you are looking at.

1. Hold `Ctrl+Shift+Space` anywhere in Cora, the terminal included.
2. Speak. Your words appear as they are recognised, with the session's name.
3. Let go.

You can also click the mic in the composer and talk. Your words land in the composer to check.

**To sessions** sets what happens when you let go:

| Choice | What happens |
|---|---|
| **Review, Enter sends** | Your words wait for you to check. `Enter` sends, `Esc` cancels. This is the default. |
| **Send at once** | Your words go straight to the session. |

If the session does not run inside Cora, `Enter` copies your words to the clipboard.

## Talk to Cora

Talking to [Cora](cora.md) is a conversation: you speak, Cora answers aloud, you reply. It needs Cora's agent on.

| How | What to do |
|---|---|
| Hold a key | Hold `Ctrl+Space` anywhere in Cora, speak, and let go |
| Hold the orb | Press and hold Cora's orb, speak, and let go |
| Click | Choose **Talk** on Cora's card, or the mic in its console. Cora listens until you pause. |
| From anywhere in Windows | Press `Ctrl+Alt+Space` in the desktop app. Cora comes to the front and listens. Press it again to stop. |

These settings shape the conversation:

| Setting | What it does |
|---|---|
| **Talking to Cora** | **Send when I stop** sends your words when you finish. **Review, Enter sends** lets you check them first. |
| **Stop listening** | After a click to talk, how long a pause ends it, or **When I click**. Holding a key always listens until you let go. |
| **Answer straight away** | A quick spoken line when your words go, while the full answer comes. Each one is a small Haiku call. |
| **Say replies aloud** | In **Settings › Cora Orchestrator**. Cora says a short line with each reply. |

## "Hey Cora"

With the wake word on, you say "Hey Cora", wait for the chime, then speak.

Turn on **Listen for "Hey Cora"** in **Settings › Voice**. The wake word is recognised on your device. Nothing you say leaves it until Cora hears "Hey Cora". It needs voice on, a key with **Speech to Text**, and Cora's agent running.

- **Sensitivity** chooses between **Fewer false starts**, **Balanced** and **Catches more**.
- **Keep listening after Cora answers** gives you a few seconds to follow up without the wake word.
- **The mic on Cora's card** shows that it is listening. Click it to mute the wake word on this device, and again to listen.
- **It waits** while something else is listening or speaking.

On a phone or tablet, "Hey Cora" starts muted, so a device in your pocket does not keep its microphone open. Click the mic on Cora's card there to turn it on.

## Reading aloud

**Read aloud** sets what is read to you without asking:

| Choice | What you hear |
|---|---|
| **Only when I click** | Nothing on its own. Every reply has a speaker button. |
| **Short summaries** | At the end of each turn, Claude says a sentence or two written to be heard. A session you are not looking at is named first. This is the default, and it applies to sessions started after you choose it. |
| **Full replies** | Each finished reply in the session you are looking at, without code blocks. **Read up to** sets how much. |

Under **Also say it when**, Cora announces events in a short line:

| Announcement | Starts |
|---|---|
| **A session needs a permission decision** | On |
| **A background command finishes** | On |
| **A tool fails**, in the session you are looking at | Off |
| **A GitLab pipeline finishes**, one a session follows | On |

Lines wait their turn, and nothing is said while you are talking.

### Muting and stopping

| To | Do this |
|---|---|
| Mute one session | Click the speaker by its transcript |
| Mute every session | Click the speaker by **Sessions** in the left nav |
| Mute Cora | Click the speaker on Cora's card |
| Stop what is being said | Press `Esc`, or run **Stop speaking** from the command palette |

A muted session still reads a reply when you click its speaker button.

### On a phone or tablet

A browser on a phone or tablet plays no sound until you touch the page. When a line is waiting, Cora shows "Tap anywhere to let Cora speak on this device" and says it after your tap.

## Voices and how they sound

| Setting | What it sets |
|---|---|
| **Voice** | The voice for your sessions, from your ElevenLabs voices |
| **Cora's voice** | A second voice for Cora, or **Same as sessions** |
| **Sessions' voices** | **The same voice for all**, or **Each its own** from the voices you tick |
| **Voice ID** | Any ElevenLabs voice, by its ID |
| **Model** | Faster models start speaking sooner, slower ones sound more natural |
| **Steadiness**, **Pace** | How steady and how fast the voice is |
| **Volume** | How loud Cora speaks on this device |
| **Direction**, **Cora's direction** | A few words on how lines sound, such as `[relaxed, warm, unhurried]`. Needs a v3 or v4 model. |
| **Style** | How much character the voice has. Not on v4, Flash or Turbo models. |
| **Pronunciations** | Say one word as another, for example `kubectl` as `cube control` |

## Shortcuts

| Keys | What they do |
|---|---|
| `Ctrl+Shift+Space` (hold) | Speak a prompt to the session you are looking at |
| `Ctrl+Space` (hold) | Talk to Cora |
| `Ctrl+Alt+Space` | Talk to Cora from anywhere in Windows. Press again to stop. |
| `Enter` / `Esc` | Send or cancel the words you are reviewing |
| `Esc` | Stop reading aloud |

All shortcuts are in the [Reference](reference.md).

## Good to know

- Speech goes through your ElevenLabs account and counts toward its usage. Your voice is sent only while Cora is listening. See [Security and privacy](security-and-privacy.md).
- A key without **Speech to Text** can still read aloud.
- The command palette (`Ctrl+K`) has **Turn voice on** and **Turn voice off**.
- If Windows blocks the microphone, allow it in **Windows Settings › Privacy › Microphone**.
