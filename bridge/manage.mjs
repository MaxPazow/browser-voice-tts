import { execFile } from "node:child_process";
import { mkdir, readFile, realpath, rename, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseEnv, promisify } from "node:util";
import { helperHost, helperPort } from "./speech.mjs";

const run = promisify(execFile);
const label = "local.browser-voice.helper";
const launchctl = "/bin/launchctl";
const lsof = "/usr/sbin/lsof";
const tokenName = ".browser-voice-token";
const logName = ".browser-voice-helper.log";

function xml(value) {
  const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };
  return value.replace(/[&<>"']/g, (character) => entities[character]);
}

export function launchAgent(project, node) {
  const argumentsXml = [node, `--env-file=${join(project, ".env")}`, join(project, "bridge", "server.mjs")]
    .map((argument) => `    <string>${xml(argument)}</string>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${label}</string>
  <key>ProgramArguments</key>
  <array>
${argumentsXml}
  </array>
  <key>WorkingDirectory</key>
  <string>${xml(project)}</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>EnvironmentVariables</key>
  <dict>
    <key>BROWSER_VOICE_BACKGROUND</key>
    <string>1</string>
  </dict>
  <key>StandardErrorPath</key>
  <string>${xml(join(project, logName))}</string>
</dict>
</plist>
`;
}

async function optionalFile(path) {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return "";
    throw error;
  }
}

async function helperReady(project) {
  const token = (await optionalFile(join(project, tokenName))).trim();
  if (!/^[a-zA-Z0-9_-]{32}$/.test(token)) return false;
  try {
    const response = await fetch(`http://${helperHost}:${helperPort}/health`, {
      headers: { Authorization: `Bearer ${token}` },
      redirect: "error",
      signal: AbortSignal.timeout(800),
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function listenerPid() {
  const output = await run(lsof, ["-nP", "-a", `-iTCP:${helperPort}`, "-sTCP:LISTEN", "-t"])
    .then(({ stdout }) => stdout.trim(), (error) => {
      if (error.code === 1 && !error.stdout?.trim()) return "";
      throw error;
    });
  if (!output) return null;
  if (!/^\d+$/.test(output)) throw new Error("More than one process is listening on the helper port.");
  return Number(output);
}

async function checkListener(pid, project) {
  const [{ stdout: executable }, { stdout: command }, { stdout: directories }] = await Promise.all([
    run("/bin/ps", ["-p", String(pid), "-o", "comm="]),
    run("/bin/ps", ["-ww", "-p", String(pid), "-o", "command="]),
    run(lsof, ["-a", "-p", String(pid), "-d", "cwd", "-Fn"]),
  ]);
  const cwd = directories.split("\n").find((line) => line.startsWith("n"))?.slice(1);
  const expectedCommand = command.trimEnd().endsWith(" bridge/server.mjs")
    || command.trimEnd().endsWith(` ${join(project, "bridge", "server.mjs")}`);
  if (basename(executable.trim()) !== "node" || cwd !== project || !expectedCommand) {
    throw new Error(`Another application is using port ${helperPort}. Browser Voice uses that port for playback.`);
  }
}

async function saveAgent(path, contents) {
  const temp = `${path}.${process.pid}.tmp`;
  try {
    await writeFile(temp, contents, { flag: "wx", mode: 0o644 });
    await run("/usr/bin/plutil", ["-lint", temp]);
    await rename(temp, path);
  } finally {
    await unlink(temp).catch(() => {});
  }
}

async function stopPreviousHelper(pid, project) {
  if (!pid || await listenerPid() !== pid) return false;
  try {
    await checkListener(pid, project);
  } catch (error) {
    if (await listenerPid() !== pid) return false;
    throw error;
  }
  try {
    process.kill(pid, "SIGTERM");
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (await listenerPid() !== pid) return true;
    await delay(150);
  }
  throw new Error("The previous helper is still running. Quit its Terminal process and open Browser Voice Helper again.");
}

async function main(action) {
  const project = await realpath(fileURLToPath(new URL("../", import.meta.url)));
  if (action === "copy-code") {
    const token = (await optionalFile(join(project, tokenName))).trim();
    if (!/^[a-zA-Z0-9_-]{32}$/.test(token)) throw new Error("Start the helper to get a pairing code.");
    console.log(token);
    return;
  }

  const env = parseEnv(await optionalFile(join(project, ".env")));
  if (!env.ELEVENLABS_API_KEY?.trim()) {
    throw new Error("Set ELEVENLABS_API_KEY in the project's .env file, then reopen Browser Voice Helper.");
  }
  const domain = `gui/${process.getuid()}`;
  const target = `${domain}/${label}`;
  const agentDirectory = join(homedir(), "Library", "LaunchAgents");
  const agentPath = join(agentDirectory, `${label}.plist`);
  const agent = launchAgent(project, process.execPath);
  const [existing, loaded] = await Promise.all([
    optionalFile(agentPath),
    run(launchctl, ["print", target]).then(() => true, () => false),
  ]);

  if (action !== "restart" && loaded && existing === agent && await helperReady(project)) {
    console.log("Browser Voice is running and starts when you log in to your Mac.");
    return;
  }

  const pid = await listenerPid();
  if (pid) await checkListener(pid, project);
  await mkdir(agentDirectory, { recursive: true });
  if (existing !== agent) await saveAgent(agentPath, agent);
  if (loaded) await run(launchctl, ["bootout", target]);
  await run(launchctl, ["bootstrap", domain, agentPath]);
  if (await stopPreviousHelper(pid, project)) {
    await run(launchctl, ["kickstart", target]).catch(() => {});
  }

  const deadline = Date.now() + 12_000;
  do {
    if (await helperReady(project)) {
      console.log(action === "restart"
        ? "Browser Voice restarted and is ready."
        : "Browser Voice is running and starts when you log in to your Mac.");
      return;
    }
    await delay(250);
  } while (Date.now() < deadline);
  throw new Error(`The helper did not start. Check ${logName} in this project for the startup error.`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main(process.argv[2]).catch((error) => {
    console.error(error.stderr?.trim() || error.message);
    process.exitCode = 1;
  });
}
