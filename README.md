<<<<<<< HEAD
# EduCore

Bulgarian education directory built with Next.js and SQLite.

## Run locally

```bash
npm install
npm run import:registry
npm run import:schools
npm run scrape:institutions
npm run dev
```

`npm run import:registry` imports active higher-education institution records from the [NACID register](https://rvu.nacid.bg/) and adds or updates the MG “Baba Tonka” entry with its verified [official website](https://mg-babatonka.bg/). It is safe to rerun and records provenance for each imported entry.

`npm run import:schools` imports school names and available location/contact/website metadata from the public [Uchilishtata.bg education directory](https://www.uchilishtata.bg/). It records the directory profile as unverified provenance and is safe to rerun. This third-party directory currently lists 1,658 schools and may be incomplete or out of date; the Ministry register's search API is not accessible to this importer. School oblasts are matched with GeoNames settlement data (CC BY 4.0); unmatched locations are placed in “Област неуточнена”. The importer does not invent website URLs.

The official school source is the Ministry of Education's [Registry of Institutions](https://ri.mon.bg/home). Its public frontend discovers records through `https://ri-api.mon.bg/data/get/public-register`; both endpoints currently challenge automated access with Cloudflare. EduCore does not bypass that protection or claim third-party directory records as official. The `Uchilishtata.bg` records remain explicitly marked as unverified fallback provenance until an official record can be matched by registry identifier or other official evidence.

`npm run scrape:institutions` performs a bounded crawl of each institution’s official website, honors `robots.txt`, and saves published news, contact metadata, and official information. Institution pages show AI-written summaries and text-only records instead of direct website links. Extracted public page text is sent to the no-key Pollinations Classic Text API during scraping. Its free tier is best-effort, limited to one request per IP every 45 seconds and 100 replies per day; unchanged content is cached. A first scrape of many institutions can therefore take a long time, and summaries may be delayed when the service is unavailable or its quota is exhausted. Failed requests are logged without deleting previously saved information. Retry only institutions whose latest scrape failed with `npm run scrape:institutions -- --retry-failed`.
=======
# educore
>>>>>>> 2342d824b9625a80a8478c24855c48d3e5c94875
