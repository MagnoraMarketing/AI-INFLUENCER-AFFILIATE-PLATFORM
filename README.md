# AI Influencer Affiliate Platform (DK)

Automatiseret platform, der driver én dansk virtuel influencer: finder profitable produkter fra **godkendte Partner-Ads-programmer**, skriver danske TikTok-manuskripter, genererer video med **fal.ai – kun på verificerede gratis credits**, publicerer via **TikToks officielle Content Posting API** og måler klik, salg og kommission.

**Kun cloud.** Vercel er central jobmotor (Functions + Cron), Neon Postgres er database og jobkø. Ingen Supabase, RunPod, n8n, Docker, lokal GPU eller separat worker.

## Arkitektur

| Funktion | Teknologi |
|---|---|
| Frontend / dashboard | Next.js 16 (App Router), TypeScript |
| Backend, jobstyring | Vercel Functions (`/api/cron/*`, server actions, webhooks) |
| Planlægning | Vercel Cron (`vercel.json`) |
| Database + jobkø | Neon Postgres via Vercel Marketplace (`DATABASE_URL`) |
| Video | fal.ai queue API + webhooks |
| Voiceover | ElevenLabs – kun gratis-tier |
| Medier | Cloudflare R2 (valgfri, S3-kompatibel) |
| Affiliate | Partner-Ads XML (programmer, klik, saldo, produktfeeds) + CSV-import af salg |
| Publicering | TikTok Login Kit + Content Posting API (Direct Post) |

```
Vercel Cron ─► /api/cron/{daily|publish|analytics}
                 │  enqueue (idempotente nøgler pr. dag/time)
                 ▼
            jobs-tabel (Postgres) ──claim: FOR UPDATE SKIP LOCKED + lease──► handlers
                 │
  partnerads.import_feeds → products.rank → content.plan → content.script → content.voice
                 → video.generate ─[Free Usage Protection]─► fal.ai queue (asynkron)
                                                               │ webhook (HMAC + engangstoken)
                 ◄── video.finalize ◄── /api/webhooks/fal ◄────┘  (+ video.poll som fallback)
                 → video.compose → publishing_jobs (WAITING_FOR_APPROVAL)
                 → [manuel godkendelse] → tiktok.publish_due → tiktok.check_status (kun PUBLISH_COMPLETE = publiceret)
```

Vercel holder aldrig en proces åben, mens fal.ai genererer: indsendelse returnerer straks, og resultatet hentes ved webhook eller periodisk statuskontrol.

### Jobmotor
- **Locking:** atomisk `UPDATE … WHERE id = (SELECT … FOR UPDATE SKIP LOCKED)` med lease (`locked_until`).
- **Idempotency:** unik `idempotency_key` pr. job, unik `idempotency_key` pr. generering og et partielt unikt indeks, der kun tillader én aktiv generering pr. projekt og endpoint.
- **Retry:** eksponentiel backoff, `max_attempts`, derefter `FAILED`.
- **Timeout:** udløbne leases genoprettes (`recoverStale`); fal-genereringer over 2 timer fejles.
- **Statusser:** `PENDING, PROCESSING, COMPLETED, FAILED, WAITING_FOR_FREE_GENERATION, BLOCKED, WAITING_FOR_APPROVAL`.
- Alle jobs har ID, status, oprettet/start/slut, fejl, forsøg samt relateret produkt, video og endpoint. Alt vises under **System Logs**.

### Free Usage Protection Engine (`src/lib/fal/guard.ts`)
fal.ai's billing-API returnerer **én samlet saldo** og skelner ikke mellem gratis og købte credits. En generering tillades derfor kun, når **alle** betingelser er opfyldt:

1. Endpointet er på allowlisten og aktiveret.
2. Prisen er hentet live inden for 24 timer, i USD og med en kendt enhed. Ellers afvises den som ukendt pris.
3. Saldoen kan læses. Det kræver en ADMIN-scoped nøgle i `FAL_ADMIN_KEY`, som kun bruges til GET.
4. Du har registreret dine gratis credits i dashboardet.
5. **API-saldo ≤ resterende gratis credits.** Er saldoen højere, kan der være købte credits på kontoen, og så blokeres alt.
6. Den estimerede pris dækkes fuldt af de resterende gratis credits.
7. Du har bekræftet, at auto top-up er slået fra.
8. Generering er slået til, nødstop er fra, og dagens loft er ikke nået.

Ellers bliver resultatet `BLOCKED – FREE ACCESS NOT VERIFIED`, og projektet gemmes som `WAITING_FOR_FREE_GENERATION`. Systemet kalder aldrig betalings- eller top-up-endpoints, og fal-klienten har en URL-allowlist. Budgetspærren for betalt forbrug er låst til 0 og kan ikke hæves fra UI'et. Alle forsøg logges i `fal_usage_logs`.

## Opsætning (Vercel)

1. **Database:** Vercel → projekt → *Storage* → *Create Database* → **Neon** → plan **Free** → *Connect Project*. Det sætter `DATABASE_URL`.
2. **Miljøvariabler** (Project → Settings → Environment Variables). Se `.env.example`:
   - `ADMIN_PASSWORD`, `APP_SECRET` (32+ tegn), `CRON_SECRET`, `APP_URL`
   - `FAL_KEY` og eventuelt `FAL_ADMIN_KEY` (ADMIN-scope, kun til saldo)
   - `PARTNERADS_KEY`
   - `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`
   - Valgfrit: `R2_*`, `ELEVENLABS_API_KEY`
3. **Deploy.** `vercel-build` kører migreringerne automatisk. De kan også køres via System → *Kør migreringer*.
4. **Partner-Ads:** Indtast dit Partner-ID og/eller feed-URL pr. program under *Partner-Ads Integration*. De 11 godkendte programmer er forudindlæst med dine satser, låst mod overskrivning. Lead-programmerne oprettes som serviceprodukter.
5. **TikTok:** Opret en app på developers.tiktok.com med *Login Kit* og *Content Posting API* (Direct Post). Sæt redirect-URI til `APP_URL/api/tiktok/callback` og scopes til `user.info.basic, video.publish, video.upload, video.list`. Forbind kontoen under *TikTok Integration*. Uauditerede apps kan kun publicere `SELF_ONLY`.
6. **AI-influencer:** Tilføj et primært referencebillede under *AI Influencer*. Image-to-video bruger det som fast ansigt.
7. **fal.ai:** Under *fal.ai Settings* henter du priser og aktiverer de ønskede endpoints. Under *Free Usage Protection* registrerer du dine gratis credits og bekræfter, at auto top-up er slået fra.

## Cron (UTC)
| Sti | Tid | Formål |
|---|---|---|
| `/api/cron/daily` | 05:00 | programsync, feeds, rangering, fal-pristjek og adgangstjek, planlægning, manuskripter, voiceover, generering, klik- og salgsimport |
| `/api/cron/publish?slot=a..d` | 07, 08, 15, 16 | publicerer godkendte opslag, der er forfaldne (09:00/17:00 dansk tid, sommer- og vintertid), samt statuskontrol |
| `/api/cron/analytics` | 21:30 | TikTok-metrics, klik og genrangering |

Hobby-planen tillader ét kald pr. døgn pr. cron-job, så der bruges seks separate jobs.

## Udvikling
```bash
npm install
npm test        # vitest + PGlite (rigtig Postgres in-process)
npm run build
```

Se `docs/SERVICES.md` for undersøgelse af tjenester, priser og status.

## Acceptkriterier
Se `docs/ACCEPTANCE.md`.
