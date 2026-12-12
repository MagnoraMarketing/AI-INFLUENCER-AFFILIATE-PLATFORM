import { describe, it, expect, beforeAll } from "vitest";
import { existsSync } from "node:fs";
import { freshDb } from "./helpers";
import { one } from "@/lib/db";
import { getActiveProfile, primaryReferenceImage } from "@/lib/pipeline/influencer";
import { DEFAULT_PERSONA } from "@/lib/content/persona";

describe("Kelly som AI-influencer", () => {
  beforeAll(async () => { await freshDb(); });

  it("ny profil hedder Kelly og har sin faste avatar som hovedbillede", async () => {
    const p = await getActiveProfile();
    expect(p.name).toBe("Kelly");
    expect(p.seed).toBe(424242);
    expect(await primaryReferenceImage(p.id)).toBe("/avatars/kelly.jpg");
  });

  it("avatar-billederne findes i public/", () => {
    expect(existsSync(`public${DEFAULT_PERSONA.avatar_url}`)).toBe(true);
    expect(existsSync("public/avatars/kelly-2.jpg")).toBe(true);
  });

  it("profilen beholder reklamemærkning", async () => {
    const p = await one<any>("SELECT disclosure_text FROM influencer_profiles WHERE is_active LIMIT 1");
    expect(p.disclosure_text.length).toBeGreaterThan(0);
  });
});
