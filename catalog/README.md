# LibriVox search index

[Refresh LibriVox](https://github.com/StellarStoic/woopod/actions/workflows/librivox.yml) runs daily at 03:17 UTC. Use Run workflow on main to retry or select the full rebuild option. A delayed or missed run catches up from the last successful UTC checkpoint with one day of overlap. The first run of a new UTC month replaces the index to capture corrections and removals.

The [LibriVox API](https://librivox.org/api/info) supplies metadata only. Rows contain ID, title, author, language duration in seconds, genres, narrators and cover thumbnail URL. Android checks the compressed index on title or author searches when its local cache is older than a day. Chapters and previews still come from the provider.

Run `python3 scripts/librivox.py` locally for incremental updates or add `--full` for reconciliation. The script waits five seconds between 500-record pages and validates the replacement before writing. GitHub Actions commits only the index, requests a Pages build and checks the live file. If publishing fails after a commit, rerun the workflow. Check Actions after extended repository inactivity because GitHub may disable schedules.
