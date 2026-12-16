import { timingSafeEqual } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export const helperHost = "127.0.0.1";
export const helperPort = 18763;

const maxTextLength = 1800;
const maxRequestBytes = 16_384;
const extensionOrigin = /^chrome-extension:\/\/[a-p]{32}$/;
const voiceIdPattern = /^[a-zA-Z0-9_-]{1,80}$/;
const allowedModels = new Set(["eleven_v3", "eleven_v4"]);

function sendJson(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

function fail(response, status, error) {
  sendJson(response, status, { error });
}

async function readSpeechRequest(request) {
  const parts = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxRequestBytes) return null;
    parts.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(parts).toString("utf8"));
    if (typeof data?.text !== "string" || !data.text.trim() || data.text.length > maxTextLength) {
      return null;
    }
    if (typeof data.voiceId !== "string" || !voiceIdPattern.test(data.voiceId)
        || !allowedModels.has(data.model)) return null;
    return data;
  } catch {
    return null;
  }
}

function elevenLabsRequest({ text, voiceId, model }) {
  const dialogue = model === "eleven_v4";
  const path = dialogue ? "text-to-dialogue" : `text-to-speech/${encodeURIComponent(voiceId)}`;
  const payload = dialogue
    ? { model_id: model, inputs: [{ text, voice_id: voiceId }] }
    : { model_id: model, text };
  return {
    url: `https://api.elevenlabs.io/v1/${path}?output_format=mp3_44100_128`,
    body: JSON.stringify(payload),
  };
}

async function reportElevenLabsError(response, upstream) {
  const data = await upstream.json().catch(() => ({}));
  const status = data?.detail?.status;
  const outOfCredits = ["quota_exceeded", "insufficient_credits", "payment_required"].includes(status);
  if (outOfCredits || upstream.status === 402) {
    fail(response, 402, "ElevenLabs reports insufficient credits or a key quota limit.");
  } else if ([401, 403].includes(upstream.status)) {
    fail(response, 403, "ElevenLabs rejected the API key or its permissions for this model.");
  } else if (upstream.status === 404) {
    fail(response, 404, "ElevenLabs could not find this voice or model.");
  } else if (upstream.status === 429) {
    fail(response, 429, "ElevenLabs is rate limiting this workspace. Try again shortly.");
  } else if ([400, 422].includes(upstream.status)) {
    fail(response, 422, "ElevenLabs could not use this voice or model. Check the Voice ID and model.");
  } else {
    fail(response, 502, `ElevenLabs returned HTTP ${upstream.status}.`);
  }
}

export function createSpeechHandler({ apiKey, pairingCode, defaultVoiceId, requestAudio = fetch }) {
  const expected = Buffer.from(`Bearer ${pairingCode}`);

  return async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    const origin = request.headers.origin;

    if (request.headers.host !== `${helperHost}:${helperPort}`
        || (origin && !extensionOrigin.test(origin))) {
      fail(response, 403, "Open the helper from the Chrome extension.");
      return;
    }
    if (origin) {
      response.setHeader("Access-Control-Allow-Origin", origin);
      response.setHeader("Vary", "Origin");
      if (request.method === "OPTIONS") {
        response.writeHead(204, {
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Authorization, Content-Type",
          "Access-Control-Allow-Private-Network": "true",
        });
        response.end();
        return;
      }
    }

    const received = Buffer.from(request.headers.authorization ?? "");
    if (received.length !== expected.length || !timingSafeEqual(expected, received)) {
      fail(response, 401, "Reconnect using Copy Pairing Code in Browser Voice Helper.");
      return;
    }
    if (request.method === "GET" && request.url === "/health") {
      const voiceId = typeof defaultVoiceId === "string" && voiceIdPattern.test(defaultVoiceId)
        ? defaultVoiceId
        : "";
      sendJson(response, 200, { ok: true, voiceId });
      return;
    }
    if (request.method !== "POST" || request.url !== "/speech") {
      fail(response, 404, "Unknown Browser Voice request.");
      return;
    }
    if (request.headers["content-type"]?.split(";")[0].trim() !== "application/json") {
      fail(response, 415, "Expected a JSON speech request.");
      return;
    }
    if (Number(request.headers["content-length"]) > maxRequestBytes) {
      fail(response, 413, "This speech chunk is too long.");
      return;
    }

    const disconnect = new AbortController();
    response.once("close", () => disconnect.abort());
    const signal = AbortSignal.any([disconnect.signal, AbortSignal.timeout(60_000)]);

    try {
      const speech = await readSpeechRequest(request);
      if (!speech) {
        fail(response, 400, "Expected a supported voice, model, and speech chunk.");
        return;
      }

      const { url, body } = elevenLabsRequest(speech);
      const upstream = await requestAudio(url, {
        method: "POST",
        headers: {
          "xi-api-key": apiKey,
          "Content-Type": "application/json",
          Accept: "audio/mpeg",
        },
        body,
        signal,
        redirect: "error",
      });
      if (!upstream.ok) {
        await reportElevenLabsError(response, upstream);
        return;
      }
      const contentType = upstream.headers.get("content-type");
      if (!upstream.body || (!contentType?.startsWith("audio/") && contentType !== "application/octet-stream")) {
        await upstream.body?.cancel();
        fail(response, 502, "ElevenLabs returned an unexpected audio format.");
        return;
      }
      response.writeHead(200, { "Content-Type": "audio/mpeg" });
      await pipeline(Readable.fromWeb(upstream.body), response, { signal });
    } catch {
      if (disconnect.signal.aborted || response.destroyed) return;
      if (response.headersSent) response.destroy();
      else if (signal.aborted) fail(response, 504, "ElevenLabs did not return audio in time.");
      else fail(response, 502, "The helper could not reach ElevenLabs. Check your internet connection.");
    }
  };
}
