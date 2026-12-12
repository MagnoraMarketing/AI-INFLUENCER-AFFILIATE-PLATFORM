// End-to-end test af ét BabySam-produkt ud fra programmets Partner-Ads-data:
// program 7013 "Babysam.dk", 9 % provision (låst), 28 dages cookie, produktfeed via feed_udlaes.php (partnerid+bannerid+feedid).
// Feedet er et testudsnit i Partner-Ads' format (ISO-8859-1, danske tags) – intet netværkskald.
import { describe, it, expect, beforeAll, vi } from "vitest";
import { freshDb } from "./helpers";
import { query, one } from "@/lib/db";
import { getSetting, setSetting } from "@/lib/settings";
import { importFeed, storeSales } from "@/lib/pipeline/partnerads";
import { rankAllProducts } from "@/lib/pipeline/products";
import { createProjectForProduct } from "@/lib/pipeline/content";
import { runJobs } from "@/lib/jobs/runner";

const PARTNER_ID = "99999"; // test-partner-ID
const FEED_URL = `https://www.partner-ads.com/dk/feed_udlaes.php?partnerid=${PARTNER_ID}&bannerid=12345&feedid=678`;
const PRODUCT_URL = "https://www.babysam.dk/barnevogne/test-barnevogn-3-i-1";

const FEED = `<?xml version="1.0" encoding="iso-8859-1"?>
<produkter>
<produkt>
  <forhandler>Babysam.dk</forhandler>
  <kategorinavn>Barnevogne</kategorinavn>
  <brand>Testmærke</brand>
  <produktnavn>Barnevogn 3-i-1 &#8211; grå</produktnavn>
  <produktid>BS-TEST-1</produktid>
  <ean>5700000000017</ean>
  <beskrivelse>Kombivogn med lift, klapvognsdel og autostolsadaptere. Let at folde sammen og nem at manøvrere.</beskrivelse>
  <nypris>2.999,00</nypris>
  <glpris>3.999,00</glpris>
  <billedurl>https://www.babysam.dk/images/test-barnevogn.jpg</billedurl>
  <vareurl>https://www.partner-ads.com/dk/klikbanner.php?partnerid=${PARTNER_ID}&amp;bannerid=7013&amp;htmlurl=${PRODUCT_URL}</vareurl>
  <lagerantal>7</lagerantal>
</produkt>
<produkt>
  <forhandler>Babysam.dk</forhandler>
  <kategorinavn>Autostole</kategorinavn>
  <produktnavn>Autostol 0-13 kg</produktnavn>
  <produktid>BS-TEST-2</produktid>
  <nypris>1.499,00</nypris>
  <lagerstatus>Udsolgt</lagerstatus>
</produkt>
</produkter>`;

describe("BabySam via Partner-Ads (program 7013)", () => {
  const fetched: string[] = [];

  beforeAll(async () => {
    await freshDb();
    delete process.env.HF_TOKEN;
    vi.stubGlobal("fetch", async (url: string) => {
      fetched.push(String(url));
      if (String(url).includes("feed_udlaes.php")) {
        // Partner-Ads leverer ISO-8859-1 – æøå skal dekodes korrekt.
        return new Response(Buffer.from(FEED, "latin1"), { status: 200 });
      }
      throw new Error(`Uventet netværkskald: ${url}`);
    });
  });

  it("programmet er godkendt med Partner-Ads-satserne", async () => {
    const p = await one<any>("SELECT * FROM affiliate_programs WHERE network='partner-ads' AND external_program_id='7013'");
    expect(p).toMatchObject({ merchant: "Babysam.dk", is_approved: true, has_feed: true, commission_type: "percent", commission_locked: true, cookie_days: 28 });
    expect(Number(p.commission_value)).toBe(9);
  });

  it("springer over uden feed-URL (Partner-Ads kræver feedid fra panelet)", async () => {
    const p = await one<any>("SELECT id FROM affiliate_programs WHERE external_program_id='7013'");
    expect(await importFeed(p.id)).toMatchObject({ imported: 0, skipped: "no-feed-url" });
    expect(fetched).toHaveLength(0);
  });

  it("importerer feedet fra den indsatte feed-URL og lærer partner-ID'et", async () => {
    const p = await one<any>("SELECT id FROM affiliate_programs WHERE external_program_id='7013'");
    await setSetting("partnerads_partner_id", ""); // migreringen sætter 52168 – her testes at ID'et læres fra feed-URL'en
    await query("UPDATE affiliate_programs SET feed_url=$2 WHERE id=$1", [p.id, FEED_URL]);
    const r = await importFeed(p.id);
    expect(r.imported).toBe(2);
    expect(fetched[0]).toBe(FEED_URL);
    expect(await getSetting("partnerads_partner_id")).toBe(PARTNER_ID);

    const vogn = await one<any>("SELECT * FROM products WHERE merchant='Babysam.dk' AND external_id='BS-TEST-1'");
    expect(vogn).toMatchObject({ name: "Barnevogn 3-i-1 – grå", category: "Barnevogne", brand: "Testmærke", ean: "5700000000017", in_stock: true, stock_quantity: 7 });
    expect(Number(vogn.price)).toBe(2999);
    expect(Number(vogn.old_price)).toBe(3999);
    expect(vogn.affiliate_url).toContain("partner-ads.com");
    expect(vogn.affiliate_url).toContain(PRODUCT_URL);

    const stol = await one<any>("SELECT in_stock FROM products WHERE external_id='BS-TEST-2'");
    expect(stol.in_stock).toBe(false);

    const prog = await one<any>("SELECT last_import_status, last_import_count FROM affiliate_programs WHERE id=$1", [p.id]);
    expect(prog).toMatchObject({ last_import_status: "OK", last_import_count: 2 });
  });

  it("rangerer kun varen på lager", async () => {
    await rankAllProducts();
    const vogn = await one<any>("SELECT score FROM products WHERE external_id='BS-TEST-1'");
    const stol = await one<any>("SELECT score FROM products WHERE external_id='BS-TEST-2'");
    expect(Number(vogn.score)).toBeGreaterThan(0);
    expect(Number(stol.score)).toBe(0);
  });

  it("laver videoprojekt med sporbart link (uid) og reklamemærkning – uden betalt generering", async () => {
    const pid = (await one<any>("SELECT id FROM products WHERE external_id='BS-TEST-1'")).id;
    const projectId = await createProjectForProduct(pid);
    await runJobs({ budgetMs: 280_000 });

    const vp = await one<any>("SELECT * FROM video_projects WHERE id=$1", [projectId]);
    expect(["BLOCKED", "WAITING_FOR_FREE_GENERATION"]).toContain(vp.status);
    const link = await one<any>("SELECT * FROM affiliate_links WHERE id=$1", [vp.affiliate_link_id]);
    const u = new URL(link.target_url);
    expect(u.hostname).toBe("www.partner-ads.com");
    expect(u.searchParams.get("partnerid")).toBe(PARTNER_ID);
    expect(u.searchParams.get("uid")).toBe(`v${projectId}`);
    expect(u.searchParams.get("htmlurl")).toBe(PRODUCT_URL);

    const script = await one<any>("SELECT full_text FROM video_scripts WHERE video_project_id=$1", [projectId]);
    expect(script.full_text).toMatch(/^Annonce\./);
    expect((await one<any>("SELECT count(*)::int c FROM video_generations")).c).toBe(0);
  });

  it("salg via uid attribueres til produktet med 9 % provision", async () => {
    const link = await one<any>("SELECT id, sub_id, product_id FROM affiliate_links LIMIT 1");
    const orderValue = 2999;
    const commission = Math.round(orderValue * 0.09 * 100) / 100; // 269.91
    await storeSales([{ external_id: "bs-o1", program: "Babysam.dk", sub_id: link.sub_id, order_value: orderValue, commission, status: "Godkendt", converted_at: new Date(), raw: {} }], "csv");
    const conv = await one<any>("SELECT * FROM affiliate_conversions WHERE external_id='bs-o1'");
    expect(conv.affiliate_link_id).toBe(link.id);
    expect(conv.product_id).toBe(link.product_id);
    const c = await one<any>("SELECT amount::float a FROM affiliate_commissions WHERE conversion_id=$1", [conv.id]);
    expect(c.a).toBe(269.91);
  });
});
