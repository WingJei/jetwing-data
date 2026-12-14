# jetwing-data

Public data for the JetWing app. No personal data, no app code.

**[erp-rates.json](https://wingjei.github.io/jetwing-data/erp-rates.json)**: Singapore ERP base
rates and gantry positions, rebuilt every Monday 2am SGT by a GitHub Action and published on
GitHub Pages. The app downloads this one small file; nothing is sent back.

- Source: LTA DataMall static datasets (LTA removed its ERP Rates API on 30 Sep 2024):
  "ERP Rates.zip" (base rate report PDF, cars; other vehicles via its factors, e.g. motorcycles
  x0.5) and "ERPGantry_<month>.zip" (gantry map, SVY21 grid converted to GPS). Public downloads;
  no API key is used.
- ERP amounts are estimates for reminders. The actual charge is the one deducted by your OBU.
- Gantries LTA's map file has no position for are listed in `missingLocations`.
- Contains information from ERP Rates and ERP Gantry from LTA DataMall, made available under the
  terms of the Singapore Open Data Licence version 1.0.

**[carpark-rates.json](https://wingjei.github.io/jetwing-data/carpark-rates.json)**: HDB car parks
that sell short-term parking (position, Central Area, night parking, Sunday free parking, coupon)
plus HDB's published short-term rates, used for parking-fee estimates after auto trips. Source:
data.gov.sg "HDB Carpark Information" (public API, no key). Contains information from HDB Carpark
Information from data.gov.sg, made available under the terms of the Singapore Open Data Licence
version 1.0. Estimates only. If data.gov.sg is down, last week's file is kept.

It also lists malls, hotels, attractions and URA off-street car parks (`malls`) from data.gov.sg
"Carpark Rates": the published rate text and, where it can be read, the rates as time windows the
app can price (`mallRates.mjs`). Their positions come from `mall-places.json`, looked up once with
OpenStreetMap's Nominatim (`node geocode-malls.mjs`; only new names are looked up). Car park
positions © OpenStreetMap contributors (ODbL). If "Carpark Rates" can't be read, the HDB part
still goes out.

Both files carry `holidays` (Singapore public holidays, from the Ministry of Manpower list on
data.gov.sg, Singapore Open Data Licence v1.0): no ERP charging and Sunday-style free parking on
those days. Left out for a week if the list can't be read.

**[petrol-deals.json](https://wingjei.github.io/jetwing-data/petrol-deals.json)**: the Discount
guide on the app's Fuel up page: ways to pay less at each Singapore station (member cards, bank
cards) and tips for Malaysia. Written and checked by hand from the stations' and banks' public
pages and comparison sites; `checked` is the date of the last check. A guide only: deals change and
most need a minimum card spend. Text only, no logos. A copy ships in the app (`src/logic/petrolDeals.ts`
imports this file), and the app uses whichever is newer.

Files: `holidays.mjs` (public holidays), `build-carpark-rates.mjs` + `carparks.mjs` (HDB car parks) + `mallRates.mjs` / `mall-places.json` (malls), `build-erp-rates.mjs` (downloads and writes `site/`), `pdfRates.mjs` (reads the rate
tables by position), `pdfItems.mjs` (PDF text with positions, via pdfjs-dist), `geo.mjs` (zip,
shapefile, SVY21 to GPS). Tests: `npm test` (uses a saved LTA report in `fixtures/`).

The source of truth for these files is `scripts/erp-rates/` in the JetWing app repo.

**Road maps** (release [`roads`](https://github.com/WingJei/jetwing-data/releases/tag/roads)): one road
map pack per country (big countries by state or province) so the app can match trip routes to the
roads on the phone, plus `index.json`, the list the app reads. Rebuilt on the 1st of every month by
`.github/workflows/road-packs.yml` from [Geofabrik](https://download.geofabrik.de/)'s OpenStreetMap
extracts (`roads/plan_packs.py` picks the packs, `roads/build_pack.py` builds one, `roads/build_shard.py`
runs a group, `roads/write_catalogue.py` writes the list). Kept on a release, not Pages, because the
packs are large. Map data © OpenStreetMap contributors, ODbL. Nothing is sent back: the app only
downloads the packs it needs.

## JetWing web preview

`preview/` holds a browser version of the JetWing app with sample data, for testers to try the
screens: https://wingjei.github.io/jetwing-data/preview/ . It's built in the app repository with
`node scripts/web-demo/build.mjs <folder> /jetwing-data/preview` and copied here; the workflow
publishes it next to the rate files.
