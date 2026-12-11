const SECTIONS: [string, [string, string][]][] = [
  ["Overblik", [["/", "Overview"], ["/influencer", "AI Influencer"]]],
  ["Produkter", [["/products", "Products"], ["/rankings", "Product Rankings"]]],
  ["Indhold", [["/studio", "Video Studio"], ["/library", "Video Library"], ["/calendar", "Publishing Calendar"]]],
  ["Resultater", [["/analytics", "TikTok Analytics"], ["/revenue", "Affiliate Revenue"]]],
  ["Integrationer", [["/partner-ads", "Partner-Ads Integration"], ["/tiktok", "TikTok Integration"], ["/fal", "fal.ai Settings"]]],
  ["Kontrol", [["/protection", "Free Usage Protection"], ["/costs", "Cost Management"], ["/system", "System Logs"]]],
];

export function Nav() {
  return (
    <nav className="nav">
      {SECTIONS.map(([sec, links]) => (
        <div key={sec}>
          <div className="sec">{sec}</div>
          {links.map(([href, label]) => (
            <a key={href} href={href}>
              {label}
            </a>
          ))}
        </div>
      ))}
      <form action="/api/auth/logout" method="post" style={{ padding: "16px 10px" }}>
        <button type="submit">Log ud</button>
      </form>
    </nav>
  );
}
