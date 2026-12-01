// `pek start`: runs the daemon in the foreground on 127.0.0.1.
import { join } from "node:path";
import { DaemonClient } from "./client.js";
import { daemonUrl, ensureToken, HOST, pekHome, pekPort, tokenPath } from "./config.js";
import { launchInTerminal, launchPrompt, sessionName, terminalOpener } from "./launch.js";
import { pinAttacher, Picks } from "./picks.js";
import { RefStore } from "./refs.js";
import { PortResolver, textEditsAllowed } from "./resolve.js";
import { createPekServer, type Launcher } from "./server.js";
import { agentsRunner, findClaudeBin, SessionDirectory } from "./sessions.js";
import { TextEdits } from "./text-edit.js";
import { TranscriptLabels } from "./transcripts.js";
import { PinStore } from "./store.js";
import { currentBuild, VERSION } from "./version.js";

function log(line: string): void {
  const time = new Date().toLocaleTimeString("nb-NO", { hour12: false });
  process.stderr.write(`[pek ${time}] ${line}\n`);
}

export async function start(): Promise<void> {
  const home = pekHome();
  const port = pekPort();
  const token = ensureToken(home);
  const store = new PinStore(home, log);
  await store.init();
  const refs = new RefStore(home, log);
  // Clean the bank at start (expired references go); later on every read and write.
  await refs.list().catch((error: unknown) => log(`banken: ${error instanceof Error ? error.message : String(error)}`));
  // A pick tied to a pin puts the picked references on it, as copies (like the extension does).
  const picks = new Picks(refs, pinAttacher(store, refs));
  const claudeBin = findClaudeBin();
  const sessions = new SessionDirectory(agentsRunner(claudeBin), Date.now, new TranscriptLabels().read);
  const open = terminalOpener();
  const launcher: Launcher | undefined = claudeBin
    ? {
        terminal: async ({ repo, sessionId, pins, permissionMode }) => {
          await launchInTerminal(home, open, { repo, claudeBin, sessionId, name: sessionName(pins), permissionMode, prompt: launchPrompt(pins) });
        },
      }
    : undefined;
  const server = createPekServer({
    store,
    refs,
    picks,
    home,
    resolver: new PortResolver(undefined, join(home, "config.json")),
    sessions,
    launcher,
    textEdits: new TextEdits(log, () => textEditsAllowed(join(home, "config.json"))),
    token,
    version: VERSION,
    build: currentBuild(),
    log,
  });

  server.on("error", async (error: NodeJS.ErrnoException) => {
    if (error.code === "EADDRINUSE") {
      try {
        const health = await new DaemonClient({ baseUrl: daemonUrl(port), token, timeoutMs: 1000 }).health();
        if (health.ok) {
          log(`pek ${health.version} kjører allerede på ${daemonUrl(port)}.`);
          process.exit(0);
        }
      } catch {
        // something else holds the port
      }
      log(`port ${port} er opptatt av en annen prosess. Velg en annen med PEK_PORT=…`);
      process.exit(1);
    }
    log(`kunne ikke starte: ${error.message}`);
    process.exit(1);
  });

  server.listen(port, HOST, () => {
    log(`pek ${VERSION} lytter på ${daemonUrl(port)}`);
    log(`token: ${tokenPath(home)}  (vis med \`pek token\`)`);
    log(claudeBin ? `claude: ${claudeBin}` : "fant ikke `claude` på PATH: «Ny økt i Terminal» er av");
    const repos = store.knownRepos();
    if (repos.length) log(`kjente repoer: ${repos.join(", ")}`);
  });

  const stop = () => {
    log("stopper");
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000).unref();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
