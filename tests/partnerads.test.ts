import { describe, it, expect } from "vitest";
import { parseFeed, buildTrackedUrl, parseStock } from "@/lib/partnerads/feed";
import { parsePrograms } from "@/lib/partnerads/programs";
import { parseClicks, parseSalesCsv, parseCsv } from "@/lib/partnerads/reports";
import { parseNumber } from "@/lib/partnerads/xml";

describe("Partner-Ads parsere", () => {
  it("programliste (verificeret format)", () => {
    const xml = `<?xml version="1.0" encoding="iso-8859-1"?><partnerprogrammer><program><programid>8901</programid><programnavn>Basic Clean</programnavn><programurl>https://www.basicclean.dk/</programurl><kategorinavn>Bolig, Have og Interiør</kategorinavn><kliksats>0.00</kliksats><leadsats>0.00</leadsats><provision>11.50</provision><cookietid>40</cookietid><status>Aktiv</status></program></partnerprogrammer>`;
    const p = parsePrograms(xml);
    expect(p[0]).toMatchObject({ programid: "8901", provision: 11.5, cookietid: 40 });
  });
  it("klikoversigt med uid og dansk dato", () => {
    const xml = `<klikoversigt><klik><programid>9296</programid><programnavn>Gardinbus.nu</programnavn><dato>1-12-2026</dato><tid>12:50</tid><url></url><uid>v12</uid><uid2></uid2><salg>Nej</salg></klik><klik><programid>1</programid><programnavn>X</programnavn><dato>11-12-2026</dato><tid>02:19</tid><uid></uid><salg>Ja</salg></klik></klikoversigt>`;
    const c = parseClicks(xml);
    expect(c).toHaveLength(2);
    expect(c[0].uid).toBe("v12");
    expect(c[0].clicked_at?.toISOString()).toBe("2026-12-01T11:50:00.000Z");
    expect(c[1].sale).toBe(true);
  });
  it("produktfeed med danske og engelske tags", () => {
    const xml = `<produkter><produkt><forhandler>Bodylab</forhandler><kategorinavn>Proteinpulver</kategorinavn><brand>Bodylab</brand><produktnavn>Whey 100</produktnavn><produktid>W100</produktid><beskrivelse>God whey.</beskrivelse><nypris>299,00</nypris><glpris>349,00</glpris><billedurl>https://x/y.jpg</billedurl><vareurl>https://www.partner-ads.com/dk/klikbanner.php?partnerid=1&amp;bannerid=2&amp;htmlurl=https://bodylab.dk/w</vareurl><lagerantal>5</lagerantal></produkt>
      <produkt><produktnavn>Whey 100</produktnavn><produktid>W100</produktid><forhandler>Bodylab</forhandler></produkt></produkter>`;
    const items = parseFeed(xml, "Bodylab");
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ external_id: "W100", price: 299, old_price: 349, in_stock: true, stock_quantity: 5 });
    expect(items[0].affiliate_url).toContain("partner-ads.com");
    const en = parseFeed(`<products><product><productid>A1</productid><productname>Gardin</productname><price>199.95</price><stockstatus>in stock</stockstatus><producturl>https://g.dk/a</producturl></product></products>`, "Gardinshoppen.dk");
    expect(en[0]).toMatchObject({ external_id: "A1", price: 199.95, in_stock: true, product_url: "https://g.dk/a", merchant: "Gardinshoppen.dk" });
  });
  it("tracking-link får uid", () => {
    const u = buildTrackedUrl({ affiliateUrl: "https://www.partner-ads.com/dk/klikbanner.php?partnerid=1&bannerid=2&htmlurl=x", productUrl: null, deeplinkTemplate: null, subIdParam: "uid", subId: "v5" });
    expect(u).toContain("uid=v5");
    const d = buildTrackedUrl({ affiliateUrl: null, productUrl: "https://shop.dk/p?a=1", deeplinkTemplate: "https://www.partner-ads.com/dk/klikbanner.php?partnerid=1&bannerid=2&htmlurl={url}", subIdParam: "uid", subId: "v6" });
    expect(d).toContain(encodeURIComponent("https://shop.dk/p?a=1"));
    expect(d).toContain("uid=v6");
    expect(buildTrackedUrl({ affiliateUrl: null, productUrl: "https://x", deeplinkTemplate: null, subIdParam: "uid", subId: "v" })).toBeNull();
  });
  it("salg fra CSV – rækker uden provision afvises (intet opfindes)", () => {
    const csv = `Ordrenr;Dato;Programnavn;uid;Omsætning;Provision;Status\n1001;05-12-2026;Bodylab;v12;"1.299,00";155,88;Godkendt\n1002;05-12-2026;Bodylab;v12;300,00;;Afventer\n`;
    const s = parseSalesCsv(csv);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ external_id: "1001", sub_id: "v12", order_value: 1299, commission: 155.88 });
    expect(parseCsv('a,b\n"x, y",2\n')[0]).toEqual({ a: "x, y", b: "2" });
  });
  it("tal og lager", () => {
    expect(parseNumber("1.234,50")).toBe(1234.5);
    expect(parseNumber("99.95")).toBe(99.95);
    expect(parseStock("Udsolgt")).toBe(false);
    expect(parseStock("0")).toBe(false);
    expect(parseStock("På lager")).toBe(true);
  });
});
