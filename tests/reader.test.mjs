import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { splitForSpeech } from "../extension/text.js";
import { preferredVoice, systemVoices } from "../extension/settings.js";
import { launchAgent } from "../bridge/manage.mjs";

test("blank selections are silent and line endings are normalized", () => {
  assert.deepEqual(splitForSpeech(" \r\n "), []);
  assert.deepEqual(splitForSpeech(" A\r\nB\rC "), ["A\nB\nC"]);
});

test("short opening chunk ends at a paragraph before the regular limit", () => {
  assert.deepEqual(splitForSpeech("Opening line.\n\nNext sentence and more.", 30, 18),
    ["Opening line.", "Next sentence and more."]);
});

test("a cue crossing the boundary travels with the next phrase", () => {
  assert.deepEqual(splitForSpeech("abcdefghij[whispers] Hi!", 25, 14),
    ["abcdefghij", "[whispers] Hi!"]);
});

test("long unbroken text keeps emoji intact", () => {
  const source = "a".repeat(749) + "🌒" + "x".repeat(3800);
  const parts = splitForSpeech(source, 1800, 750);
  assert.equal(parts[0].length, 749);
  assert.ok(parts.every(s => s.length <= 1800 && s.isWellFormed()));
  assert.equal(parts.join(""), source);
});

test("system mode excludes remote and extension voices", async t => {
  t.after(() => delete globalThis.chrome);
  const local = { voiceName: "demo", lang: "en" };
  globalThis.chrome = {
    tts: { getVoices: async () => [{ ...local, remote: true }, { ...local, extensionId: "sample" }, local] },
    i18n: { getUILanguage: () => "en" }
  };
  const voices = await systemVoices();
  assert.deepEqual(voices, [local]);
  assert.equal(preferredVoice(voices, {}), local);
});

test("only Muse gets a content script and loopback access is optional", async () => {
  const manifest = JSON.parse(await readFile(new URL("../extension/manifest.json", import.meta.url)));
  assert.deepEqual(manifest.content_scripts.flatMap(s => s.matches), ["https://muse.ai/*"]);
  assert.deepEqual(manifest.optional_host_permissions, ["http://127.0.0.1/*"]);
  assert.equal(manifest.host_permissions, undefined);
});

test("launcher escapes project paths and refers to the environment by file", () => {
  const plist = launchAgent("/tmp/A & B", "/usr/local/bin/node");
  assert.match(plist, /--env-file=\/tmp\/A &amp; B\/.env/);
  assert.ok(!plist.includes("ELEVENLABS_API_KEY"));
});
