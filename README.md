# Browser Voice TTS

Highlight text on a page, right-click, and choose **Read aloud**. In Muse, hover over an assistant reply and click the speaker beside **More options** to read the full reply. Playback runs in the background. Click the extension icon for a compact popup with pause, resume, stop, replay, and an option to paste text.

**Desktop Chrome 116+ · Manifest V3 · MIT** · [Privacy and permissions](PRIVACY.md)

## Load in Chrome

Open `chrome://extensions` in desktop Chrome. If Browser Voice TTS is already loaded from this project, click its **Reload** button. To install from scratch, turn on **Developer mode**, click **Load unpacked**, and select this project's `extension` folder. Pin the extension to keep the controls and playback indicator in the toolbar.

In a second Chrome profile, load the same `extension` folder and connect it to the same local helper once. Refresh any open Muse chat after installing or reloading the extension.

System voices are available as soon as the extension loads. Voice and speed preferences apply when you start playback. The latest passage stays in memory for replay until Chrome closes or the extension reloads.

## Optional ElevenLabs setup

System voices work without a server, account or API key. For cloud voices, run the included Node.js 22+ helper on the same computer as Chrome. The helper sends the passages you choose to ElevenLabs, which may charge your account. Keep the key and pairing code private.

1. For a fresh setup, create a restricted ElevenLabs API key with **Text to Speech** access. From the **Voices** page, use the menu next to the voice you want to copy its **Voice ID**. [ElevenLabs API keys](https://elevenlabs.io/app/settings/api-keys) · [Key restrictions](https://elevenlabs.io/docs/api-reference/authentication)
2. For a fresh setup, create the local configuration file in this project folder and open it in TextEdit.

   ```sh
   cp -n .env.example .env
   chmod 600 .env
   open -e .env
   ```

   Put your key after `ELEVENLABS_API_KEY=` and save it. Set `ELEVENLABS_VOICE_ID` if you want the helper to fill in an initial voice for Chrome.
3. From the repository root, run `node --env-file=.env bridge/server.mjs`. Leave the terminal open and copy the pairing code it prints. Press Control-C to stop the helper. For a persistent macOS launcher, see below.
4. In Chrome, click the extension icon, open **Voice settings**, and choose **ElevenLabs**. Paste the **Helper pairing code**, then click **Connect helper** and allow access to the local helper if Chrome prompts you. Paste your **Voice ID** if the field is still empty.
5. Try this in **Paste text**, use **Read aloud** on a selection, or click the speaker on a Muse reply.

   ```text
   [whispers] Okay, listen closely. [laughs] That's better.
   ```

The helper makes authenticated calls to ElevenLabs from your computer. The Chrome extension stores the pairing code, voice ID, and model. **Helper connected** confirms the local connection. Reading a sample checks your ElevenLabs key, voice, and available quota.

## Voice and playback

- **Eleven v3** is the default ElevenLabs model. It uses the single-voice Text to Speech endpoint and accepts inline audio tags. **Eleven v4** is available in the model picker through ElevenLabs' Text to Dialogue endpoint. If v4 returns a permissions error, check that your key and plan allow that endpoint. [Eleven v3 endpoint](https://elevenlabs.io/docs/api-reference/text-to-speech/convert) · [Eleven v4 endpoint](https://elevenlabs.io/docs/api-reference/text-to-dialogue/convert) · [Audio tags](https://elevenlabs.io/docs/overview/capabilities/text-to-speech/best-practices)
- Long passages are split at paragraph or sentence boundaries where possible. The first chunk is shorter to get speech started. The player prepares one more chunk while the current one plays, so ElevenLabs may already have processed some of the next chunk when you stop. [ElevenLabs API pricing](https://elevenlabs.io/pricing/api)
- Choose **System voice** in the popup for reading processed on your device. The same selection menu and playback controls apply. [Chrome TTS](https://developer.chrome.com/docs/extensions/reference/api/tts)

The Muse speaker appears with the reply’s existing hover controls. It skips code blocks and keeps inline audio tags. Highlight text before right-clicking in Muse to bring up Chrome’s **Read aloud** menu.

## Optional macOS launcher

On macOS 13 or later with Xcode Command Line Tools and Node.js 22+ in `/opt/homebrew/bin` or `/usr/local/bin`, run the following from the repo root after configuring the key. Stop any foreground helper first.

```sh
bash bridge/build-helper-app.sh
open Browser-Voice-Helper.app
```

lay until Chrome closes or the extension reloads.

## Optional ElevenLabs setup

System voices work without a server, account or API key. For cloud voices, run the included Node.js 22+ helper on the same computer as Chrome. The helper sends the passages you choose to ElevenLabs, which may charge your account. Keep the key and pairing code private.

1. For a fresh setup, create a restricted ElevenLabs API key with **Text to Speech** access. From the **Voices** page, use the menu next to the voice you want to copy its *To remove the login service, quit the launcher and run the following commands before deleting the project folder.

```sh
launchctl bootout "gui/$(id -u)/local.browser-voice.helper"
rm -f "$HOME/Library/LaunchAgents/local.browser-voice.helper.plist"
```

## Development

Run `npm test` with Node 22+. No dependencies, API key or network access are needed. Tests cover speech boundaries, local voice filtering, permissions, Mac launcher configuration, and mocked provider responses.

To check a change in Chrome, reload the extension, refresh Muse and try a selection, a pasted paragraph and a reply with a code block. Check pause, resume, stop and replay. If Muse changes its controls, the selection menu and paste box are independent fallbacks.

Please report issues with the Chrome version, operating system, voice provider and a short synthetic example. Leave private conversations, keys and pairing codes out of reports.
