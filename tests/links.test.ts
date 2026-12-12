import { describe, it, expect } from "vitest";
import { parsePartnerAdsLink, deeplinkTemplateFrom, partnerIdFrom } from "@/lib/partnerads/links";
import { buildTrackedUrl } from "@/lib/partnerads/feed";

// Formaterne som Partner-Ads viser dem under "Reklameudvalg / Affiliatelinks" (Luxbaby.dk).
const WEB = "https://www.partner-ads.com/dk/klikbanner.php?partnerid=52168&bannerid=106900";
const WEB_PRODUCT = "https://www.partner-ads.com/dk/klikbanner.php?partnerid=52168&bannerid=106900&htmlurl=PRODUKTLINK";
const SOME = "https://www.partner-ads.com/dk/c/p/52168/b/106900/";
const SOME_PRODUCT = "https://www.partner-ads.com/dk/c/p/52168/b/106900/PRODUKTLINK";

describe("Partner-Ads affiliate-links", () => {
  it("læser partner-ID og banner-ID fra alle fire formater", () => {
    for (const l of [WEB, WEB_PRODUCT, SOME, SOME_PRODUCT]) {
      expect(parsePartnerAdsLink(l)).toMatchObject({ partnerId: "52168", bannerId: "106900" });
    }
    expect(parsePartnerAdsLink("www.partner-ads.com/dk/c/p/52168/b/106900/")?.partnerId).toBe("52168");
    expect(parsePartnerAdsLink("https://www.partner-ads.com/dk/feed_udlaes.php?partnerid=52168&bannerid=106900&feedid=9")).toMatchObject({ feedId: "9" });
  });

  it("afviser andre domæner og ugyldige links", () => {
    expect(parsePartnerAdsLink("https://evil.example/klikbanner.php?partnerid=52168")).toBeNull();
    expect(parsePartnerAdsLink("https://partner-ads.com.evil.example/c/p/1/b/2/")).toBeNull();
    expect(parsePartnerAdsLink("ikke et link")).toBeNull();
    expect(partnerIdFrom("")).toBeNull();
  });

  it("partner-ID accepteres som tal eller link", () => {
    expect(partnerIdFrom("52168")).toBe("52168");
    expect(partnerIdFrom(` ${SOME_PRODUCT} `)).toBe("52168");
  });

  it("laver deeplink-skabelon, der giver sporbare produktlinks med uid", () => {
    const t = deeplinkTemplateFrom(SOME)!;
    expect(t).toBe("https://www.partner-ads.com/dk/klikbanner.php?partnerid=52168&bannerid=106900&htmlurl={url}");
    const url = buildTrackedUrl({ affiliateUrl: null, productUrl: "https://luxbaby.dk/produkt/x?farve=grå", deeplinkTemplate: t, subIdParam: "uid", subId: "v7" })!;
    const u = new URL(url);
    expect(u.searchParams.get("partnerid")).toBe("52168");
    expect(u.searchParams.get("bannerid")).toBe("106900");
    expect(u.searchParams.get("htmlurl")).toBe("https://luxbaby.dk/produkt/x?farve=grå");
    expect(u.searchParams.get("uid")).toBe("v7");
    expect(deeplinkTemplateFrom("https://www.partner-ads.com/dk/klikbanner.php?partnerid=52168")).toBeNull();
  });
});

import { cleanAffiliateLink, productAffiliateLink } from "@/lib/partnerads/links";

describe("Affiliate-link pr. produkt", () => {
  const T = "https://www.partner-ads.com/dk/klikbanner.php?partnerid=52168&bannerid=106900&htmlurl={url}";
  it("bygges automatisk ud fra kampagnens link og produktets adresse", () => {
    expect(productAffiliateLink({ product_url: "https://luxbaby.dk/products/x" }, T)).toBe(
      "https://www.partner-ads.com/dk/klikbanner.php?partnerid=52168&bannerid=106900&htmlurl=https%3A%2F%2Fluxbaby.dk%2Fproducts%2Fx",
    );
    expect(productAffiliateLink({ product_url: "https://luxbaby.dk/products/x" }, null)).toBeNull();
  });
  it("eget link vinder over det automatiske", () => {
    expect(productAffiliateLink({ manual_affiliate_url: "https://a.dk/x", product_url: "https://luxbaby.dk/p" }, T)).toBe("https://a.dk/x");
  });
  it("renser indtastede links (https, intet gammelt uid)", () => {
    expect(cleanAffiliateLink("www.partner-ads.com/dk/klikbanner.php?partnerid=1&bannerid=2&uid=v8")).toBe("https://www.partner-ads.com/dk/klikbanner.php?partnerid=1&bannerid=2");
    expect(cleanAffiliateLink("ikke et link")).toBeNull();
    expect(cleanAffiliateLink("")).toBeNull();
  });
});
