import { describe, it, expect, beforeAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { freshDb } from "./helpers";
import { one } from "@/lib/db";
import { createSalesVideo } from "@/lib/pipeline/quick";
import { runJobs } from "@/lib/jobs/runner";

const KELLY = readFileSync("public/avatars/kelly.jpg");

describe("Video uden gratis GPU (kvote brugt / ikke forbundet)", () => {
  beforeAll(async () => {
    await freshDb();
    delete process.env.HF_TOKEN;
    process.env.APP_URL = "https://app.test";
    vi.stubGlobal("fetch", async (url: string) => {
      const u = String(url);
      if (u === "https://luxbaby.dk/products/body.json")
        return Response.json({ product: { id: 9, title: "Økologisk body", handle: "body", body_html: "Blød body.", images: [{ src: "https://cdn.test/body.jpg" }], variants: [{ price: "129.00", available: true }] } });
      if (u === "https://app.test/avatars/kelly.jpg" || u === "https://cdn.test/body.jpg") return new Response(KELLY, { status: 200, headers: { "content-type": "image/jpeg" } });
      throw new Error(`Uventet netværkskald: ${u}`);
    });
  });

  it("laver alligevel en færdig salgsvideo (billede + zoom, produktkort, undertekster)", async () => {
    const lux = Number((await one<any>("SELECT id FROM affiliate_programs WHERE external_program_id='10904'"))!.id);
    const { projectId } = await createSalesVideo(lux, "https://luxbaby.dk/products/body");
    await runJobs({ types: ["content.script", "content.voice", "video.generate", "video.compose"], budgetMs: 400_000, maxJobs: 6 });
    const clip = await one<any>("SELECT source FROM video_assets WHERE video_project_id=$1 AND kind='video'", [projectId]);
    expect(clip.source).toBe("ffmpeg:still");
    const final = await one<any>("SELECT duration_s, source FROM video_assets WHERE video_project_id=$1 AND kind='final'", [projectId]);
    expect(final).toBeTruthy();
    expect(final.source).toContain("uden voiceover");
    const vp = await one<any>("SELECT status FROM video_projects WHERE id=$1", [projectId]);
    expect(vp.status).toBe("WAITING_FOR_APPROVAL");
  }, 180_000);
});
