export const helperUrl = "http://127.0.0.1:18763";
export const helperPermission = { origins: ["http://127.0.0.1/*"] };
export const voiceIdPattern = /^[a-zA-Z0-9_-]{1,80}$/;
export const codePattern = /^[a-zA-Z0-9_-]{32}$/;

export const defaultPreferences = {
  provider: "system",
  voiceName: "",
  voiceLanguage: "",
  rate: 1,
  elevenVoiceId: "",
  elevenModel: "eleven_v3",
  pairingCode: "",
};

export const idlePlayback = { phase: "idle", message: "" };

export function isActive(playback) {
  return ["loading", "playing", "paused"].includes(playback.phase);
}

export async function systemVoices() {
  const voices = await chrome.tts.getVoices();
  return voices.filter((voice) => voice.voiceName && !voice.remote && !voice.extensionId);
}

export function preferredVoice(voices, preferences) {
  const language = chrome.i18n.getUILanguage().toLowerCase();
  return voices.find((voice) =>
    voice.voiceName === preferences.voiceName && voice.lang === preferences.voiceLanguage)
    ?? voices.find((voice) => voice.lang?.toLowerCase() === language)
    ?? voices[0];
}
