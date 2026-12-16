import {
  codePattern, defaultPreferences, helperPermission, helperUrl, idlePlayback, isActive,
  preferredVoice, systemVoices, voiceIdPattern,
} from "./settings.js";

const form = document.querySelector("#reader");
const passage = document.querySelector("#passage");
const readButton = document.querySelector("#read");
const replayButton = document.querySelector("#replay");
const pauseButton = document.querySelector("#pause");
const stopButton = document.querySelector("#stop");
const status = document.querySelector("#status");
const provider = document.querySelector("#provider");
const currentProvider = document.querySelector("#current-provider");
const systemSettings = document.querySelector("#system-settings");
const elevenSettings = document.querySelector("#eleven-settings");
const voiceSelect = document.querySelector("#voice");
const voiceId = document.querySelector("#voice-id");
const model = document.querySelector("#model");
const pairingCode = document.querySelector("#pairing-code");
const connectButton = document.querySelector("#connect");
const connectionStatus = document.querySelector("#connection-status");
const rateInput = document.querySelector("#rate");
const rateValue = document.querySelector("#rate-value");

let voices = [];
let playback = idlePlayback;
let lastPassage = "";

function updateControls() {
  readButton.disabled = !passage.value.trim();
  replayButton.disabled = !lastPassage || isActive(playback);
  pauseButton.disabled = !["playing", "paused"].includes(playback.phase);
  pauseButton.textContent = playback.phase === "paused" ? "Resume" : "Pause";
  stopButton.disabled = !isActive(playback);
  status.textContent = playback.message || "Right-click selected text and choose Read aloud.";
}

function updateSettings() {
  const useEleven = provider.value === "elevenlabs";
  currentProvider.textContent = useEleven ? "ElevenLabs" : "System voice";
  systemSettings.hidden = useEleven;
  elevenSettings.hidden = !useEleven;
  rateValue.value = `${Number(rateInput.value)}×`;
}

function saveSettings() {
  const voice = voices[voiceSelect.value];
  updateSettings();
  chrome.storage.local.set({
    provider: provider.value,
    voiceName: voice?.voiceName ?? "",
    voiceLanguage: voice?.lang ?? "",
    elevenVoiceId: voiceId.value.trim(),
    elevenModel: model.value,
    rate: Number(rateInput.value),
  }).catch(() => { status.textContent = "Could not save voice settings."; });
}

async function sendCommand(type, details = {}) {
  const result = await chrome.runtime.sendMessage({ target: "reader", type, ...details });
  if (!result?.ok) throw new Error(result?.error || "Could not reach the player.");
  return result;
}

function playerCommand(type, details) {
  sendCommand(type, details).catch((error) => { status.textContent = error.message; });
}

async function connectHelper() {
  const code = pairingCode.value.trim();
  if (!codePattern.test(code)) {
    connectionStatus.textContent = "Use Copy Pairing Code in Browser Voice Helper.";
    return;
  }

  connectionStatus.textContent = "Connecting…";
  connectButton.disabled = true;
  try {
    const [allowed] = await Promise.all([
      chrome.permissions.request(helperPermission),
      chrome.storage.local.set({ pairingCode: code }),
    ]);
    if (!allowed) {
      connectionStatus.textContent = "Allow loopback access to connect to the helper.";
      return;
    }
    const response = await fetch(`${helperUrl}/health`, {
      headers: { Authorization: `Bearer ${code}` },
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(4000),
    });
    if (response.ok) {
      const defaults = await response.json();
      if (!voiceId.value.trim() && typeof defaults.voiceId === "string"
          && voiceIdPattern.test(defaults.voiceId)) {
        voiceId.value = defaults.voiceId;
        saveSettings();
      }
      connectionStatus.textContent = "Helper connected.";
    } else {
      connectionStatus.textContent = response.status === 401
        ? "Try copying the pairing code again from Browser Voice Helper."
        : "The helper returned an error.";
    }
  } catch {
    connectionStatus.textContent = "Open Browser Voice Helper, click Restart, and try again.";
  } finally {
    connectButton.disabled = false;
  }
}

async function initialize() {
  const [preferences, availableVoices, reader] = await Promise.all([
    chrome.storage.local.get(defaultPreferences),
    systemVoices().catch(() => []),
    sendCommand("snapshot"),
  ]);
  playback = reader.playback;
  lastPassage = reader.lastPassage;
  voices = availableVoices;
  provider.value = preferences.provider;
  model.value = preferences.elevenModel;
  voiceId.value = preferences.elevenVoiceId;
  pairingCode.value = preferences.pairingCode;
  rateInput.value = preferences.rate;

  if (voices.length) {
    voiceSelect.replaceChildren(...voices.map((voice, index) =>
      new Option(voice.lang ? `${voice.voiceName} · ${voice.lang}` : voice.voiceName, index)));
    voiceSelect.value = String(voices.indexOf(preferredVoice(voices, preferences)));
    voiceSelect.disabled = false;
  } else {
    voiceSelect.replaceChildren(new Option("No system voices found"));
  }
  updateSettings();
  updateControls();
}

chrome.storage.session.onChanged.addListener((changes) => {
  if (changes.playback) playback = changes.playback.newValue ?? idlePlayback;
  if (changes.lastPassage) lastPassage = changes.lastPassage.newValue ?? "";
  updateControls();
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  playerCommand("read", { text: passage.value });
});
passage.addEventListener("input", updateControls);
replayButton.addEventListener("click", () => playerCommand("read", { text: lastPassage }));
pauseButton.addEventListener("click", () => playerCommand("toggle-pause"));
stopButton.addEventListener("click", () => playerCommand("stop"));
connectButton.addEventListener("click", connectHelper);
for (const field of [provider, voiceSelect, voiceId, model, rateInput]) {
  field.addEventListener("change", saveSettings);
}
rateInput.addEventListener("input", updateSettings);

initialize().catch((error) => { status.textContent = error.message || "Could not open the player."; });
