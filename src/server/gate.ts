/**
 * Zaključavanje javnog weba dok traje faza „Uskoro” (COMING_SOON = "1" u produkciji).
 *
 * - Posjetitelj bez pristupa na "/" dobiva stranicu „Uskoro”, a ostale javne adrese preusmjeravaju na "/".
 * - Tajna poveznica `https://meet.hr/?pristup=<ključ>` postavlja kolačić na 90 dana i otvara cijeli web.
 * - U kolačiću je SHA-256 sažetak ključa, pa promjena ključa (secret PRISTUP_KLJUC) poništava sve stare pristupe.
 * - Prijava, admin, korisnički račun, API i statične datoteke nisu zaključani: štiti ih prijava,
 *   a poveznica za prijavu iz e-pošte mora raditi i na uređaju bez kolačića.
 */
import { sha256Hex } from "@/lib/crypto";

export const ACCESS_COOKIE = "meet_pristup";
export const ACCESS_PARAM = "pristup";
export const ACCESS_DAYS = 90;
export const COMING_SOON_PATH = "/uskoro";

// Statične datoteke idu bez ikakve promjene (i dalje ih smiju čuvati preglednici i CDN).
const STATIC_PREFIXES = ["/_astro/"];
const STATIC_FILES = new Set(["/favicon.svg", "/apple-touch-icon.png"]);
// Otvorene stranice: rade i bez kolačića, ali ne idu u tražilice dok traje faza „Uskoro”.
const OPEN_PREFIXES = ["/prijava", "/odjava", "/admin", "/moj-racun", "/api/"];

export type GateDecision =
  | { action: "pass"; hidden: boolean }
  | { action: "coming-soon" }
  | { action: "robots" }
  | { action: "redirect"; location: string; setCookie?: string };

function isStatic(path: string) {
  return STATIC_FILES.has(path) || STATIC_PREFIXES.some((p) => path.startsWith(p));
}

function isOpen(path: string) {
  return path === COMING_SOON_PATH || OPEN_PREFIXES.some((p) => path === p.replace(/\/$/, "") || path.startsWith(p));
}

function readCookie(header: string | null, name: string): string | null {
  for (const part of (header ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function decideGate(request: Request, opts: { enabled: boolean; key: string | undefined }): Promise<GateDecision> {
  if (!opts.enabled) return { action: "pass", hidden: false };
  const url = new URL(request.url);
  if (isStatic(url.pathname)) return { action: "pass", hidden: false };
  const key = opts.key?.trim() ?? "";
  const expected = key ? await sha256Hex(key) : "";

  // Tajna poveznica: provjeri ključ, postavi kolačić i makni ključ iz adrese.
  const given = url.searchParams.get(ACCESS_PARAM);
  if (given !== null) {
    url.searchParams.delete(ACCESS_PARAM);
    const clean = url.pathname + (url.search || "");
    if (expected && sameText(await sha256Hex(given.trim()), expected)) {
      const cookie = `${ACCESS_COOKIE}=${expected}; Max-Age=${ACCESS_DAYS * 86_400}; Path=/; HttpOnly; Secure; SameSite=Lax`;
      return { action: "redirect", location: clean, setCookie: cookie };
    }
    return { action: "redirect", location: clean };
  }

  if (isOpen(url.pathname)) return { action: "pass", hidden: true };

  const cookie = readCookie(request.headers.get("cookie"), ACCESS_COOKIE);
  if (expected && cookie && sameText(cookie, expected)) return { action: "pass", hidden: true };

  if (url.pathname === "/robots.txt") return { action: "robots" };
  if (url.pathname === "/" || url.pathname === "/index.html") return { action: "coming-soon" };
  return { action: "redirect", location: "/" };
}
