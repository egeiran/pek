import { describe, expect, it } from "vitest";
import { isDevUrl, isNeverHere, listenerExcludes, normalizeRefSettings, originOf } from "@/lib/ref-settings";
import { DEV_MATCHES } from "@/lib/settings";

describe("where Pek may capture (plan §7.11)", () => {
  it("is off by default and keeps only real web origins in «aldri her»", () => {
    expect(normalizeRefSettings(undefined)).toEqual({ allSites: false, neverHere: [] });
    expect(normalizeRefSettings({ allSites: "yes" }).allSites).toBe(false);
    const settings = normalizeRefSettings({ allSites: true, neverHere: ["https://mail.example.com/inbox", "bank.example", "javascript:alert(1)", "*.evil", 3, "https://mail.example.com"] });
    expect(settings).toEqual({ allSites: true, neverHere: ["https://mail.example.com", "https://bank.example"] });
    expect(originOf("file:///etc/passwd")).toBeNull();
  });

  it("never listens on dev pages or excluded hosts (Chrome patterns have no port)", () => {
    const excludes = listenerExcludes({ allSites: true, neverHere: ["https://mail.example.com:8443", "http://a.test"] });
    expect(excludes).toEqual([...DEV_MATCHES, "https://mail.example.com/*", "http://a.test/*"]);
  });

  it("recognises the overlay's dev pages like DEV_MATCHES does", () => {
    for (const url of ["http://localhost:3000/x", "http://127.0.0.1:5173/", "http://shop.localhost/", "https://localhost/"]) expect(isDevUrl(url), url).toBe(true);
    for (const url of ["https://127.0.0.1/", "https://shop.localhost/", "http://localhost.evil.test/", "https://example.com/", "chrome-extension://abc/x.html", "nonsense"]) expect(isDevUrl(url), url).toBe(false);
  });

  it("«aldri her» matches scheme and host, whatever the port and path", () => {
    const settings = normalizeRefSettings({ allSites: true, neverHere: ["https://mail.example.com:8443"] });
    expect(isNeverHere(settings, "https://mail.example.com/inbox?x=1")).toBe(true);
    expect(isNeverHere(settings, "https://mail.example.com:9999/")).toBe(true);
    expect(isNeverHere(settings, "http://mail.example.com/")).toBe(false);
    expect(isNeverHere(settings, "https://example.com/")).toBe(false);
    expect(isNeverHere(settings, "not a url")).toBe(false);
  });
});
