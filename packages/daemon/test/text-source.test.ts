// Inline text editing (plan §7.7): finding visible text in the source. Only JSX text that is the
// only child of a plain HTML element is ever a candidate; everything else is at most a sighting.
import { execFileSync } from "node:child_process";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { findTextInSource, jsxTextValue } from "../src/text-source.js";
import { cleanupAll, tempDir, tempRepo } from "./helpers.js";

afterEach(cleanupAll);

function repoWith(files: Record<string, string | Buffer>): string {
  const repo = tempRepo();
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), content);
  }
  execFileSync("git", ["-C", repo, "add", "-A"]);
  return repo;
}

const find = (repo: string, text: string, componentChain: string[], scope?: string) => findTextInSource({ repo, text, componentChain, scope });

const HERO = `import Link from "next/link";
export function Hero() {
  return (
    <section>
      <h1 className="text-4xl">
        Ferskbrent kaffe,
        levert på døra
      </h1>
      {/* Ferskbrent kaffe, levert på døra – old heading */}
      <p>Vi brenner hver tirsdag. Ferskbrent kaffe, levert på døra er vårt løfte.</p>
      <span>Don&apos;t stop</span>
      <Badge tone="info">Se utvalget</Badge>
      <img src="/x.png" alt="Bilde av kaffe" />
    </section>
  );
}
`;

describe("findTextInSource", () => {
  it("finds an element's whole JSX text (wrapped over lines), never comments or part of a longer text", async () => {
    const repo = repoWith({ "app/Hero.tsx": HERO });
    const result = await find(repo, "Ferskbrent kaffe, levert på døra", ["Hero"]);
    expect(result.kind).toBe("unique");
    if (result.kind !== "unique") return;
    expect(result.match).toMatchObject({ file: "app/Hero.tsx", line: 6, context: "jsx-text", owner: "Hero" });
    expect((await find(repo, "Don't stop", ["Hero"])).kind).toBe("unique");
    expect(jsxTextValue("\n   Ferskbrent kaffe,\n   levert  på døra\n  ")).toBe("Ferskbrent kaffe, levert  på døra");
  });

  it("only sights text in components, attributes and data, with file:line for the pin", async () => {
    const repo = repoWith({ "app/Hero.tsx": HERO, "app/data.ts": `export const STEPS = [{ title: "Opprett konto" }];\n` });
    expect(await find(repo, "Se utvalget", ["Hero"])).toMatchObject({ kind: "none", sightings: [{ file: "app/Hero.tsx", line: 12 }] });
    expect(await find(repo, "Bilde av kaffe", ["Hero"])).toMatchObject({ kind: "none", sightings: [{ line: 13 }] });
    expect(await find(repo, "Opprett konto", ["Hero"])).toMatchObject({ kind: "none", sightings: [{ file: "app/data.ts", line: 1 }] });
  });

  it("finds the JSX text even when the same words are also strings or names elsewhere (those are separate values)", async () => {
    const repo = repoWith({
      "app/Tabs.tsx": `const TABS = ["Overview", "Settings"];\nexport function Tabs({ tab }: { tab: string }) {\n  return <div><h2>Settings</h2><p>Visning</p>{tab === "Settings" && <b>!</b>}</div>;\n}\n`,
      "app/api/role/route.ts": `export function GET(req: Request) { return Response.json(req.headers.get("x") === "Visning"); }\n`,
      "app/Plans.tsx": `const PRICES = { Pro: 99 };\nexport function Plans() { return <p>Gratis</p>; }\n`,
    });
    const settings = await find(repo, "Settings", ["Tabs"]);
    expect(settings.kind === "unique" && settings.match).toMatchObject({ file: "app/Tabs.tsx", line: 3 });
    expect(settings.sightings.map((s) => s.line)).toEqual([1, 3]); // the TABS entry and the comparison: not editable
    expect((await find(repo, "Visning", ["Tabs"])).kind).toBe("unique");
    expect((await find(repo, "Gratis", ["Plans"])).kind).toBe("unique");
  });

  it("never matches inside other syntax (the first review's cases), <option>, icons", async () => {
    const repo = repoWith({
      "Card.tsx": `export function Card() {\n  return <div dangerouslySetInnerHTML={{ __html: "<b>Save</b>" }} />;\n}\n`,
      "Dialog.tsx": `export function Dialog() {\n  return <p>Press "Save" to continue</p>;\n}\n`,
      "Nav.tsx": `const s = "it's"; // "Home"\nexport function Nav() { return <b>{s}</b>; }\n`,
      "Pick.tsx": `export function Pick() { return <select><option>Pro</option></select>; }\n`,
      "Ico.tsx": `export function Ico() { return <span className="material-symbols-outlined">delete</span>; }\n`,
      "index.html": `<p>Save</p>\n`,
    });
    for (const chain of [["Card"], ["Dialog"]]) expect((await find(repo, "Save", chain)).kind, chain[0]).not.toBe("unique");
    expect((await find(repo, "Home", ["Nav"])).kind).not.toBe("unique");
    expect((await find(repo, "Pro", ["Pick"])).kind).not.toBe("unique");
    expect((await find(repo, "delete", ["Ico"])).kind).not.toBe("unique");
  });

  it("prefers the innermost component", async () => {
    const repo = repoWith({
      "app/page.tsx": `export default function LandingPage() {\n  return <main><h2>Handleliste</h2><HeroPreview /></main>;\n}\n\nfunction HeroPreview() {\n  return <div><span>Handleliste</span></div>;\n}\n`,
    });
    const preview = await find(repo, "Handleliste", ["LandingPage", "HeroPreview"]);
    expect(preview.kind === "unique" && preview.match).toMatchObject({ line: 6, owner: "HeroPreview" });
    const page = await find(repo, "Handleliste", ["LandingPage"]);
    expect(page.kind === "unique" && page.match).toMatchObject({ line: 2, owner: "LandingPage" });
  });

  it("does not let page-controlled chain names steer it: no names, odd names, duplicates", async () => {
    const repo = repoWith({
      "a/Card.tsx": `export function Card({ title }: { title: string }) {\n  return <h2>{title}</h2>;\n}\n`,
      "b/Card.tsx": `export function Card() {\n  return <h2>Welcome</h2>;\n}\n`,
    });
    for (const chain of [[], [""], ["card"], ["CARD"], ["x y"]]) expect((await find(repo, "Welcome", chain)).kind, JSON.stringify(chain)).not.toBe("unique");
    expect((await find(repo, "Welcome", ["Home", "Card"])).kind).toBe("ambiguous"); // Card is declared twice
  });

  it("skips files it must not rewrite: not UTF-8, symlinks, server code, other apps", async () => {
    const latin1 = Buffer.from("export function Latin() { return <p>Blåbær</p>; }\n", "latin1");
    const outside = tempDir("pek-outside-");
    writeFileSync(join(outside, "Sneaky.tsx"), "export function Sneaky() { return <p>Hei</p>; }\n");
    const repo = repoWith({
      "apps/web/src/Alpha.tsx": "export function Alpha() { return <p>Hei</p>; }\n",
      "apps/web/src/Server.tsx": `"use server";\nexport function ServerBit() { return <p>Hallo</p>; }\n`,
      "apps/mobile/src/Alpha.tsx": "export function Alpha() { return <p>Hei</p>; }\n",
      "apps/web/src/Latin.tsx": latin1,
    });
    symlinkSync(join(outside, "Sneaky.tsx"), join(repo, "apps/web/src/Sneaky.tsx"));
    execFileSync("git", ["-C", repo, "add", "-A"]);
    const web = await find(repo, "Hei", ["Alpha"], join(repo, "apps/web"));
    expect(web.kind === "unique" && web.match.file).toBe("apps/web/src/Alpha.tsx");
    expect((await find(repo, "Hei", ["Sneaky"], join(repo, "apps/web"))).candidates.map((c) => c.file)).not.toContain("apps/web/src/Sneaky.tsx");
    expect((await find(repo, "Hallo", ["ServerBit"])).kind).not.toBe("unique");
    expect((await find(repo, "Blåbær", ["Latin"])).kind).toBe("none");
    expect((await find(repo, "Hei", ["Alpha"])).kind).toBe("ambiguous"); // without the scope: web and mobile
  });
});

describe("router links", () => {
  it("edits the text of next/link and react-router links, not of a local component that happens to be called Link", async () => {
    const repo = repoWith({
      "app/Nav.tsx": `import Link from "next/link";\nexport function Nav() { return <nav><Link href="/login">Logg inn</Link></nav>; }\n`,
      "app/Menu.tsx": `import { NavLink } from "react-router-dom";\nexport function Menu() { return <NavLink to="/help">Hjelp</NavLink>; }\n`,
      "app/Fake.tsx": `function Link({ children }: { children: string }) { return <script>{children}</script>; }\nexport function Fake() { return <Link>Kontakt oss</Link>; }\n`,
    });
    expect((await find(repo, "Logg inn", ["Nav"])).kind).toBe("unique");
    expect((await find(repo, "Hjelp", ["Menu"])).kind).toBe("unique");
    expect((await find(repo, "Kontakt oss", ["Fake"])).kind).not.toBe("unique");
  });
});
