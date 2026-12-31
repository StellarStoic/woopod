import unittest
import music

class TestMusic(unittest.TestCase):
    def test_feed(self):
        data=b'<rss xmlns:podcast="https://podcastindex.org/namespace/1.0"><channel><title>Album</title><podcast:medium>music</podcast:medium><item><title>Track</title><guid>abc</guid><enclosure type="audio/mpeg" url="https://example.org/a"/></item></channel></rss>'
        self.assertEqual(music.album('feed',data)['tracks'][0]['guid'],'abc')
        self.assertFalse(music.album('feed',data.replace(b'music',b'podcast')))
        self.assertFalse(music.allowed('https://localhost/feed/test'))
        self.assertFalse(music.allowed('https://feeds.rssblue.com@localhost/test'))
    def test_rank(self):
        self.assertEqual(music.chart('{"items":[]}'),{})
        self.assertEqual(music.chart('{"items":[{"itemGuid":"abc"},{"guid":"test"}]}'),{'abc':1,'test':2})
