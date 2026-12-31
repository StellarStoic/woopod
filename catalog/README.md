# LibriVox search index

[Refresh LibriVox](https://github.com/StellarStoic/woopod/actions/workflows/librivox.yml) runs daily at 03:17 UTC. Use Run workflow on main to retry or select the full rebuild option. A delayed or missed run catches up from the last successful UTC checkpoint with one day of overlap. The first run of a new UTC month replaces the index to capture corrections and removals.

The [LibriVox API](https://librivox.org/api/info) supplies metadata only. Rows contain ID, title, author, language duration in seconds, genres, narrators and cover thumbnail URL. Android checks the compressed index on title or author searches when its local cache is older than a day. Chapters and previews still come from the provider.

Run `python3 scripts/librivox.py` locally for incremental updates or add `--full` for reconciliation. The script waits five seconds between 500-record pages and validates the replacement before writing. GitHub Actions commits only the index, requests a Pages build and checks the live file. If publishing fails after a commit, rerun the workflow. Check Actions after extended repository inactivity because GitHub may disable schedules.

## Podcasting 2.0 Music

The daily music.yml workflow rotates through 240 candidate feeds from Podcast Index's valueEnabledFeeds.csv. Up to 48 of the 240 daily checks rotate through independent HTTPS XML feeds on the publishers listed in scripts/music.py. The remaining checks rotate through Wavlake and RSS Blue. Each feed must declare the music medium. The catalogue grows incrementally. The cursor advances through the feed list and unavailable feeds retain their last valid metadata. The public v4vmusic.json order applies only to matching tracks. No audio, lyrics or payment addresses are mirrored. The app reads payment details from publisher RSS at review time.
