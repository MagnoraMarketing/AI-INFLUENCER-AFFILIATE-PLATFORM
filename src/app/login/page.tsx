export const dynamic = "force-dynamic";

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <div style={{ maxWidth: 360, margin: "12vh auto", padding: 16 }}>
      <div className="card">
        <h1>Log ind</h1>
        <p className="sub">AI Influencer Affiliate Platform</p>
        {error === "config" ? <div className="alert a-bad">ADMIN_PASSWORD og APP_SECRET skal sættes i Vercel.</div> : null}
        {error === "1" ? <div className="alert a-bad">Forkert adgangskode.</div> : null}
        <form action="/api/auth/login" method="post">
          <label htmlFor="pw">Adgangskode</label>
          <input id="pw" name="password" type="password" autoComplete="current-password" required autoFocus />
          <div style={{ marginTop: 12 }}>
            <button className="primary" type="submit">Log ind</button>
          </div>
        </form>
      </div>
    </div>
  );
}
