import { describe, expect, it } from "vitest";
import { sha256Hex } from "@/lib/crypto";
import { ACCESS_COOKIE, decideGate } from "@/server/gate";

const KEY = "tajni-kljuc-za-test";
const on = { enabled: true, key: KEY };
const req = (path: string, cookie?: string) =>
  new Request(`https://meet.hr${path}`, cookie ? { headers: { cookie } } : undefined);

describe("faza Uskoro", () => {
  it("kad je isključena, sve prolazi bez promjena", async () => {
    expect(await decideGate(req("/"), { enabled: false, key: KEY })).toEqual({ action: "pass", hidden: false });
  });

  it("posjetitelj bez pristupa na naslovnici dobiva stranicu Uskoro", async () => {
    expect(await decideGate(req("/"), on)).toEqual({ action: "coming-soon" });
  });

  it("ostale javne stranice preusmjeravaju na naslovnicu", async () => {
    expect(await decideGate(req("/akademije/mind-leadership"), on)).toEqual({ action: "redirect", location: "/" });
    expect(await decideGate(req("/sitemap-index.xml"), on)).toEqual({ action: "redirect", location: "/" });
  });

  it("ispravna tajna poveznica postavlja kolačić i miče ključ iz adrese", async () => {
    const d = await decideGate(req(`/dogadanja?pristup=${KEY}&x=1`), on);
    expect(d.action).toBe("redirect");
    if (d.action !== "redirect") return;
    expect(d.location).toBe("/dogadanja?x=1");
    expect(d.setCookie).toContain(`${ACCESS_COOKIE}=${await sha256Hex(KEY)}`);
    expect(d.setCookie).toContain("HttpOnly");
    expect(d.setCookie).toContain("Secure");
  });

  it("kriva poveznica ne daje kolačić", async () => {
    const d = await decideGate(req("/?pristup=krivo"), on);
    expect(d).toEqual({ action: "redirect", location: "/" });
  });

  it("s ispravnim kolačićem web je otvoren, ali skriven od tražilica", async () => {
    const cookie = `nesto=1; ${ACCESS_COOKIE}=${await sha256Hex(KEY)}`;
    expect(await decideGate(req("/za-tvrtke", cookie), on)).toEqual({ action: "pass", hidden: true });
  });

  it("kolačić starog ključa više ne vrijedi", async () => {
    const cookie = `${ACCESS_COOKIE}=${await sha256Hex("stari-kljuc")}`;
    expect(await decideGate(req("/za-tvrtke", cookie), on)).toEqual({ action: "redirect", location: "/" });
  });

  it("bez postavljenog ključa nitko ne dobiva pristup", async () => {
    const d = await decideGate(req("/?pristup="), { enabled: true, key: undefined });
    expect(d).toEqual({ action: "redirect", location: "/" });
  });

  it("prijava, admin, API i statične datoteke nisu zaključani", async () => {
    for (const p of ["/prijava", "/prijava/potvrda?t=abc", "/admin", "/moj-racun", "/api/upit", "/uskoro"]) {
      expect(await decideGate(req(p), on)).toEqual({ action: "pass", hidden: true });
    }
    for (const p of ["/_astro/app.css", "/favicon.svg"]) {
      expect(await decideGate(req(p), on)).toEqual({ action: "pass", hidden: false });
    }
  });

  it("robots.txt za vrijeme faze Uskoro nema sitemap", async () => {
    expect(await decideGate(req("/robots.txt"), on)).toEqual({ action: "robots" });
  });
});
