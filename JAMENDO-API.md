# Jamendo search for Woopod

The Android app sends metadata requests to the existing Cloudflare Worker on woopod.com. This integration is separate from the LibriVox catalog. No GitHub Actions job, VPS service, audio proxy or offline archive is needed.

## Deployment for Glavca

1. Fetch main in StellarStoic/woopod and confirm server/api.mjs contains jamendoTracks. Run `node --test tests/*.test.mjs` and `node tests/jamendo.test.mjs`.
2. Confirm the operator has configured **JAMENDO_CLIENT_ID** as an encrypted secret on **woopod-share**. Only the registered application’s client ID is needed. Never print its value, log upstream URLs, commit credentials or request a client secret. The public sample ID is suspended.
3. Rebuild from server/route.mjs using the existing woopod_bundle_worker.py deployment recipe. Preserve per-request bindings, existing secrets and routes. The existing woopod.com/api/* route covers the new endpoint. No DNS changes. Check that the bundle resolves rateLimit from server/podcastindex.mjs.
4. After the operator confirms the application’s [API terms](https://devportal.jamendo.com/api_terms_of_use), deploy and verify both requests below. Test the metadata only. Do not fetch any audio.
5. Check GET with an empty query returns 400 and POST returns 405. Confirm the existing Podcast Index and LibriVox endpoints still work. Report the deployed revision, statuses, result counts and one track page URL. Do not include credentials. If necessary roll back to the prior Worker version.

```sh
curl -fsS 'https://woopod.com/api/v1/jamendo/tracks?q=jazz&offset=0' | jq -e '(.tracks | length) > 0 and (.tracks[0].url | startswith("https://www.jamendo.com/track/"))'
curl -fsS 'https://woopod.com/api/v1/jamendo/tracks?view=week&offset=0' | jq -e '(.tracks | length) > 0'
```

## Contract

GET accepts a search term of 2–120 characters or view=week. Offset defaults to 0 and is bounded to 10000. Each page contains up to 25 tracks with id, title, artist, image, seconds and canonical url. The next offset is null on the last page. Artist and provider attribution stay visible. Do not cache responses.

Missing configuration returns 503, rejected or malformed upstream responses return 502 and throttling returns 429. No upstream diagnostics are forwarded. The Worker uses the [Jamendo tracks API](https://developer.jamendo.com/v3.0/tracks) for singles and album tracks.
