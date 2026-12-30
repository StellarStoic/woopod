"""Generate the shared LibriVox search index. Run daily for incremental updates."""
from pathlib import Path
import argparse
import gzip
import json
import time
import urllib.request
from urllib.parse import urlencode

OUTPUT = Path(__file__).resolve().parents[1] / "catalog/librivox.json.gz"


def compact(book):
    authors = [f"{a.get('first_name') or ''} {a.get('last_name') or ''}".strip()
               for a in book.get("authors") or []]
    return [int(book["id"]), book["title"], ", ".join(authors),
            book.get("language") or "", int(book.get("totaltimesecs") or 0)]


def fetch(since):
    offset = 0
    while True:
        params = dict(format="json", fields="id,title,authors,language,totaltimesecs",
                      limit=500, offset=offset)
        if since:
            params["since"] = since
        request = urllib.request.Request("https://librivox.org/api/feed/audiobooks/?" + urlencode(params, safe=","),
                                         headers={"User-Agent": "Woopod catalog (+https://woopod.com)"})
        with urllib.request.urlopen(request, timeout=90) as response:
            result = json.load(response)
        if result.get("error") == "Audiobooks could not be found":
            return
        yield from result["books"]
        if len(result["books"]) < 500:
            return
        offset += 500
        time.sleep(5)


def update(pages=None):
    today = int(time.time()) // 86400 * 86400
    previous = json.loads(gzip.decompress(OUTPUT.read_bytes())) if OUTPUT.exists() else {}
    rows = {b[0]: b for b in previous.get("books", [])}
    if pages:
        batch = []
        for offset in range(0, 100000, 500):
            page = json.loads((pages / f"{offset}.json").read_text())
            batch.extend(page)
            if len(page) < 500:
                break
    else:
        batch = fetch(max(0, previous.get("since", 0) - 86400))
    for book in batch:
        row = compact(book)
        rows[row[0]] = row
    if len(rows) < 20000:
        raise ValueError("Incomplete catalog")
    body = json.dumps(dict(since=today, books=sorted(rows.values(), reverse=True)),
                      ensure_ascii=False, separators=(",", ":")).encode()
    OUTPUT.parent.mkdir(exist_ok=True)
    temp = OUTPUT.with_suffix(".tmp")
    temp.write_bytes(gzip.compress(body, mtime=0))
    temp.replace(OUTPUT)
    print(len(rows), "books")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pages", type=Path)
    update(parser.parse_args().pages)
