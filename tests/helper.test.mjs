import { test } from "node:test";
import assert from "node:assert/strict";
import { Readable, Writable } from "node:stream";
import { createSpeechHandler, helperHost, helperPort } from "../bridge/speech.mjs";

async function read(model, reply) {
  const data = { voiceId: "demo", text: "Read this.", model };
  const request = Readable.from([Buffer.from(JSON.stringify(data))]);
  request.method = "POST";
  request.url = "/speech";
  request.headers = {
    host: helperHost + ":" + helperPort,
    authorization: "Bearer fixture",
    "content-type": "application/json"
  };
  const response = new Writable({ write(part, encoding, done) { this.text += part.toString(); done(); } });
  response.text = "";
  response.setHeader = () => {};
  response.writeHead = code => { response.status = code; };
  const requestAudio = async (url, options) => {
    response.endpoint = new URL(url).pathname;
    response.payload = JSON.parse(options.body);
    return reply ?? new Response("sample", { headers: { "content-type": "audio/mpeg" } });
  };
  await createSpeechHandler({ apiKey: "mock", pairingCode: "fixture", requestAudio })(request, response);
  return response;
}

test("v3 uses the voice path and streams the audio", async () => {
  const result = await read("eleven_v3");
  assert.equal(result.endpoint, "/v1/text-to-speech/demo");
  assert.equal(result.payload.text, "Read this.");
  assert.equal(result.status, 200);
  assert.equal(result.text, "sample");
});

test("v4 sends a dialogue input", async () => {
  const result = await read("eleven_v4");
  assert.equal(result.endpoint, "/v1/text-to-dialogue");
  assert.deepEqual(result.payload.inputs, [{ text: "Read this.", voice_id: "demo" }]);
  assert.equal(result.status, 200);
});

test("quota errors are actionable and omit provider response details", async () => {
  const result = await read("eleven_v3", Response.json({ detail: { status: "quota_exceeded", message: "internal" } }, { status: 400 }));
  assert.equal(result.status, 402);
  assert.match(result.text, /credits/);
  assert.doesNotMatch(result.text, /internal/);
});
