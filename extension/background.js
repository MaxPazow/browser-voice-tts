import {
  codePattern, defaultPreferences, helperPermission, idlePlayback, isActive, preferredVoice,
  systemVoices, voiceIdPattern,
} from "./settings.js";
import { splitForSpeech } from "./text.js";

const menuId = "read-selection";
const audioDocument = "audio.html";
const badges = {
  loading: ["…", "#635587"],
  playing: ["▶", "#5741b6"],
  paused: ["Ⅱ", "#635587"],
  error: ["!", "#a52d41"],
};

let nativeJob;
let commands = Promise.resolve();

function runCommand(command) {
  const next = commands.then(command);
  commands = next.catch(() => {});
  return next;
}

async function snapshot() {
  return chrome.storage.session.get({ playback: idlePlayback, lastPassage: "" });
}

async function publish(playback, text) {
  const update = { playback };
  if (text !== undefined) update.lastPassage = text;

  const [badge = "", color] = badges[playback.phase] ?? [];
  await chrome.storage.session.set(update);
  await Promise.all([
    chrome.action.setBadgeText({ text: badge }),
    chrome.action.setTitle({ title: playback.message || "Browser Voice TTS" }),
    ...(color ? [chrome.action.setBadgeBackgroundColor({ color })] : []),
  ]).catch(console.error);
}

async function hasAudioDocument() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [chrome.runtime.getURL(audioDocument)],
  });
  return contexts.length > 0;
}

function sendAudioCommand(type, details) {
  return chrome.runtime.sendMessage({ target: "audio", type, ...details });
}

async function stopPlayback(playback) {
  if (!isActive(playback)) return;

  if (playback.provider === "system") {
    clearInterval(nativeJob?.monitor);
    nativeJob = undefined;
    chrome.tts.stop();
  } else if (await hasAudioDocument()) {
    await sendAudioCommand("stop", { id: playback.id }).catch(() => {});
    await chrome.offscreen.closeDocument();
  }
}

function statusFor(job, phase, message) {
  return { id: job.id, provider: job.provider, phase, message };
}

async function finishNative(job, phase, message) {
  if (nativeJob !== job) return;
  clearInterval(job.monitor);
  nativeJob = undefined;
  await publish(statusFor(job, phase, message));
}

async function onNativeEvent(job, index, event) {
  if (nativeJob !== job || job.index !== index) return;
  switch (event.type) {
    case "end":
      job.index += 1;
      job.waiting = true;
      if (job.index === job.chunks.length) {
        await finishNative(job, "idle", "Finished.");
      } else if (!job.paused) {
        await speakNativeChunk(job);
      }
      break;
    case "interrupted":
    case "cancelled":
      await finishNative(job, "idle", "Playback interrupted.");
      break;
    case "error":
      await finishNative(job, "error", event.errorMessage || "Chrome could not play this voice.");
      break;
  }
}

async function speakNativeChunk(job) {
  const index = job.index;
  const progress = job.chunks.length > 1 ? ` · ${index + 1} of ${job.chunks.length}` : "";
  job.waiting = false;
  try {
    await chrome.tts.speak(job.chunks[index], {
      voiceName: job.voice.voiceName,
      lang: job.voice.lang,
      rate: job.rate,
      onEvent(event) {
        if (!["end", "interrupted", "cancelled", "error"].includes(event.type)) return;
        runCommand(() => onNativeEvent(job, index, event)).catch(console.error);
      },
    });
    await publish(statusFor(job, "playing", `Reading${progress}…`));
  } catch {
    await finishNative(job, "error", "Chrome could not play this system voice.");
  }
}

async function startNative(playback, text, preferences) {
  const voice = preferredVoice(await systemVoices(), preferences);
  if (!voice) throw new Error("Chrome could not find a local speech voice.");

  const job = {
    ...playback, voice, rate: preferences.rate, chunks: splitForSpeech(text),
    index: 0, paused: false, waiting: false,
  };
  nativeJob = job;
  // Monitor Chrome speech during long readings and pauses. API activity keeps
  // the worker available for the next utterance or a Resume command.
  job.monitor = setInterval(() => {
    const index = job.index;
    chrome.tts.isSpeaking().then((speaking) => {
      if (speaking) return;
      return runCommand(() => {
        if (nativeJob === job && job.index === index && !job.paused) {
          return finishNative(job, "idle", "Finished.");
        }
      });
    }).catch(console.error);
  }, 20_000);
  await speakNativeChunk(job);
}

async function startCloud(playback, text, preferences) {
  const { pairingCode, elevenVoiceId, elevenModel, rate } = preferences;
  if (!codePattern.test(pairingCode) || !await chrome.permissions.contains(helperPermission)) {
    throw new Error("Connect the ElevenLabs helper in Voice settings.");
  }
  if (!voiceIdPattern.test(elevenVoiceId)) {
    throw new Error("Enter an ElevenLabs Voice ID in Voice settings.");
  }

  if (!await hasAudioDocument()) {
    await chrome.offscreen.createDocument({
      url: audioDocument,
      reasons: ["AUDIO_PLAYBACK", "BLOBS"],
      justification: "Play synthesized audio from temporary blobs after the popup closes.",
    });
  }
  const result = await sendAudioCommand("play", {
    id: playback.id, pairingCode, voiceId: elevenVoiceId, model: elevenModel, rate,
    chunks: splitForSpeech(text, 1800, 750),
  });
  if (!result?.ok) throw new Error("Chrome could not start the ElevenLabs player.");
}

async function read(text) {
  const passage = typeof text === "string" ? text.trim() : "";
  if (!passage) return;

  const [{ playback: previous }, preferences] = await Promise.all([
    snapshot(),
    chrome.storage.local.get(defaultPreferences),
  ]);
  await stopPlayback(previous);

  const provider = preferences.provider === "elevenlabs" ? "elevenlabs" : "system";
  const playback = {
    id: crypto.randomUUID(), provider, phase: "loading",
    message: provider === "elevenlabs" ? "Generating ElevenLabs audio…" : "Starting…",
  };
  await publish(playback, passage);

  try {
    if (provider === "elevenlabs") {
      await startCloud(playback, passage, preferences);
    } else {
      await startNative(playback, passage, preferences);
    }
  } catch (error) {
    await stopPlayback(playback);
    await publish(statusFor(playback, "error", error.message || "Could not start playback."));
  }
}

async function togglePause(playback) {
  if (!["playing", "paused"].includes(playback.phase)) return;
  if (playback.provider === "elevenlabs") {
    const result = await sendAudioCommand("toggle-pause", { id: playback.id }).catch(() => null);
    if (!result?.ok) await publish(statusFor(playback, "idle", "Playback interrupted."));
    return;
  }

  if (!nativeJob) {
    await publish(statusFor(playback, "idle", "Playback interrupted."));
    return;
  }
  nativeJob.paused = playback.phase === "playing";
  if (nativeJob.paused) {
    chrome.tts.pause();
    await publish(statusFor(playback, "paused", "Paused."));
  } else {
    chrome.tts.resume();
    if (nativeJob.waiting) await speakNativeChunk(nativeJob);
    else await publish(statusFor(playback, "playing", "Reading…"));
  }
}

async function updateCloudStatus(message) {
  const { playback } = await snapshot();
  if (playback.provider !== "elevenlabs" || playback.id !== message.id || !isActive(playback)) return;
  const update = statusFor(playback, message.phase, message.message);
  await publish(update);
  if (!isActive(update) && await hasAudioDocument()) await chrome.offscreen.closeDocument();
}

async function handlePopup(message) {
  if (message.type === "read") return read(message.text);

  const current = await snapshot();
  if (message.type === "snapshot") {
    const { playback } = current;
    if (isActive(playback)) {
      const stillRunning = playback.provider === "system" ? nativeJob : await hasAudioDocument();
      if (!stillRunning) {
        current.playback = statusFor(playback, "idle", "Playback interrupted.");
        await stopPlayback(playback);
        await publish(current.playback);
      }
    }
    return current;
  }
  if (message.type === "toggle-pause") return togglePause(current.playback);
  if (message.type === "stop") {
    await stopPlayback(current.playback);
    await publish(statusFor(current.playback, "idle", "Stopped."));
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: menuId, title: "Read aloud", contexts: ["selection"] });
  });
  chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" }).catch(console.error);
  chrome.storage.session.remove(["playback", "lastPassage"]).catch(console.error);
  chrome.action.setBadgeText({ text: "" }).catch(console.error);
});

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId === menuId) runCommand(() => read(info.selectionText)).catch(console.error);
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.target !== "reader") return;

  const popup = sender.url === chrome.runtime.getURL("panel.html");
  const audio = sender.url === chrome.runtime.getURL(audioDocument) && message.type === "status";
  const muse = message.type === "read-reply" && sender.tab && sender.frameId === 0
    && sender.origin === "https://muse.ai";
  if (!popup && !audio && !muse) return;

  runCommand(() => {
    if (muse) return read(message.text);
    if (popup) return handlePopup(message);
    return updateCloudStatus(message);
  }).then(
    (result) => respond({ ok: true, ...(result ?? {}) }),
    (error) => respond({ ok: false, error: error.message || "Could not update playback." }),
  );
  return true;
});
