# AI Influencer Affiliate Platform (DK)

Automatiseret platform, der driver én dansk virtuel influencer: finder profitable produkter fra **godkendte Partner-Ads-programmer**, skriver danske TikTok-manuskripter, genererer video **gratis med Wan 2.2 på Hugging Face ZeroGPU** (0 kr. – ingen betalingsmetode), publicerer via **TikToks officielle Content Posting API** og måler klik, salg og kommission.

**Kun cloud.** Vercel er central jobmotor (Functions + Cron), Neon Postgres er database og jobkø. Ingen Supabase, RunPod, n8n, Docker, lokal GPU eller separat worker.

## Arkitektur

| Funktion | Teknologi |
|---|---|
| Frontend / dashboard | Next.js 16 (App Router), TypeScript |
| Backend, jobstyring | Vercel Functions (`/api/cron/*`, server actions, webhooks) |
| Planlægning | Vercel Cron (`vercel.json`) |
| Database + jobkø | Neon Postgres via Vercel Marketplace (`DATABASE_URL`) |
| Video | Wan 2.2 image-to-video via Hugging Face ZeroGPU (gratis) |
| Voiceover | Chatterbox Multilingual (dansk) via Hugging Face ZeroGPU (gratis) |
| Billede af influencer | FLUX.1-dev via Hugging Face ZeroGPU (gratis) |
| Samling | ffmpeg i Vercel Function: 1080×1920, 30 fps, H.264, indbrændte undertekster + AI/annonce-mærkning |
| Medier | Neon Postgres (chunks), signerede URL'er, slettes 7 dage efter publicering |
| Affiliate | Partner-Ads XML (programmer, klik, saldo, produktfeeds) + CSV-import af salg |
| Publicering | TikTok Login Kit + Content Posting API (Direct Post) |

```
Vercel Cron ─► /api/cron/{daily|publish|analytics}
                 │  enqueue (idempotente nøgler pr. dag/time)
                 ▼
            jobs-tabel (Postgres) ──claim: FOR UPDATE SKIP LOCKED + lease──► handlers
                 │
  partnerads.import_feeds → products.rank → content.plan → content.script → content.voice
                 → video.generate ─[Gratis-vagt]─► Hugging Face ZeroGPU (Wan 2.2)
                 → video.compose → publishing_jobs (WAITING_FOR_APPROVAL)
                 → [manuel godkendelse] → tiktok.publish_due → tiktok.check_status (kun PUBLISH_COMPLETE = publiceret)
```

Hvert trin er et selvstændigt job under 300 sek. (Vercel fluid compute). Er dagens gratis GPU-kvote brugt, parkeres jobbet som `WAITING_FOR_FREE_GENERATION` og genoptages automatisk af `hf.resume` næste dag.

### Jobmotor
- **Locking:** atomisk `UPDATE … WHERE id = (SELECT … FOR UPDATE SKIP LOCKED)` med lease (`locked_until`).
- **Idempotency:** unik `idempotency_key` pr. job, unik `idempotency_key` pr. generering og et partielt unikt indeks, der kun tillader én aktiv generering pr. projekt og endpoint.
- **Retry:** eksponentiel backoff, `max_attempts`, derefter `FAILED`.
- **Timeout:** udløbne leases genoprettes (`recoverStale`); hængende genereringer over 10 min. fejles.
- **Statusser:** `PENDING, PROCESSING, COMPLETED, FAILED, WAITING_FOR_FREE_GENERATION, BLOCKED, WAITING_FOR_APPROVAL`.
- Alle jobs har ID, status, oprettet/start/slut, fejl, forsøg samt relateret produkt, video og endpoint. Alt vises under **System Logs**.

### Gratis-vagt (`src/lib/hf/guard.ts`)
Før hvert GPU-kald tjekkes (og logges i `generation_logs`):
1. Betalt budget er 0 (låst).
2. Nødstop er fra.
3. Hugging Face er forbundet, og kontoen er verificeret via `whoami`.
4. **Kontoen har ingen betalingsmetode** (`canPay=false`). Så kan Hugging Face ikke opkræve noget – ellers blokeres alt.
5. Dagens gratis kvote er ikke brugt, og det daglige loft (standard 10 kald) er ikke nået.

To videoer om dagen bruger ca. 4 GPU-kald (stemme + video pr. video), med to forskellige produkter – helst fra forskellige forhandlere.

## Opsætning (Vercel)

1. **Database:** Vercel → projekt → *Storage* → *Create Database* → **Neon** → plan **Free** → *Connect Project*. Det sætter `DATABASE_URL`.
2. **Miljøvariabler** (Project → Settings → Environment Variables). Se `.env.example`:
   - `ADMIN_PASSWORD`, `APP_SECRET` (32+ tegn), `CRON_SECRET`, `APP_URL`
   - Valgfrit `HF_TOKEN` (eller indsæt det under *Video & AI*)
   - `PARTNERADS_KEY`
   - `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`
3. **Deploy.** `vercel-build` kører migreringerne automatisk. De kan også køres via System → *Kør migreringer*.
4. **Partner-Ads:** Indsæt programmets affiliate-link (fra "Reklameudvalg / Affiliatelinks") og feed-URL (fra Værktøjer → Produktfeeds – kræver feedid) pr. program under *Partner-Ads Integration*. Dit Partner-ID læses automatisk fra linket. De 11 godkendte programmer er forudindlæst med dine satser, låst mod overskrivning. Lead-programmerne oprettes som serviceprodukter.
5. **TikTok:** Opret en app på developers.tiktok.com med *Login Kit* og *Content Posting API* (Direct Post). Sæt redirect-URI til `APP_URL/api/tiktok/callback` og scopes til `user.info.basic, video.publish, video.upload, video.list`. Forbind kontoen under *TikTok Integration*. Uauditerede apps kan kun publicere `SELF_ONLY`.
6. **Video & AI:** Opret en gratis Hugging Face-konto (uden kort), lav et *Read*-token og indsæt det. Klik *Lav billede gratis* og derefter *Lav testvideo nu*.

## Cron (UTC)
| Sti | Tid | Formål |
|---|---|---|
| `/api/cron/daily` | 05:00 | programsync, feeds, rangering, gratis-tjek, planlægning, manuskripter, voiceover, generering, klik- og salgsimport |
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
