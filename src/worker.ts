/**
 * Ulaz Workera: Astro poslužuje stranice, a ispred njega je zaključavanje faze „Uskoro” (src/server/gate.ts).
 * Kad COMING_SOON nije "1" (lokalno, preview), zahtjev ide ravno u Astro.
 */
import astro from "@astrojs/cloudflare/entrypoints/server";
import { COMING_SOON_PATH, decideGate } from "@/server/gate";

type GateEnv = { COMING_SOON?: string; PRISTUP_KLJUC?: string };

const ROBOTS_COMING_SOON = "User-agent: *\nAllow: /\n";

function noStore(res: Response, extra: Record<string, string> = {}) {
  const out = new Response(res.body, res);
  out.headers.set("cache-control", "no-store");
  out.headers.set("vary", "Cookie");
  for (const [k, v] of Object.entries(extra)) out.headers.set(k, v);
  return out;
}

export default {
  async fetch(request: Request, env: GateEnv, ctx: ExecutionContext): Promise<Response> {
    const decision = await decideGate(request, { enabled: env.COMING_SOON === "1", key: env.PRISTUP_KLJUC });

    switch (decision.action) {
      case "pass": {
        const res = await astro.fetch(request, env as never, ctx);
        // Dok je web skriven, ništa osim stranice „Uskoro” ne smije u tražilice.
        return decision.hidden ? noStore(res, { "x-robots-tag": "noindex" }) : res;
      }
      case "coming-soon": {
        const page = new Request(new URL(COMING_SOON_PATH, request.url), { headers: request.headers });
        const res = await astro.fetch(page, env as never, ctx);
        return noStore(new Response(res.body, { status: 200, headers: res.headers }));
      }
      case "robots":
        return new Response(ROBOTS_COMING_SOON, { headers: { "content-type": "text/plain; charset=utf-8" } });
      case "redirect": {
        const headers = new Headers({ location: decision.location, "cache-control": "no-store" });
        if (decision.setCookie) headers.append("set-cookie", decision.setCookie);
        return new Response(null, { status: decision.setCookie ? 303 : 302, headers });
      }
    }
  },
} satisfies ExportedHandler<GateEnv>;
