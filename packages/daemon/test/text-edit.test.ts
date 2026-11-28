// Inline text editing (plan §7.7): the daemon writes source files, so this is a security boundary.
// The invariant: Pek writes only JSX text that is the only child of a plain HTML element, and only
// when neither the old nor the new text is also a string or a name in the code. Oracle for what JSX
// text renders as: oxc (rolldown's JSX transform), not our own code.
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { TextEditResult } from "@pek/shared";
import { transformSync } from "rolldown/experimental";
import { afterEach, describe, expect, it } from "vitest";
import { encodeForContext, gate, TextEdits } from "../src/text-edit.js";
import { cleanupAll, fakeResolver, ORIGIN, startDaemon, tempDir, tempRepo, type TestDaemon } from "./helpers.js";

afterEach(cleanupAll);

const NASTY = [`He said "hi"`, `it's`, "back\\slash", "tick ` and ${x}", "a ${b} c", "æøå … «»", "</script>", "A & B", "&amp; literally", "&#123;"];

/** What oxc compiles `<p>…</p>` to: the children string the page would show. */
function rendered(jsx: string): string | null {
  const { code, errors } = transformSync("t.tsx", `export const x = ${jsx};`, { jsx: { runtime: "automatic" } });
  if (errors?.length) return null;
  const m = /children: ("(?:[^"\\]|\\.)*")/.exec(code);
  return m?.[1] ? (JSON.parse(m[1]) as string) : null;
}

function repoWith(files: Record<string, string | Buffer>): string {
  const repo = tempRepo();
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), content);
  }
  execFileSync("git", ["-C", repo, "add", "-A"]);
  execFileSync("git", ["-C", repo, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "init"]);
  return repo;
}
const diffOf = (repo: string) => execFileSync("git", ["-C", repo, "diff"], { encoding: "utf8" });

describe("encodeForContext (JSX text only)", () => {
  it("renders exactly the text according to oxc, or refuses", () => {
    for (const text of NASTY) {
      const encoded = encodeForContext(text);
      if (encoded.ok) expect(rendered(`<p>${encoded.value}</p>`), text).toBe(text);
      else expect(/[{}<>\\]/.test(text), text).toBe(true);
    }
  });

  it("refuses what it cannot write safely, with a reason", () => {
    expect(encodeForContext("   ")).toEqual({ ok: false, reason: "empty" });
    for (const text of ["a {b} c", "<b>fet</b>", "x > y"]) expect(encodeForContext(text), text).toEqual({ ok: false, reason: "jsx_markup" });
    for (const text of ["\\u0041BC", "A\uD800B", "a <!-- b"]) expect(encodeForContext(text), text).toEqual({ ok: false, reason: "odd_characters" });
    expect(encodeForContext("en\n  to")).toEqual({ ok: true, value: "en to" });
  });
});

describe("gate", () => {
  it("passes only a pure text change", async () => {
    const before = `export function Alpha() { return <p>Hei</p>; }\n`;
    const start = before.indexOf("Hei");
    expect(await gate("A.tsx", before, before.replace("Hei", "Hallo"), start, "jsx-text", "Hallo")).toBe(true);
    expect(await gate("A.tsx", before, before.replace("Hei", "{x}"), start, "jsx-text", "{x}")).toBe(false);
    expect(await gate("A.tsx", before, before.replace("Hei", "Hallo"), start, "jsx-text", "Noe annet")).toBe(false);
  });
});

const LIST = `const PRODUCTS = [{ title: "Kaffe" }];

export function ProductList() {
  return (
    <section>
      <h2 className="text-2xl">
        Ukas bønner
      </h2>
      <p title="Ukas tilbud">Ukas tilbud</p>
      <span>{PRODUCTS[0]?.title}</span>
    </section>
  );
}
`;

describe("POST /text-edits and undo", () => {
  async function setup(files: Record<string, string | Buffer> = { "components/ProductList.tsx": LIST }) {
    const repo = repoWith(files);
    const daemon = await startDaemon({ resolver: fakeResolver({ [ORIGIN]: repo }), textEdits: new TextEdits() });
    return { repo, daemon };
  }
  const edit = async (daemon: TestDaemon, oldText: string, newText: string, componentChain = ["ProductList"]) => {
    const res = await fetch(`${daemon.url}/text-edits`, {
      method: "POST",
      headers: daemon.headers(),
      body: JSON.stringify({ origin: ORIGIN, oldText, newText, componentChain }),
    });
    return { status: res.status, body: (await res.json()) as TextEditResult & { error?: string } };
  };
  const undo = (daemon: TestDaemon, id: string) => fetch(`${daemon.url}/text-edits/${id}/undo`, { method: "POST", headers: daemon.headers() });
  const read = (repo: string, file = "components/ProductList.tsx") => readFileSync(join(repo, file), "utf8");

  it("rewrites exactly the text, keeps the mode, and undo restores the file byte for byte", async () => {
    const { repo, daemon } = await setup();
    chmodSync(join(repo, "components/ProductList.tsx"), 0o664);
    const { status, body } = await edit(daemon, "Ukas bønner", "Denne ukens bønner");
    expect(status).toBe(200);
    expect(body).toMatchObject({ status: "applied", edit: { file: "components/ProductList.tsx", line: 7 } });
    expect(diffOf(repo)).toContain("-        Ukas bønner\n+        Denne ukens bønner");
    expect(statSync(join(repo, "components/ProductList.tsx")).mode & 0o777).toBe(0o664);
    writeFileSync(join(repo, "components/ProductList.tsx"), `// ny linje\n${read(repo)}`); // lines added above
    if (body.status !== "applied") return;
    expect((await undo(daemon, body.edit.id)).status).toBe(200);
    expect(read(repo)).toBe(`// ny linje\n${LIST}`);
    expect((await undo(daemon, body.edit.id)).status).toBe(404);
  });

  it("does not write data, attributes, missing text or markup, and says where it saw the text", async () => {
    const { repo, daemon } = await setup();
    expect((await edit(daemon, "Kaffe", "Kaffe deluxe")).body).toMatchObject({ status: "none", seenAt: [{ line: 1 }] });
    expect((await edit(daemon, "Finnes ikke", "Nytt")).body).toMatchObject({ status: "none" });
    expect((await edit(daemon, "Ukas bønner", "Ukas <b>beste</b> bønner")).body).toMatchObject({ status: "unsafe", reason: "jsx_markup" });
    expect((await edit(daemon, "Ukas bønner", "  ")).body).toMatchObject({ status: "unsafe", reason: "empty" });
    expect(diffOf(repo)).toBe("");
  });

  it("renaming a text leaves an attribute with the same words alone", async () => {
    const { repo, daemon } = await setup();
    expect((await edit(daemon, "Ukas tilbud", "Nytt tilbud")).body.status).toBe("applied");
    expect(read(repo)).toContain(`<p title="Ukas tilbud">Nytt tilbud</p>`);
  });

  it("writes nothing for any of the first review's attacks", async () => {
    const repo = repoWith({
      "Toolbar.tsx": `export function Toolbar() {\n  return <Tip label="Save" />;\n}\n`,
      "Tip.tsx": `export function Tip({ label }: { label: string }) {\n  return <span>{label}</span>;\n}\n`,
      "Card.tsx": `export function Card() {\n  return <div dangerouslySetInnerHTML={{ __html: "<b>Save</b>" }} />;\n}\n`,
      "Dialog.tsx": `export function Dialog() {\n  return <p>Press "Save" to continue</p>;\n}\n`,
      "Hint.tsx": `export function Hint() {\n  return <i title={'Press "Save" now'} />;\n}\n`,
      "index.html": `<script>\n  document.getElementById("out").textContent = "Save";\n</script>\n`,
      "Parent.svelte": `<Button label="Save" />\n`,
      "Parent.vue": `<template><MyButton :label="'Save'" /></template>\n`,
    });
    const daemon = await startDaemon({ resolver: fakeResolver({ [ORIGIN]: repo }), textEdits: new TextEdits() });
    const attacks: [string[], string][] = [
      [["App", "Toolbar", "Tip"], 'Say "hi"'],
      [["App", "Toolbar", "Tip"], 'a" data-p={PEK_PROBE} b='],
      [["App", "Toolbar", "Tip"], "Lagre"], // even an honest edit of an attribute is a pin now
      [["Card"], 'x" + PEK_PROBE + "y'],
      [["Dialog"], "{PEK_PROBE}"],
      [["Hint"], "' + PEK_PROBE + '"],
      [[], '</script><p id="pek-probe">PEK_PROBE</p><script>'],
      [[], "{PEK_PROBE}"],
      [[], `x' + 1 + '" @click="PEK_PROBE`],
    ];
    for (const [chain, newText] of attacks) {
      const { body } = await edit(daemon, "Save", newText, chain);
      expect(body.status, `${chain.join(">")} ${newText}`).not.toBe("applied");
    }
    expect(diffOf(repo)).toBe("");
  });

  it("undo never matches part of another word, and refuses when the new text was changed afterwards", async () => {
    const repo = repoWith({ "Panel.tsx": `const TOKEN = 1;\nexport function Panel() {\n  return <button>Lagre</button>;\n}\n` });
    const daemon = await startDaemon({ resolver: fakeResolver({ [ORIGIN]: repo }), textEdits: new TextEdits() });
    const { body } = await edit(daemon, "Lagre", "OK", ["Panel"]);
    if (body.status !== "applied") throw new Error(`not applied: ${JSON.stringify(body)}`);
    writeFileSync(join(repo, "Panel.tsx"), read(repo, "Panel.tsx").replace(">OK<", ">Okay<"));
    expect((await undo(daemon, body.edit.id)).status).toBe(409);
    expect(read(repo, "Panel.tsx")).toContain("const TOKEN = 1;");
  });

  it("leaves files that are not UTF-8 alone, and never writes through a symlink", async () => {
    const latin1 = Buffer.from("export function ProductList() { return <h2>Blåbær</h2>; }\n", "latin1");
    const outside = tempDir("pek-outside-");
    writeFileSync(join(outside, "Secret.tsx"), "export function Secret() { return <p>Ukas bønner</p>; }\n");
    const repo = repoWith({ "components/ProductList.tsx": latin1 });
    symlinkSync(join(outside, "Secret.tsx"), join(repo, "components/Secret.tsx"));
    execFileSync("git", ["-C", repo, "add", "-A"]);
    const daemon = await startDaemon({ resolver: fakeResolver({ [ORIGIN]: repo }), textEdits: new TextEdits() });
    expect((await edit(daemon, "Blåbær", "Bringebær")).body.status).toBe("none");
    expect(readFileSync(join(repo, "components/ProductList.tsx")).equals(latin1)).toBe(true);
    expect((await edit(daemon, "Ukas bønner", "Nytt", ["Secret"])).body.status).not.toBe("applied");
    expect(readFileSync(join(outside, "Secret.tsx"), "utf8")).toContain("Ukas bønner");
  });

  it("validates the request and takes the repo from the origin only", async () => {
    const { daemon } = await setup();
    const bad = await fetch(`${daemon.url}/text-edits`, {
      method: "POST",
      headers: daemon.headers(),
      body: JSON.stringify({ origin: "http://localhost:9999", oldText: "Ukas bønner", newText: "x", file: "/etc/passwd" }),
    });
    expect(bad.status).toBe(422);
    expect((await fetch(`${daemon.url}/text-edits/not-an-id/undo`, { method: "POST", headers: daemon.headers() })).status).toBe(404);
  });
});

describe("second review: code strings, wrong nodes, undo", () => {
  async function tryEdit(files: Record<string, string>, oldText: string, newText: string, componentChain: string[]) {
    const repo = repoWith(files);
    const result = await new TextEdits().apply({ repo, scope: repo, oldText, newText, componentChain });
    return { result, diff: diffOf(repo) };
  }

  it("honest edits that would change behaviour become a pin", async () => {
    const cases = [
      await tryEdit(
        { "app/Tabs.tsx": `"use client";\nconst TABS = ["Overview", "Settings"];\nexport function Tabs({ tab }: { tab: string }) {\n  return (<div>{TABS.map((t) => <button key={t}>{t}</button>)}{tab === "Settings" && <p>…</p>}</div>);\n}\n` },
        "Settings",
        "Innstillinger",
        ["Page", "Tabs"],
      ),
      await tryEdit(
        {
          "app/page.tsx": `import { NavItem } from "./NavItem";\nexport default function Page() {\n  return <nav><NavItem label={"Pricing"} href="/pricing" /></nav>;\n}\n`,
          "app/NavItem.tsx": `"use client";\nimport { track } from "./track";\nexport function NavItem({ label, href }: { label: string; href: string }) {\n  return <a href={href} onClick={() => track("Pricing")}>{label}</a>;\n}\n`,
        },
        "Pricing",
        "Priser",
        ["Page", "NavItem"],
      ),
      await tryEdit({ "app/Save.tsx": `import { t } from "./i18n";\nexport function SaveButton() {\n  return <button>{t("Save")}</button>;\n}\n` }, "Save", "Lagre", ["SaveButton"]),
    ];
    for (const c of cases) {
      expect(c.result.status).not.toBe("applied");
      expect(c.diff).toBe("");
    }
  });

  it("ignores <script> and <style> contents", async () => {
    const page = `export function Page() {\n  return (<div><style>{"body { color: red }"}</style><script>Hei</script><h1>ABC</h1></div>);\n}\n`;
    const repo = repoWith({ "Page.tsx": page });
    const edits = new TextEdits();
    expect((await edits.apply({ repo, scope: repo, oldText: "Hei", newText: "x", componentChain: ["Page"] })).status).not.toBe("applied");
    expect((await edits.apply({ repo, scope: repo, oldText: "body { color: red }", newText: "x", componentChain: ["Page"] })).status).not.toBe("applied");
    expect(readFileSync(join(repo, "Page.tsx"), "utf8")).toBe(page);
  });

  it("undo never restores into another component", async () => {
    const original = `export function Hero() {\n  return <h1>Hello</h1>;\n}\n\nexport function Footer() {\n  return <p>Hallo</p>;\n}\n`;
    const repo = repoWith({ "Page.tsx": original });
    const edits = new TextEdits();
    const result = await edits.apply({ repo, scope: repo, oldText: "Hello", newText: "Heisann", componentChain: ["Hero"] });
    if (result.status !== "applied") throw new Error(`not applied: ${JSON.stringify(result)}`);
    writeFileSync(join(repo, "Page.tsx"), original.replace("<p>Hallo</p>", "<p>Heisann</p>")); // user: Hero back, Footer now says it
    await expect(edits.undo(result.edit.id)).rejects.toThrow();
    expect(readFileSync(join(repo, "Page.tsx"), "utf8")).toContain("<p>Heisann</p>");
  });

  it("keeps a BOM and CRLF line endings, and undo restores the file byte for byte", async () => {
    const original = Buffer.from("\uFEFFexport function Hero() {\r\n  return <h1>Hello</h1>;\r\n}\r\n", "utf8");
    const repo = repoWith({ "Hero.tsx": original });
    const edits = new TextEdits();
    const result = await edits.apply({ repo, scope: repo, oldText: "Hello", newText: "Hei", componentChain: ["Hero"] });
    if (result.status !== "applied") throw new Error(JSON.stringify(result));
    expect(readFileSync(join(repo, "Hero.tsx")).equals(Buffer.from("\uFEFFexport function Hero() {\r\n  return <h1>Hei</h1>;\r\n}\r\n", "utf8"))).toBe(true);
    await edits.undo(result.edit.id);
    expect(readFileSync(join(repo, "Hero.tsx")).equals(original)).toBe(true);
  });
});

describe("turning direct writes off", () => {
  it("finds the text but writes nothing, and the pin gets the exact place", async () => {
    const repo = repoWith({ "Hero.tsx": `export function Hero() {\n  return <h1>Hello</h1>;\n}\n` });
    let allowed = false;
    const edits = new TextEdits(undefined, () => allowed);
    expect(await edits.apply({ repo, scope: repo, oldText: "Hello", newText: "Hei", componentChain: ["Hero"] })).toMatchObject({
      status: "unsafe",
      reason: "disabled",
      seenAt: [{ file: "Hero.tsx", line: 2 }],
    });
    expect(diffOf(repo)).toBe("");
    allowed = true;
    expect((await edits.apply({ repo, scope: repo, oldText: "Hello", newText: "Hei", componentChain: ["Hero"] })).status).toBe("applied");
  });
});

describe("fourth review: SWC-safe ampersands, no invisible characters, off by default", () => {
  it("writes every & as &amp; (SWC reads &# further than Babel)", () => {
    for (const text of ["Q&#A", "Spørsmål &#ål;", "Q&#;A", "A & B", "&amp;"]) {
      const encoded = encodeForContext(text);
      expect(encoded.ok, text).toBe(true);
      if (encoded.ok) {
        expect(encoded.value, text).not.toMatch(/&(?!amp;)/);
        expect(rendered(`<p>${encoded.value}</p>`), text).toBe(text);
      }
    }
  });

  it("refuses control, format and private-use characters", () => {
    for (const text of ["Sign\u0000up", "Hi \u001b]52;c;eA==\u0007", "a\u202Eb", "a\u200Bb", "a\u{E0049}b", "\u0008x"]) {
      expect(encodeForContext(text), JSON.stringify(text)).toEqual({ ok: false, reason: "odd_characters" });
    }
    expect(encodeForContext("Kaffe og te").ok).toBe(true); // a no-break space is ordinary text
  });

  it("only writes when ~/.pek/config.json turns it on", async () => {
    const { textEditsAllowed } = await import("../src/resolve.js");
    const dir = tempDir("pek-config-");
    const config = join(dir, "config.json");
    expect(textEditsAllowed(config)).toBe(false); // no file
    writeFileSync(config, JSON.stringify({ origins: {} }));
    expect(textEditsAllowed(config)).toBe(false);
    writeFileSync(config, JSON.stringify({ textEdits: { write: true } }));
    expect(textEditsAllowed(config)).toBe(true);
    writeFileSync(config, "{ not json");
    expect(textEditsAllowed(config)).toBe(false);
  });
});
