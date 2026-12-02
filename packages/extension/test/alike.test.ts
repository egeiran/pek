import { beforeEach, describe, expect, it } from "vitest";
import { alike, similar } from "@/lib/alike";

const options = { ignore: () => false, visible: () => true, max: 9 };
const $ = (selector: string) => document.querySelector(selector)!;
const ids = (els: Element[]) => els.map((el) => el.id);

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("alike (#35)", () => {
  it("the same button in every card, those after it first, whatever the card around it differs in", () => {
    document.body.innerHTML = `<main><ul>
      ${[1, 2, 3, 4].map((n) => `<li class="card p-4 ${n === 3 ? "sold-out" : ""}"><h3 id="h${n}">K${n}</h3><div><span>kr</span><button id="b${n}" class="btn primary">Kjøp</button></div></li>`).join("")}
    </ul></main>`;
    expect(ids(alike([$("#b2")], options))).toEqual(["b3", "b4", "b1"]);
    expect(ids(alike([$("#h1")], options))).toEqual(["h2", "h3", "h4"]);
    expect(ids(alike([$("#b2"), $("#b3")], options))).toEqual(["b4", "b1"]);
    expect(ids(alike([$("#b2"), $("#b3"), $("#b4"), $("#b1")], options))).toEqual([]);
  });

  it("links in a menu, also the active one", () => {
    document.body.innerHTML = `<nav><ul>${[1, 2, 3].map((n) => `<li><a id="a${n}" class="px-3 py-2 ${n === 1 ? "font-bold" : ""}">L${n}</a></li>`).join("")}</ul></nav>`;
    expect(ids(alike([$("#a2")], options))).toEqual(["a3", "a1"]);
  });

  it("without a repeated ancestor, the same classes elsewhere, and nothing for an element without any", () => {
    document.body.innerHTML = `<header class="top"><a id="x1" class="cta big">Bestill</a></header><section><div><p><a id="x2" class="big cta">Bestill</a></p></div></section><aside><em id="e1">a</em></aside><footer><i><em id="e2">b</em></i></footer>`;
    expect(ids(alike([$("#x1")], options))).toEqual(["x2"]);
    expect(alike([$("#e1")], options)).toEqual([]);
  });

  it("offers nothing when the picked are different things", () => {
    document.body.innerHTML = `<ul>${[1, 2, 3].map((n) => `<li class="card"><h3 id="h${n}">K</h3><button id="b${n}">Kjøp</button></li>`).join("")}</ul>`;
    expect(alike([$("#b1"), $("#h2")], options)).toEqual([]);
  });

  it("a different element at the same place does not count", () => {
    document.body.innerHTML = `<ul><li class="c"><button id="b1" class="btn">Kjøp</button></li><li class="c"><button id="b2" class="link danger">Slett</button></li><li class="c"><a id="b3" class="btn">Kjøp</a></li></ul>`;
    expect(alike([$("#b1")], options)).toEqual([]);
  });

  it("stays inside what there is room for, skips what is hidden or ours, and never nests", () => {
    document.body.innerHTML = `<ul>${Array.from({ length: 30 }, (_, n) => `<li id="l${n}" class="row">R</li>`).join("")}</ul>`;
    expect(alike([$("#l0")], options)).toHaveLength(9);
    expect(alike([$("#l0")], { ...options, max: 0 })).toEqual([]);
    expect(ids(alike([$("#l0")], { ...options, max: 2, ignore: (el) => el.id === "l1", visible: (el) => el.id !== "l2" }))).toEqual(["l3", "l4"]);
    document.body.innerHTML = `<div class="box a" id="o"><div class="box a" id="i"></div></div>`;
    expect(alike([$("#o")], options)).toEqual([]);
  });

  it("a huge page costs a bounded walk: deep in a long list, or with a wall of classes, there is no suggestion from it", () => {
    document.body.innerHTML = `<section class="s"><div>${"<i></i>".repeat(1500)}<b id="deep"></b></div></section><section class="s"><div>${"<i></i>".repeat(1500)}<b></b></div></section>`;
    expect(alike([$("#deep")], options)).toEqual([]);
    const many = Array.from({ length: 41 }, (_, i) => `c${i}`).join(" ");
    document.body.innerHTML = `<p id="a" class="${many}"></p><p id="b" class="${many}"></p>`;
    expect(similar($("#a"), $("#b"))).toBe(false);
  });

  it("a removed element offers nothing", () => {
    document.body.innerHTML = `<ul><li id="a" class="r"></li><li id="b" class="r"></li></ul>`;
    const a = $("#a");
    a.remove();
    expect(alike([a], options)).toEqual([]);
  });

  it("similar needs half of the classes in common", () => {
    document.body.innerHTML = `<p id="a" class="x y z"></p><p id="b" class="x y w"></p><p id="c" class="q r x"></p><p id="d"></p>`;
    expect(similar($("#a"), $("#b"))).toBe(true);
    expect(similar($("#a"), $("#c"))).toBe(false);
    expect(similar($("#a"), $("#d"))).toBe(false);
  });
});
