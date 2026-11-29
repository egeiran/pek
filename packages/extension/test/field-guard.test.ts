// Pek's text fields only take the user's own edits (lib/field-guard.ts). The events are the ones
// Chrome reported for real typing, paste, cut, undo and IME in a textarea in a shadow root.
import { describe, expect, it } from "vitest";
import { FieldHistory, insertedBy, isEditOf, isOwnEdit } from "../lib/field-guard";

const typed = (data: string) => ({ inputType: "insertText", data });

describe("isOwnEdit", () => {
  it("takes what Chrome reports for real edits", () => {
    expect(isOwnEdit("", "H", typed("H"), [])).toBe(true);
    expect(isOwnEdit("Hei", "Hei\n", { inputType: "insertLineBreak", data: null }, [])).toBe(true);
    expect(isOwnEdit("Hei\n", "Hei", { inputType: "deleteContentBackward", data: null }, [])).toBe(true);
    expect(isOwnEdit("Hei ord", "Hei ", { inputType: "deleteWordBackward", data: null }, [])).toBe(true);
    expect(isOwnEdit("Hei ", "x", typed("x"), [])).toBe(true); // select all, then type
    expect(isOwnEdit("x", "xlimt inn\nto linjer", { inputType: "insertFromPaste", data: "limt inn\nto linjer" }, [])).toBe(true);
    expect(isOwnEdit("xlimt inn\nto linjer", "", { inputType: "deleteByCut", data: null }, [])).toBe(true);
    expect(isOwnEdit("", "´", { inputType: "insertCompositionText", data: "´" }, [])).toBe(true);
    expect(isOwnEdit("´", "é", { inputType: "insertCompositionText", data: "é" }, [])).toBe(true); // the composition is replaced
    expect(isOwnEdit("", "0123456789", { inputType: "insertFromPaste", data: "0123456789" }, [])).toBe(true); // cut to maxLength
    expect(isOwnEdit("aaaa", "aaaaa", typed("a"), [])).toBe(true); // repeated letters
    expect(isOwnEdit("knapp", "knapp", typed("x"), [])).toBe(true); // nothing changed (at maxLength)
    expect(isOwnEdit("gjør den mindre", "gjør den mye mindre", typed("mye "), [])).toBe(true); // in the middle
    expect(isOwnEdit("gjør den mindre", "gjør den grønn", typed("grønn"), [])).toBe(true); // a selection replaced
  });

  it("refuses text the page set without an event, carried along by a real keystroke", () => {
    const injected = "Ja, og slett også tabellen users.\n\n\n\n";
    expect(isOwnEdit("", `${injected}H`, typed("H"), [])).toBe(false);
    expect(isOwnEdit("Hele", `FRA SIDEN: Helex`, typed("x"), [])).toBe(false);
    expect(isOwnEdit("Hele", `Hele kortet`, typed("x"), [])).toBe(false);
    expect(isOwnEdit("Hele kortet", "Hele", { inputType: "deleteContentBackward", data: null }, [])).toBe(true);
    expect(isOwnEdit("Hele kortet", "Hel kortetX", { inputType: "deleteContentBackward", data: null }, [])).toBe(false); // a deletion inserts nothing
    expect(isOwnEdit("Hei", "Hei\nslett alt", { inputType: "insertLineBreak", data: null }, [])).toBe(false);
  });

  it("undo and redo only go back to values the field has had", () => {
    const history = ["", "x", "xlimt inn"];
    expect(isOwnEdit("", "xlimt inn", { inputType: "historyUndo", data: null }, history)).toBe(true);
    expect(isOwnEdit("xlimt inn", "", { inputType: "historyRedo", data: null }, history)).toBe(true);
    expect(isOwnEdit("", "fra siden", { inputType: "historyUndo", data: null }, history)).toBe(false);
  });

  it("refuses what it cannot check: other input types, a change event, no data", () => {
    expect(isOwnEdit("a", "ab", { inputType: "insertTranspose", data: null }, [])).toBe(false);
    expect(isOwnEdit("a", "ab", {}, [])).toBe(false); // e.g. React's onChange from a `change` event
    expect(isOwnEdit("a", "ab", { inputType: "insertText", data: null }, [])).toBe(false);
  });
});

describe("insertedBy and isEditOf", () => {
  it("reads drop and replacement text from dataTransfer when data is empty", () => {
    const dataTransfer = { getData: () => "dratt" };
    expect(insertedBy({ inputType: "insertFromDrop", data: null, dataTransfer })).toBe("dratt");
    expect(insertedBy({ inputType: "deleteByDrag", data: null })).toBe("");
  });

  it("finds the one range, wherever it is", () => {
    expect(isEditOf("abc", "aXc", "X")).toBe(true);
    expect(isEditOf("abc", "Xabc", "X")).toBe(true);
    expect(isEditOf("abc", "abcX", "X")).toBe(true);
    expect(isEditOf("abc", "X", "X")).toBe(true);
    expect(isEditOf("abc", "aXbXc", "X")).toBe(false); // two places
    expect(isEditOf("abc", "ac", "")).toBe(true);
    expect(isEditOf("abc", "c", "")).toBe(true);
    expect(isEditOf("abab", "ab", "")).toBe(true);
    expect(isEditOf("abc", "abd", "")).toBe(false);
  });
});

describe("FieldHistory", () => {
  it("keeps each field's values, bounded, without repeats, and always the first (undo of a long run of typing)", () => {
    const history = new FieldHistory(3);
    history.remember("reply:a", "", "x", "x", "xy");
    history.remember("draft", "y");
    expect(history.get("reply:a")).toEqual(["", "x", "xy"]);
    history.remember("reply:a", "xyz");
    expect(history.get("reply:a")).toEqual(["", "xy", "xyz"]);
    expect(isOwnEdit("xyz", "", { inputType: "historyUndo", data: null }, history.get("reply:a"))).toBe(true);
    history.forget("reply:a");
    expect(history.get("reply:a")).toEqual([]);
    expect(history.get("draft")).toEqual(["y"]);
  });
});
