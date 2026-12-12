import type { ReactNode } from "react";
import { Nav } from "@/components/Nav";
import { dbReady, row } from "@/lib/safe";
import { configStatus } from "@/lib/env";

export const dynamic = "force-dynamic";
// AI-generering og videosamling kan tage op til et par minutter.
export const maxDuration = 300;

export default async function DashLayout({ children }: { children: ReactNode }) {
  const db = await dbReady();
  const stop = db.ok ? await row<{ value: boolean }>("SELECT value FROM system_settings WHERE key='emergency_stop'") : null;
  const cfg = configStatus();
  return (
    <div className="shell">
      <aside className="side">
        <a href="/" className="brand">
          <img src="/avatars/kelly.jpg" alt="Kelly" />
          <span>
            Kelly
            <small>AI-influencer · DK</small>
          </span>
        </a>
        <Nav />
      </aside>
      <main className="main">
        {!cfg.database ? (
          <div className="alert a-bad">
            <b>Database mangler.</b> Tilføj Neon via Vercel → Storage → Create Database → Neon (Free), og forbind projektet. Så sættes DATABASE_URL automatisk.
          </div>
        ) : !db.ok ? (
          <div className="alert a-warn">
            <b>Databasen er ikke migreret.</b> Gå til <a href="/system">System</a> og klik “Kør migreringer” (sker også automatisk ved næste deploy).
          </div>
        ) : null}
        {stop?.value === true ? <div className="alert a-bad"><b>NØDSTOP ER AKTIVT</b> – ingen generering eller publicering kører.</div> : null}
        {children}
      </main>
    </div>
  );
}
