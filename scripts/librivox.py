"""Generate the shared LibriVox search index. Run daily for incremental updates."""
from pathlib import Path
import argparse
import gzip
import datetime
import urllib.error
import json
import time
import urllib.request
from urllib.parse import urlencode

OUTPUT = Path(__file__).resolve().parents[1] / "catalog/librivox.json.gz"


def compact(book):
    authors = [f"{a.get('first_name') or ''} {a.get('last_name') or ''}".strip()
               for a in book.get("authors") or []]
    genres = sorted({g["name"] for g in book.get("genres") or [] if g.get("name")})
    readers = sorted({r["display_name"] for section in book.get("sections") or []
                      for r in section.get("readers") or [] if r.get("display_name")})
    return [int(book["id"]), book["title"], ", ".join(authors),
            book.get("language") or "", int(book.get("totaltimesecs") or 0),
            ", ".join(genres), ", ".join(readers), book.get("coverart_thumbnail") or ""]


def fetch(since):
    offset = 0
    while True:
        params = dict(format="json", fields="id,title,authors,language,totaltimesecs,genres,sections,coverart_thumbnail", extended=1, coverart=1,
                      limit=500, offset=offset, sort_order="asc")
        if since:
            params["since"] = since
        request = urllib.request.Request("https://librivox.org/api/feed/audiobooks/?" + urlencode(params, safe=","),
                                         headers={"User-Agent": "Woopod catalog (+https://woopod.com)"})
        for attempt in range(3):
            try:
                with urllib.request.urlopen(request, timeout=180) as response:
                    result = json.load(response)
                break
            except urllib.error.HTTPError as error:
                if attempt == 2 or error.code not in (429, 502, 503, 504):
                    raise
                wait = int(error.headers.get("Retry-After", "60"))
                if wait > 600:
                    raise
                time.sleep(max(5, wait))
        print("Offset", offset, flush=True)
        if result.get("error") == "Audiobooks could not be found":
            return
        yield from result["books"]
        if len(result["books"]) < 500:
            return
        offset += 500
        time.sleep(5)


def build(previous, batch, today, full, minimum=20000):
    old = previous.get("books", [])
    rows = {} if full else {row[0]: row for row in old if row[4] > 0}
    seen = set()
    for book in batch:
        row = compact(book)
        key, title, author, language, duration = row[:5]
        if key <= 0 or not isinstance(title, str) or not title.strip() or not isinstance(language, str) or duration < 0:
            raise ValueError("Invalid book metadata")
        if key in seen and full:
            raise ValueError("Repeated book in full scan")
        seen.add(key)
        if duration:
            rows[key] = row
    if len(rows) < max(minimum, len(old) * 0.95):
        raise ValueError("Incomplete catalog")
    return dict(schema=2, since=today, last_full=today if full else previous.get("last_full", 0),
                books=sorted(rows.values(), reverse=True))


def update(force=False):
    today = int(time.time()) // 86400 * 86400
    previous = json.loads(gzip.decompress(OUTPUT.read_bytes())) if OUTPUT.exists() else {}
    if previous.get("since", 0) > today:
        raise ValueError("Refusing to move checkpoint backwards")
    month = datetime.datetime.fromtimestamp(today, datetime.timezone.utc).replace(day=1)
    # Bootstrap the existing snapshot with the next monthly rebuild.
    last_full = previous.get("last_full", previous.get("since", 0))
    full = force or last_full < month.timestamp() or previous.get("schema") != 2
    previous["last_full"] = last_full
    since = 1 if full else max(1, previous["since"] - 86400)
    print("Full rebuild" if full else "Incremental", since, flush=True)
    data = build(previous, fetch(since), today, full)
    body = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
    OUTPUT.parent.mkdir(exist_ok=True)
    temp = OUTPUT.with_suffix(".tmp")
    temp.write_bytes(gzip.compress(body, mtime=0))
    if temp.stat().st_size >= 5000000 or json.loads(gzip.decompress(temp.read_bytes())) != data:
        raise ValueError("Invalid or oversized Android catalog")
    temp.replace(OUTPUT)
    print(len(data["books"]), "books")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--full", action="store_true")
    update(parser.parse_args().full)
