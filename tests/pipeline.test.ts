import { describe, it, expect, beforeAll, vi } from "vitest";
import { freshDb } from "./helpers";
import { query, one } from "@/lib/db";
import { importFeed, storeSales } from "@/lib/pipeline/partnerads";
import { rankAllProducts } from "@/lib/pipeline/products";
import { createProjectForProduct } from "@/lib/pipeline/content";
import { runJobs } from "@/lib/jobs/runner";

const FEED = `<?xml version="1.0" encoding="utf-8"?><produkter>
<produkt><produktid>BC1</produktid><produktnavn>Gulvsæbe 1L</produktnavn><beskrivelse>Mild gulvsæbe til trægulve. Svanemærket og parfumefri.</beskrivelse><nypris>89,00</nypris><billedurl>https://img/1.jpg</billedurl><vareurl>https://www.partner-ads.com/dk/klikbanner.php?partnerid=1&amp;bannerid=2&amp;htmlurl=https://basicclean.dk/1</vareurl><lagerantal>10</lagerantal></produkt>
<produkt><produktid>BC2</produktid><produktnavn>Udsolgt vare</produktnavn><nypris>59,00</nypris><lagerantal>0</lagerantal></produkt>
</produkter>`;

describe("End-to-end pipeline (uden betalte tjenester)", () => {
  beforeAll(async () => {
    await freshDb();
    delete process.env.HF_TOKEN;
    vi.stubGlobal("fetch", async (url: string) => {
      if (String(url).includes("feed")) return new Response(new TextEncoder().encode(FEED), { status: 200 });
      throw new Error(`Uventet netværkskald: ${url}`);
    });
  });

  it("afviser import fra ikke-godkendt program", async () => {
    const p = await one<any>("INSERT INTO affiliate_programs (network, merchant, is_approved, has_feed, feed_url) VALUES ('partner-ads','Ukendt',false,true,'https://feed') RETURNING id");
    await expect(importFeed(p.id)).rejects.toThrow(/ikke godkendt/);
  });

  it("importerer, rangerer, planlægger og blokerer generering uden gratis adgang", async () => {
    const bc = await one<any>("SELECT id FROM affiliate_programs WHERE merchant='Basic Clean'");
    await query("UPDATE affiliate_programs SET feed_url='https://example.com/feed.xml' WHERE id=$1", [bc.id]);
    const r = await importFeed(bc.id);
    expect(r.imported).toBe(2);
    // Dubletter undgås
    await importFeed(bc.id);
    expect((await one<any>("SELECT count(*)::int c FROM products WHERE merchant='Basic Clean'")).c).toBe(2);

    // Lead-programmet skal have et sporbart link for at blive valgt
    await query("UPDATE affiliate_programs SET deeplink_template='https://www.partner-ads.com/dk/klikbanner.php?partnerid=1&bannerid=3&htmlurl={url}' WHERE merchant='Gardinbus.nu'");
    await rankAllProducts();
    const top = await one<any>("SELECT name, score FROM products WHERE merchant='Basic Clean' AND external_id='BC1'");
    const sold = await one<any>("SELECT score FROM products WHERE external_id='BC2'");
    expect(Number(top.score)).toBeGreaterThan(0);
    expect(Number(sold.score)).toBe(0);
    const lead = await one<any>("SELECT score FROM products WHERE merchant='Gardinbus.nu'");
    expect(Number(lead.score)).toBeGreaterThan(0);

    const pid = (await one<any>("SELECT id FROM products WHERE external_id='BC1'")).id;
    const projectId = await createProjectForProduct(pid);
    await runJobs({ budgetMs: 280_000 });

    const vp = await one<any>("SELECT * FROM video_projects WHERE id=$1", [projectId]);
    expect(["BLOCKED", "WAITING_FOR_FREE_GENERATION"]).toContain(vp.status);
    expect(vp.hook).toBeTruthy();
    const link = await one<any>("SELECT * FROM affiliate_links WHERE id=$1", [vp.affiliate_link_id]);
    expect(link.target_url).toContain(`uid=v${projectId}`);
    const script = await one<any>("SELECT * FROM video_scripts WHERE video_project_id=$1", [projectId]);
    expect(script.full_text).toMatch(/^Annonce\./);
    const voice = await one<any>("SELECT * FROM jobs WHERE type='content.voice' AND video_project_id=$1", [projectId]);
    expect(voice.status).toBe("BLOCKED");
    expect(voice.error).toContain("IKKE FORBUNDET");
    expect((await one<any>("SELECT count(*)::int c FROM video_generations")).c).toBe(0);
    const logs = await one<any>("SELECT count(*)::int c FROM generation_logs WHERE action='BLOCK'");
    expect(logs.c).toBe(1);
    expect((await one<any>("SELECT count(*)::int c FROM generation_logs WHERE action='SUBMIT'")).c).toBe(0);
  });

  it("gemmer kun faktiske salg og attribuerer via uid", async () => {
    const link = await one<any>("SELECT sub_id FROM affiliate_links LIMIT 1");
    await storeSales([{ external_id: "o1", program: "Basic Clean", sub_id: link.sub_id, order_value: 500, commission: 57.5, status: "Godkendt", converted_at: new Date(), raw: {} }], "csv");
    await storeSales([{ external_id: "o1", program: "Basic Clean", sub_id: link.sub_id, order_value: 500, commission: 57.5, status: "Godkendt", converted_at: new Date(), raw: {} }], "csv");
    const c = await one<any>("SELECT count(*)::int c, sum(amount)::float s FROM affiliate_commissions");
    expect(c.c).toBe(1);
    expect(c.s).toBe(57.5);
  });
});
