# LibriVox search index

Source [LibriVox API](https://librivox.org/api/info). The gzip JSON contains a UTC checkpoint and book rows in descending project ID order. Each row holds the ID, title, author, language and duration in seconds. No recordings are mirrored.

For daily updates run `python3 scripts/librivox.py` from the website checkout. Commit and deploy the changed index through the normal website process. The script uses the previous UTC checkpoint with one day of overlap and waits five seconds between 500-record pages. It replaces the output only on success. A full rebuild is only needed to pick up removed or corrected records.
