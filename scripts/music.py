"""Incremental Podcasting 2.0 music index. Only read fixed metadata endpoints."""
import gzip, json, re, time, sys, hashlib
import urllib.request as http
from urllib.parse import urlsplit
from pathlib import Path
from xml.etree import ElementTree as ET
from email.utils import parsedate_to_datetime

OUT = Path('catalog/music.json.gz')
HOSTS = {'wavlake.com','feeds.rssblue.com','player.wavlake.com'}
class Direct(http.HTTPRedirectHandler):
    def redirect_request(self,*args): return None

def read(url, limit=2000000):
    req=http.Request(url,headers={'User-Agent':'Woopod catalog (+https://woopod.com)'})
    with http.build_opener(Direct).open(req, timeout=9) as f:
        data=f.read(limit+1)
        if len(data)>limit: raise ValueError('oversize')
        return data

def allowed(url):
    u=urlsplit(url)
    return u.scheme=='https' and u.netloc in HOSTS and not u.query and not u.fragment and re.fullmatch(
        r'/[a-zA-Z0-9_-]+' if u.netloc=='feeds.rssblue.com' else r'/feed/[a-f0-9-]{36}',u.path)

def xml(data):
    if b'<!' + b'DOCTYPE' in data.upper() or b'\x00' in data: raise ValueError()
    return ET.fromstring(data).find('channel')

def text(e,k):
    return (e.findtext(k) or '').strip()[:500]

def album(url,data):
    ch=xml(data)
    if text(ch,'{*}medium').lower()!='music': return []
    def cover(e):
        return next((i.get('href') for i in e.findall('{*}image') if i.get('href')), '')
    labels={}
    for tag in ch.iter():
        if tag.tag.rsplit('}',1)[-1].lower() not in ('category','genre'): continue
        label=' '.join((tag.get('text') or tag.text or '').split())
        if 0 < len(label) <= 96 and label.casefold() not in ('music','null'):
            labels.setdefault(label.casefold(),label)
    genres=list(labels.values())
    tracks=[]
    for e in ch.findall('item'):
        audio=e.find('enclosure')
        if audio is None or not audio.get('url','').startswith('https://') or not audio.get('type','audio/').startswith('audio/'): continue
        guid=text(e,'guid')
        if not guid or not text(e,'title'): continue
        seconds=0
        for n in text(e,'{*}duration').split(':'):
            if n.isdigit() and len(n)<6: seconds=seconds*60+int(n)
        try: date=int(parsedate_to_datetime(text(e,'pubDate')).timestamp())
        except Exception: date=0
        tracks.append(dict(guid=guid,title=text(e,'title'),artist=text(e,'{*}author') or text(ch,'{*}author'),
            image=cover(e) or cover(ch),audio=audio.get('url'),seconds=min(seconds,86400),date=date))
    return dict(feed=url,album=text(ch,'title'),pg=text(ch,'{*}guid'),genres=genres,tracks=tracks) if tracks else []

def chart(data):
    result={}
    for i,row in enumerate(json.loads(data)['items'][:100],1):
        for k in ('itemGuid','episodeGuid','guid','itemguid','enclosureUrl','audio','url'):
            if isinstance(row.get(k),str) and row[k]: result.setdefault(row[k],i)
    return result

def refresh(count):
    feeds=set()
    for line in read('https://public.podcastindex.org/valueEnabledFeeds.csv',40000000).decode().splitlines():
        fields=line.split('|',3)
        if len(fields)>2 and allowed(fields[2]): feeds.add(fields[2])
    if len(feeds)<100: raise ValueError('Incomplete directory')
    old=json.loads(gzip.decompress(OUT.read_bytes())) if OUT.exists() else {}
    albums={a['feed']:a for a in old.get('albums',[]) if a['feed'] in feeds}
    ordered=sorted(feeds,key=lambda u:hashlib.sha256(u.encode()).digest())
    start=old.get('cursor',0)%len(ordered)
    selected=(ordered+ordered)[start:start+count]
    hits=0
    for url in selected:
        time.sleep(1)
        try: a=album(url,read(url))
        except Exception: continue
        if a: albums[url]=a; hits+=1
        else: albums.pop(url,None)
    if not albums or not hits: raise ValueError('No verified albums fetched')
    try: ranks=chart(read('https://stats.podcastindex.org/v4vmusic.json'))
    except Exception: ranks={}
    for a in albums.values():
        for t in a['tracks']: t['rank']=ranks.get(t['guid'],ranks.get(t['audio'],0))
    data=dict(cursor=(start+len(selected))%len(feeds),albums=list(albums.values()))
    raw=json.dumps(data,ensure_ascii=False,separators=(',',':')).encode()
    if len(raw)>32000000: raise ValueError('Split index before publishing')
    print(len(albums),'albums',sum(len(a['tracks']) for a in albums.values()),'tracks',len(raw),'bytes')
    OUT.write_bytes(gzip.compress(raw,mtime=0))

if __name__=='__main__': refresh(int(sys.argv[1]) if len(sys.argv)>1 else 240)
