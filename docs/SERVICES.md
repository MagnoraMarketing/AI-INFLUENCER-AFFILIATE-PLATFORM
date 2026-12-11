# Tjenester – undersøgelse, pris og status (pr. 11-12-2026)

| Tjeneste | Gratis mulighed | Status i systemet | Verificeret |
|---|---|---|---|
| **Vercel** (Hobby) | Gratis: Functions, Cron (1×/døgn pr. job) | Central platform | Projekt `ai-influencer-affiliate-platform` findes |
| **Neon Postgres** | Free-plan via Vercel Marketplace | Database og jobkø | Skal tilføjes af dig (Storage → Neon → Free) |
| **fal.ai** | Ingen permanent gratis kvote. Kun kampagne-/velkomstcredits | Generering teknisk blokeret, indtil gratis adgang er verificeret | Pris-API virker med din nøgle. Saldo-API kræver ADMIN-nøgle (403 med nuværende nøgle) |
| **Cloudflare R2** | 10 GB og gratis egress, men kræver betalingskort på kontoen | **Kræver godkendelse**, valgfri. Uden R2 bruges fal-URL'er | – |
| **ElevenLabs** | Free-tier: 10.000 tegn/md. og ingen mulighed for at købe ekstra | Bruges kun hvis `tier=free` og kvoten rækker | Den forbundne konto er free-tier (kvoten næsten brugt i denne måned) |
| **Google / Azure TTS** | Gratis kvoter, men kræver en betalingskonto | **Kræver godkendelse**, ikke integreret | – |
| **TikTok Content Posting API** | Gratis | Integreret (OAuth, Direct Post, status, metrics) | Kræver app og audit for offentlige opslag |
| **Partner-Ads** | Gratis | Programmer, klik (`uid`), saldo, feeds og CSV | `programmer_xml.php`, `klikoversigt_xml.php` og `saldo_xml.php` verificeret med din nøgle. Rate-limit håndteres |

## fal.ai-priser (live fra `/v1/models/pricing`, 11-12-2026)
| Endpoint | Pris |
|---|---|
| fal-ai/kling-video/v2.1/standard/image-to-video | 0,056 USD/sek. (≈ 0,28 USD pr. 5 sek.) |
| fal-ai/minimax/hailuo-02/standard/image-to-video | 0,045 USD/sek. |
| fal-ai/ltxv-13b-098-distilled/image-to-video | 0,02 USD/sek. |
| fal-ai/wan/v2.2-a14b/image-to-video | 0,08 USD/sek. |
| fal-ai/flux-pulid | 0,0333 USD/MP |
| fal-ai/sync-lipsync/v2 | 3 USD/min. |
| fal-ai/ffmpeg-api/merge-audio-video | 0,0002 USD/sek. |
| fal-ai/bytedance/seedance/v1/lite/image-to-video | 1 USD / 1M tokens → **afvises** (enheden kan ikke estimeres sikkert) |

## Kendte begrænsninger
- **Undertekster** genereres som SRT og gemmes. De brændes ikke ind i videoen, fordi det ville kræve ffmpeg/compute. Voiceover lægges på via fal ffmpeg-endpointet, under samme gratis-vagt.
- **Partner-Ads salgsspecifikation:** XML-endpointet for salg er ikke offentligt dokumenteret. Salg importeres via CSV eller en rapport-URL, du selv indsætter. Klik-oversigten viser kun salg som ja/nej, så kommission opfindes aldrig.
- **Produktfeeds** kræver dit Partner-ID eller feed-URL'er fra Partner-Ads-panelet.
- **TikTok** udstiller ikke profilbesøg i API'et. Planlagt publicering sker via Vercel Cron, da API'et ikke har et schedule-felt.
- Vercel Hobby-cron kan affyre op til 59 minutter inden for den planlagte time.
