import { helperUrl } from "./settings.js";

let current;

function report(job, phase, message) {
  job.phase = phase;
  chrome.runtime.sendMessage({
    target: "reader", type: "status", id: job.id, phase, message,
  }).catch(() => {});
}

function releaseTrack(job) {
  const track = job.track;
  job.track = undefined;
  if (!track) return;
  track.media.pause();
  track.media.removeAttribute("src");
  track.media.load();
  URL.revokeObjectURL(track.url);
}

function finish(job, phase, message) {
  if (job !== current) return;
  current = undefined;
  job.controller.abort();
  releaseTrack(job);
  report(job, phase, message);
}

async function synthesize(job, index) {
  try {
    const response = await fetch(`${helperUrl}/speech`, {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.any([job.controller.signal, AbortSignal.timeout(65_000)]),
      headers: {
        Authorization: `Bearer ${job.pairingCode}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text: job.chunks[index], voiceId: job.voiceId, model: job.model }),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      return { error: data.error || `The ElevenLabs helper returned HTTP ${response.status}.` };
    }
    return { blob: await response.blob() };
  } catch (error) {
    const message = error.name === "TimeoutError"
      ? "ElevenLabs did not return audio in time."
      : "Could not reach the ElevenLabs helper. Open Browser Voice Helper and click Restart.";
    return { error: message };
  }
}

async function playChunk(job, index, request) {
  try {
    job.next = undefined;
    const progress = job.chunks.length > 1 ? ` · ${index + 1} of ${job.chunks.length}` : "";
    report(job, "loading", `Generating ElevenLabs audio${progress}…`);
    const result = await (request ?? synthesize(job, index));
    if (job !== current) return;
    if (result.error) {
      finish(job, "error", result.error);
      return;
    }

    const url = URL.createObjectURL(result.blob);
    const media = new Audio(url);
    const track = { media, url };
    job.track = track;
    media.playbackRate = job.rate;
    media.addEventListener("error", () => {
      if (job.track === track) finish(job, "error", "Chrome could not decode the ElevenLabs audio.");
    });
    media.addEventListener("ended", () => {
      if (job !== current || job.track !== track) return;
      releaseTrack(job);
      if (index + 1 === job.chunks.length) finish(job, "idle", "Finished.");
      else void playChunk(job, index + 1, job.next);
    });

    await media.play();
    if (job !== current || job.track !== track) return;
    report(job, "playing", `Reading with ElevenLabs${progress}…`);
    job.next = index + 1 < job.chunks.length ? synthesize(job, index + 1) : undefined;
  } catch {
    finish(job, "error", "Chrome could not start ElevenLabs audio playback.");
  }
}

function togglePause(job) {
  const track = job.track;
  if (!track) return;

  if (job.phase === "playing") {
    track.media.pause();
    report(job, "paused", "Paused.");
  } else if (job.phase === "paused") {
    track.media.play().then(() => {
      if (job === current && job.track === track) report(job, "playing", "Reading with ElevenLabs…");
    }).catch(() => {
      finish(job, "error", "Chrome could not resume ElevenLabs audio playback.");
    });
  }
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.target !== "audio" || sender.id !== chrome.runtime.id || sender.tab) return;

  if (message.type === "play" && !current) {
    current = { ...message, controller: new AbortController() };
    void playChunk(current, 0);
    respond({ ok: true });
  } else if (current?.id === message.id && ["stop", "toggle-pause"].includes(message.type)) {
    if (message.type === "stop") finish(current, "idle", "Stopped.");
    else togglePause(current);
    respond({ ok: true });
  }
});

window.addEventListener("pagehide", () => current?.controller.abort());
