# Jamendo search for Woopod

The Android app sends metadata requests to the existing Cloudflare Worker on woopod.com. This integration is separate from the LibriVox catalog. No GitHub Actions job, VPS service, audio proxy or offline archive is needed.

The metadata route went live on 2026-12-31 from commit `4e41b87`. Track pages open on Jamendo.

## Deployment for Glavca

1. Fetch main in StellarStoic/woopod and confirm server/api.mjs contains jamendoTracks. Run `node --test tests/*.test.mjs` and `node tests/jamendo.test.mjs`.
2. Confirm the operator has configured **JAMENDO_CLIENT_ID** as an encrypted secret on **woopod-share**. Only the registered application’s client ID is needed. Never print its value, log upstream URLs, commit credentials or request a client secret. The public sample ID is suspended.
3. Rebuild from server/route.mjs using the existing woopod_bundle_worker.py deployment recipe. Keep `fetch_redirect_error` in the upload metadata’s `compatibility_flags` array alongside existing flags. With `compatibility_date` set to `2024-11-01`, omitting it makes `redirect: "error"` throw before contacting Jamendo and the endpoint returns 502. See [Cloudflare compatibility flags](https://developers.cloudflare.com/workers/configuration/compatibility-flags/). Preserve per-request bindings, existing secrets and routes. The existing woopod.com/api/* route covers the new endpoint. No DNS changes. Check that the bundle resolves rateLimit from server/podcastindex.mjs.
4. After the operator confirms the application’s [API terms](https://devportal.jamendo.com/api_terms_of_use), deploy and verify both requests below. Verify the metadata only. Do not fetch any audio. The previously deployed metadata contract does not include the new stream and license fields.
5. Check GET with an empty query returns 400 and POST returns 405. Confirm the existing Podcast Index and LibriVox endpoints still work. Verify that the jazz and weekly samples include artwork when provided, including album_image as a fallback. Report the deployed revision, statuses, result counts, artwork counts, counts of tracks with both stream and license, and one track page URL. Do not paste raw media URLs. If all rows lack streams, report just the upstream audio hostname, query parameter names (no values), and license path pattern. Never return or log provider pagination links, which include the client ID. Do not include credentials. If necessary roll back to the prior Worker version.

```sh
curl -fsS -A 'Woopod/1.2 (+https://woopod.com)' -H 'Accept: application/json' 'https://woopod.com/api/v1/jamendo/tracks?q=jazz&offset=0' | jq -e '(.tracks | length) > 0 and (.tracks[0].url | startswith("https://www.jamendo.com/track/"))'
curl -fsS -A 'Woopod/1.2 (+https://woopod.com)' -H 'Accept: application/json' 'https://woopod.com/api/v1/jamendo/tracks?view=week&offset=0' | jq -e '(.tracks | length) > 0'
```

Check playback eligibility without requesting any audio. The installed Android player needs at least one result with both fields to show Play.

```sh
for q in 'q=jazz' 'view=week'; do
  curl -fsS -A 'Woopod/1.2 (+https://woopod.com)' -H 'Accept: application/json' "https://woopod.com/api/v1/jamendo/tracks?$q&offset=0" |
    jq -e '[.tracks[] | select(.stream and .license)] | length | select(. > 0)'
done
```

## Contract

GET accepts a search term of 2–120 characters or view=week. Offset defaults to 0 and is bounded to 10000. Each page contains up to 25 tracks with id, title, artist, image, seconds and canonical url. Rows eligible for in-app listening also carry stream and license. These are the provider's HTTPS streaming URL for the same track and its Creative Commons license link. They are omitted if either fails validation. Never substitute the download field, synthesize a CDN link, or return the upstream pagination URL. The next offset is null on the last page. Artist and provider attribution stay visible. Do not cache responses.

Missing configuration returns 503, rejected or malformed upstream responses return 502 and throttling returns 429. No upstream diagnostics are forwarded. The Worker uses the [Jamendo tracks API](https://developer.jamendo.com/v3.0/tracks) for singles and album tracks.

## Track details and artist lookup

Deploy the updated server/api.mjs in the same Worker with the same bindings and compatibility flags. Both endpoints remain under the existing /api/* route. Run the tests and playback eligibility checks above before reporting success.

- Tracks now request the provider’s licenses expansion and expose artistId, album, released and a deduplicated licenses array when available. Preserve stream and license for older clients. Verify tracks still return both on jazz and weekly requests.
- GET /api/v1/jamendo/artist?id=… requests one [artist](https://developer.jamendo.com/v3.0/artists) by numeric ID. It returns id and website. A blank website is valid. The Worker never visits artist websites. No new credentials are required.
- Check that the artist route returns the matching ID for an artist from live search, rejects invalid IDs with 400 and handles a missing artist with 404. Report counts and statuses only. Do not fetch music, print credentials or log upstream URLs.

```sh
base=https://woopod.com/api/v1/jamendo
artist=$(curl -fsS -A 'Woopod/1.2 (+https://woopod.com)' "$base/tracks?q=jazz" | jq -er '[.tracks[].artistId | select(. != null)][0]')
curl -fsS -A 'Woopod/1.2 (+https://woopod.com)' "$base/artist?id=$artist" | jq -e --arg id "$artist" '.id == $id and (.website | type == "string")'
```

## Music favourites

Deploy server/api.mjs with the existing Worker settings. Verify GET /api/v1/jamendo/tracks?ids=425154,1593988 returns 200 with only requested tracks and next set to null. The app batches up to 25 numeric IDs per request and handles missing tracks. No new secrets or routes are needed.
