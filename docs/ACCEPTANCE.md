# Acceptkriterier – status

| # | Kriterie | Status | Bevis |
|---|---|---|---|
| 1 | Ingen Supabase-integration | ✅ | Intet i `package.json` eller koden |
| 2 | Ingen RunPod-integration | ✅ | Intet i koden |
| 3 | Vercel er central jobmotor | ✅ | `vercel.json` crons, `src/lib/jobs/*`, `src/app/api/cron` |
| 4 | Databaseforbindelse virker | ⏳ | Kode og migreringer testet mod Postgres (PGlite). Kræver at Neon tilføjes i Vercel |
| 5 | Vercel Cron virker | ✅/⏳ | Ruter, CRON_SECRET-auth og idempotente tasks testet. Aktiveres ved deploy til produktion |
| 6 | Videogenerator integreret | ✅ | fal.ai erstattet af gratis Hugging Face ZeroGPU (Wan 2.2), testet live |
| 7 | Betalte genereringer teknisk blokeret | ✅ | `evaluateGuard` + 9 unit-tests + end-to-end-test |
| 8 | Ingen automatisk top-up | ✅ | Kun HF-konti uden betalingsmetode tillades; ingen betalings-API kaldes |
| 9 | Partner-Ads-produkter kan importeres | ✅ | Feed-parser (DK/EN-tags), dubletbeskyttelse, kun godkendte programmer (testet) |
| 10 | Produkter kan rangeres | ✅ | `rankProduct` (faktisk vs. estimat) + `rankAllProducts` (testet) |
| 11 | Danske manuskripter | ✅ | `generateScript` (hook, krop, CTA, SRT, videoprompt, disclosure) |
| 12 | Videoprojekter gemmes | ✅ | `video_projects`, `video_scripts`, `video_assets` (testet) |
| 13 | Gratis generering kan startes hvis tilgængelig | ✅ | `startGeneration` → Hugging Face ZeroGPU, når gratis-vagten tillader |
| 14 | TikTok via officiel API | ✅ | OAuth, creator_info, Direct Post FILE_UPLOAD, status, `is_aigc`, branded content |
| 15 | Analytics med tilgængelige data | ✅ | TikTok-metrics, klik (egen redirect + Partner-Ads uid), salg og kommission (CSV/XML) |
