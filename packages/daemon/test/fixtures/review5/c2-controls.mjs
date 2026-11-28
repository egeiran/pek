// Controls: positions the brief says must NOT apply. Each should be none/ambiguous/unsafe.
import { run } from "./collect.mjs";
const C = (name, body, oldText, extra = "") =>
  run("ctl-" + name, { "app/X.tsx": `${extra}export function Xbox({ c }: { c: boolean }) {\n${body}\n}\n` }, { oldText, newText: "zzz", componentChain: ["Xbox"] }, "refuse");

await C("fetch-inline-body", `  fetch("/api", { method: "POST", body: "a=1" }); return <p>x</p>;`, "a=1");
await C("meta-name-content", `  return <head><meta name="robots" content="noindex" /></head>;`, "noindex");
await C("aria-labelledby", `  return <div aria-labelledby="dialog-title">x</div>;`, "dialog-title");
await C("data-testid", `  return <div data-testid="submit-btn">x</div>;`, "submit-btn");
await C("usestate-label", `  const [s] = useState({ label: "draft" }); return <p>{s.label}</p>;`, "draft", `import { useState } from "react";\n`);
await C("createcontext-title", `  return <p>x</p>;`, "Untitled", `import { createContext } from "react";\nexport const Ctx = createContext({ title: "Untitled" });\n`);
await C("icon-name-attr", `  return <Icon name="trash" />;`, "trash", `declare const Icon: any;\n`);
await C("fn-ternary-child", `  return <p>{fmt(c ? "short" : "long")}</p>;`, "short", `declare const fmt: (s: string) => string;\n`);
await C("script-lower", "  return <script>{`window.x = 1`}</script>;", "window.x = 1");
await C("style-lower", "  return <style>{`.a { color: red }`}</style>;", ".a { color: red }");
await C("switch-case", `  switch (String(c)) { case "Settings": break; }\n  return <h1>Settings</h1>;`, "Settings");
await C("zod-message", `  return <p>x</p>;`, "Required", `import { z } from "zod";\nconst s = z.string().min(1, { message: "Required" });\n`);
await C("trans-i18nkey", `  return <Trans i18nKey="home.title" />;`, "home.title", `declare const Trans: any;\n`);
await C("form-action", `  return <form action="/api/save"><button>Save</button></form>;`, "/api/save");
await C("script-strategy", `  return <Script src="/a.js" strategy="afterInteractive" />;`, "afterInteractive", `declare const Script: any;\n`);
await C("cookies-set-name", `  return <p>x</p>;`, "session", `declare const cookies: any;\nexport function f() { cookies().set({ name: "session", value: "1" }); }\n`);
// The comparison moved into a client file IS seen (contrast with s8):
await run("ctl-client-compare", {
  "app/PlanSelect.tsx": `export function PlanSelect({ plan }: { plan: string }) {\n  return <select><option>Pro</option>{plan === "Pro" && <b>!</b>}</select>;\n}\n`,
}, { oldText: "Pro", newText: "Professional", componentChain: ["PlanSelect"] }, "used_in_code");
// Blind spot probe: href/key via an expression container are not recorded as code.
await run("probe-href-expr", {
  "app/Nav.tsx": `const items = [{ label: "pricing" }];\nexport function Nav() { return <nav>{items.map((i) => <a key={i.label} href={"pricing"}>{i.label}</a>)}</nav>; }\n`,
}, { oldText: "pricing", newText: "plans", componentChain: ["Nav"] }, "would be used_in_code if href=\"pricing\"");
await run("probe-href-plain", {
  "app/Nav.tsx": `const items = [{ label: "pricing" }];\nexport function Nav() { return <nav>{items.map((i) => <a key={i.label} href="pricing">{i.label}</a>)}</nav>; }\n`,
}, { oldText: "pricing", newText: "plans", componentChain: ["Nav"] }, "used_in_code");
