import "./globals.css";
import type { ReactNode } from "react";

export const metadata = { title: "AI Influencer Affiliate Platform", robots: { index: false, follow: false } };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="da">
      <body>{children}</body>
    </html>
  );
}
