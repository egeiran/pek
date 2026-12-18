#!/usr/bin/env node
// Entry point: `pek start | mcp | hook | token | install | uninstall | setup | doctor | version | help`.
// Each command is imported lazily so `pek hook` never loads the MCP SDK.
const [command, ...rest] = process.argv.slice(2);

const USAGE = `pek – pek på nettsiden, la agenten fikse det

  pek start   start daemonen på 127.0.0.1:4747 i forgrunnen (en annen port med PEK_PORT)
  pek mcp     stdio-MCP-server for Claude Code (startes av Claude Code)
  pek hook    hook for Claude Code, UserPromptSubmit og Stop (startes av Claude Code)
  pek token   skriv ut tokenet som limes inn i extensionen (lages hvis det mangler)
  pek install [--dry-run]
              registrer MCP, hooken og de to skillsene i Claude Code, og lag tokenet;
              PEK_PORT og PEK_HOME fra skallet følger med til MCP og hooken
              (--dry-run: vis bare hva som ville endret seg)
  pek uninstall [--dry-run]
              fjern denne pek-ens MCP og hook og Pek sine skills fra Claude Code
              (tokenet og ~/.pek står igjen)
  pek setup   skriv ut kommandoene som registrerer MCP og hook for hånd
  pek doctor [url]
              sjekk token, daemon, config, MCP, hook, skills og pins, uten å endre noe
              (lim inn rapporten når noe ikke virker)
  pek --version
              skriv ut versjonen (også pek version og pek -v)
  pek help    vis denne teksten (også pek --help og pek -h)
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
