#!/usr/bin/env node
// Entry point: `pek start | mcp | hook | token | install | uninstall | setup | doctor`.
// Each command is imported lazily so `pek hook` never loads the MCP SDK.
const [command, ...rest] = process.argv.slice(2);

const USAGE = `pek – pek på nettsiden, la agenten fikse det

  pek start   start daemonen på 127.0.0.1:4747 (i forgrunnen)
  pek mcp     stdio-MCP-server for Claude Code (startes av Claude Code)
  pek hook    hook for Claude Code, UserPromptSubmit og Stop (startes av Claude Code)
  pek token   skriv ut tokenet som limes inn i extensionen
  pek install [--dry-run]
              registrer MCP og hook i Claude Code (--dry-run: vis bare hva som ville endret seg)
  pek uninstall [--dry-run]
              fjern denne pek-ens MCP og hook fra Claude Code (tokenet og ~/.pek står igjen)
  pek setup   skriv ut kommandoene som registrerer MCP og hook
  pek doctor [url]
              sjekk daemon, token, MCP, hook og pins (lim inn rapporten når noe ikke virker)
  pek --version
              skriv ut versjonen
`;

switch (command) {
  case "start":
    await (await import("./start.js")).start();
    break;
  case "mcp":
    await (await import("./mcp.js")).runMcp();
    break;
  case "hook":
    await (await import("./hook.js")).runHook();
    break;
  case "token": {
    const { ensureToken } = await import("./config.js");
    process.stdout.write(`${ensureToken()}\n`);
    break;
  }
  case "install":
  case "uninstall":
    await (await import("./install.js")).runInstall(command, rest);
    break;
  case "setup":
    (await import("./setup.js")).printSetup();
    break;
  case "doctor":
    await (await import("./doctor.js")).runDoctor(rest[0]);
    break;
  case "version":
  case "--version":
  case "-v": {
    const { VERSION } = await import("./version.js");
    process.stdout.write(`pek ${VERSION}\n`);
    break;
  }
  case undefined:
  case "help":
  case "--help":
  case "-h":
    process.stdout.write(USAGE);
    break;
  default:
    process.stderr.write(`Ukjent kommando: ${command}\n\n${USAGE}`);
    process.exitCode = 1;
}
