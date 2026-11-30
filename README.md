# jetwing-data

Public data for the JetWing app. No personal data, no app code.

**erp-rates.json**: Singapore ERP rates, fetched weekly (Monday 2am SGT) from LTA DataMall by a
GitHub Action and published on GitHub Pages. The app downloads this one small file; nothing is
sent back.

- The LTA DataMall key is stored only as a GitHub Actions secret (`LTA_DATAMALL_KEY`). It is never
  in this repo, the app, or the published file.
- ERP amounts are estimates for reminders. The actual charge is the one deducted by your OBU.
- Contains information from ERP Rates from LTA DataMall, made available under the terms of the
  Singapore Open Data Licence version 1.0.

Files: `build-erp-rates.mjs` (fetch and write `site/`), `normalize.mjs` (tidying, tested by
`node --test normalize.test.mjs`), `.github/workflows/erp-rates.yml` (the weekly job).

The source of truth for these files is `scripts/erp-rates/` in the JetWing app repo.
