import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createSpeechHandler, helperHost, helperPort } from "./speech.mjs";

const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
const defaultVoiceId = process.env.ELEVENLABS_VOICE_ID?.trim();
const tokenFile = new URL("../.browser-voice-token", import.meta.url);

async function loadPairingCode() {
  try {
    const existing = (await readFile(tokenFile, "utf8")).trim();
    if (!/^[a-zA-Z0-9_-]{32}$/.test(existing)) throw new Error("Invalid saved pairing code.");
    return existing;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  const code = randomBytes(24).toString("base64url");
  try {
    await writeFile(tokenFile, code + "\n", { mode: 0o600, flag: "wx" });
    return code;
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    return loadPairingCode();
  }
}

if (!apiKey) {
  console.error("Set ELEVENLABS_API_KEY in .env, then run node --env-file=.env bridge/server.mjs.");
  process.exitCode = 1;
} else {
  try {
    const pairingCode = await loadPairingCode();
    const server = createServer(
      { requestTimeout: 15_000, headersTimeout: 10_000 },
      createSpeechHandler({ apiKey, pairingCode, defaultVoiceId }),
    );
    server.on("error", (error) => {
      const message = error.code === "EADDRINUSE"
        ? "This port is already in use. Check for another Browser Voice helper in Terminal."
        : `Could not start the helper (${error.code || "server error"}).`;
      console.error(message);
      process.exitCode = 1;
    });
    server.listen(helperPort, helperHost, () => {
      if (process.env.BROWSER_VOICE_BACKGROUND !== "1") {
        console.log("Browser Voice helper is running. Keep this Terminal tab open while listening.");
        console.log(`Pairing code: ${pairingCode}`);
      }
    });
  } catch (error) {
    console.error("Could not load the Browser Voice pairing code.", error.code || error.message);
    process.exitCode = 1;
  }
}
