# Tjenester – undersøgelse, pris og status (pr. 11-12-2026)

| Tjeneste | Gratis mulighed | Status i systemet | Verificeret |
|---|---|---|---|
| **Vercel** (Hobby) | Gratis: Functions, Cron (1×/døgn pr. job) | Central platform | Projekt `ai-influencer-affiliate-platform` findes |
| **Neon Postgres** | Free-plan via Vercel Marketplace | Database og jobkø | Skal tilføjes af dig (Storage → Neon → Free) |
| **Hugging Face ZeroGPU** | Gratis konto: daglig GPU-kvote (ca. 3,5–5 min.). Uden betalingsmetode kan der ikke opkræves noget | **Bruges** til Wan 2.2 video, Chatterbox dansk stemme og FLUX billede |
| **Google / Azure TTS** | Gratis kvoter, men kræver en betalingskonto | **Kræver godkendelse**, ikke integreret | – |
| **TikTok Content Posting API** | Gratis | Integreret (OAuth, Direct Post, status, metrics) | Kræver app og audit for offentlige opslag |
| **Partner-Ads** | Gratis | Programmer, klik (`uid`), saldo, feeds og CSV | `programmer_xml.php`, `klikoversigt_xml.php` og `saldo_xml.php` verificeret med din nøgle. Rate-limit håndteres |

## fal.ai (fravalgt)
fal.ai har ingen gratis kvote (billigste video ca. 0,02 USD/sek.), så det er fjernet helt.

## Kendte begrænsninger
- **Undertekster** genereres som SRT og gemmes. De brændes nu ind i videoen med ffmpeg i Vercel-funktionen. Voiceover lægges på via fal ffmpeg-endpointet, under samme gratis-vagt.
- **Partner-Ads salgsspecifikation:** XML-endpointet for salg er ikke offentligt dokumenteret. Salg importeres via CSV eller en rapport-URL, du selv indsætter. Klik-oversigten viser kun salg som ja/nej, så kommission opfindes aldrig.
- **Produktfeeds** kræver dit Partner-ID eller feed-URL'er fra Partner-Ads-panelet.
- **TikTok** udstiller ikke profilbesøg i API'et. Planlagt publicering sker via Vercel Cron, da API'et ikke har et schedule-felt.
- Vercel Hobby-cron kan affyre op til 59 minutter inden for den planlagte time.
