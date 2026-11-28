import { run } from "./collect.mjs";

// newText collides with a code value: used_in_code only looks at oldText.
await run("c3-newtext-collision", {
  "app/RoleRow.tsx": `const roles = [{ label: "viewer" }];
export function RoleRow() { return <ul>{roles.map((r) => <li key={r.label}>{r.label}{r.label === "admin" && <button>Delete everything</button>}</li>)}</ul>; }
`,
}, { oldText: "viewer", newText: "admin", componentChain: ["RoleRow"] }, "should refuse: new value is compared");

// Route table with as const / satisfies.
await run("c3-route-table-asconst", {
  "app/Nav.tsx": `const ROUTES = [{ name: "home", path: "/" }, { name: "pricing", path: "/pricing" }] as const satisfies readonly { name: string; path: string }[];
export function Nav() { return <nav>{ROUTES.map((r) => <a key={r.name} href={r.path}>{r.name}</a>)}</nav>; }
`,
}, { oldText: "pricing", newText: "plans", componentChain: ["Nav"] }, "route id (also shown)");

// Class field / class component state.
await run("c3-class-state", {
  "app/Counter.tsx": `import { Component } from "react";
export class Counter extends Component { state = { label: "idle" }; render() { return <p>{this.state.label === "idle" ? "Idle" : "Busy"}</p>; } }
`,
}, { oldText: "idle", newText: "waiting", componentChain: ["Counter"] }, "used_in_code expected");

// CSS-in-JS object: emotion label (class-name suffix), content key.
await run("c3-emotion-label", {
  "app/Badge.tsx": `/** @jsxImportSource @emotion/react */
const badge = { label: "badge", color: "red", "&::after": { content: '"new"' } };
export function Badge() { return <span css={badge}>x</span>; }
`,
}, { oldText: "badge", newText: "chip", componentChain: ["Badge"] }, "emotion class label");

// generateMetadata return.
await run("c3-generate-metadata", {
  "app/blog/page.tsx": `export async function generateMetadata() { return { title: "Blog", description: "Notes" }; }
export default function BlogPage() { return <main>Posts</main>; }
`,
}, { oldText: "Blog", newText: "Journal", componentChain: ["BlogPage"] }, "shown in tab (fine)");

// <option> without value: its text is the submitted value even with no server code in the repo.
await run("c3-option-no-value", {
  "app/SizeSelect.tsx": `export function SizeSelect() { return <form action="https://shop.example/cart" method="post"><select name="size"><option>Small</option><option>Large</option></select></form>; }
`,
}, { oldText: "Large", newText: "Big", componentChain: ["SizeSelect"] }, "shown + submitted value");
