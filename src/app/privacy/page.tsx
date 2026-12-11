export default function Privacy() {
  return (
    <div style={{ maxWidth: 720, margin: "40px auto", padding: 16 }}>
      <h1>Privatlivspolitik</h1>
      <p>Denne applikation er et internt værktøj, der bruges af kontoejeren til at publicere egne videoer på egen TikTok-konto via TikToks officielle Content Posting API.</p>
      <p>Vi gemmer kun de OAuth-tokens, der er nødvendige for at publicere og hente statistik for den forbundne konto. Tokens krypteres og deles ikke med tredjeparter. Forbindelsen kan til enhver tid afbrydes, hvorefter tokens tilbagekaldes.</p>
      <p>Klik på affiliate-links registreres anonymt (hashet IP pr. dag) til statistik.</p>
      <p>Indholdet er AI-genereret og markeres som sådan. Opslag med affiliate-links markeres som reklame.</p>
    </div>
  );
}
