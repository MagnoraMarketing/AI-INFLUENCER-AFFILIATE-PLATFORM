"use client";
import { usePathname } from "next/navigation";

// Enkel menu: det man bruger dagligt øverst, opsætning og drift nederst.
const SECTIONS: [string, [string, string][]][] = [
  ["Dagligt", [["/", "Overblik"], ["/library", "Mine videoer"], ["/calendar", "Udgivelsesplan"]]],
  ["Produkter", [["/products", "Produkter"], ["/rankings", "Bedste produkter"]]],
  ["Resultater", [["/revenue", "Indtjening"], ["/analytics", "TikTok-statistik"]]],
  ["Opsætning", [["/influencer", "Kelly (influencer)"], ["/partner-ads", "Kampagner (Partner-Ads)"], ["/ai", "Video & AI"], ["/tiktok", "TikTok-konto"]]],
  ["Drift", [["/costs", "Omkostninger"], ["/system", "System & logs"]]],
];

export function Nav() {
  const path = usePathname() || "/";
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  return (
    <nav className="nav">
      <a href="/studio" className={`cta${active("/studio") ? " on" : ""}`}>+ Lav salgsvideo</a>
      {SECTIONS.map(([sec, links]) => (
        <div key={sec}>
          <div className="sec">{sec}</div>
          {links.map(([href, label]) => (
            <a key={href} href={href} className={active(href) ? "on" : undefined}>
              {label}
            </a>
          ))}
        </div>
      ))}
      <form action="/api/auth/logout" method="post" style={{ padding: "16px 10px" }}>
        <button type="submit" className="ghost">Log ud</button>
      </form>
    </nav>
  );
}
