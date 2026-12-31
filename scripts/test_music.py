import unittest
import music

class TestMusic(unittest.TestCase):
    def test_feed(self):
        data=b'<rss xmlns:podcast="https://podcastindex.org/namespace/1.0"><channel><title>Album</title><podcast:medium>music</podcast:medium><item><title>Track</title><guid>abc</guid><enclosure type="audio/mpeg" url="https://example.org/a"/></item></channel></rss>'
        self.assertEqual(music.album('feed',data)['tracks'][0]['guid'],'abc')
        self.assertFalse(music.album('feed',data.replace(b'music',b'podcast')))
        self.assertFalse(music.allowed('https://localhost/feed/test'))
        self.assertFalse(music.allowed('https://feeds.rssblue.com@localhost/test'))
    def test_genre_formats(self):
        labels=''.join(f'<category>Style {i}</category>' for i in range(12))
        data=f'<rss xmlns:i="urn:itunes"><channel><medium>music</medium><i:category text="Music"><i:category text="Jazz"/></i:category><genre>jazz</genre>{labels}<item><title>A</title><guid>1</guid><enclosure url="https://example.org/a"/></item></channel></rss>'
        self.assertEqual(music.album('feed',data.encode())['genres'],['Jazz']+[f'Style {i}' for i in range(12)])
    def test_rank(self):
        self.assertEqual(music.chart('{"items":[]}'),{})
        self.assertEqual(music.chart('{"items":[{"itemGuid":"abc"},{"guid":"test"}]}'),{'abc':1,'test':2})
