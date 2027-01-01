import unittest
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from update_feed import parse_feed, clean_url, merge_articles, excerpt
from unittest.mock import patch

NOW=datetime(2026,12,31,tzinfo=timezone.utc)
SOURCE={"id":"test","name":"Test News","feed":"https://example.org/feed","hosts":["example.org"],"topics":["Science"]}
def rss(items):
    return ("<rss version='2.0'><channel>"+items+"</channel></rss>").encode()
def item(title, url, description="Interesting brain research.", date="Wed, 30 Dec 2026 12:00:00 GMT", extra=""):
    return f"<item><title>{title}</title><link>{url}</link><description>{description}</description><pubDate>{date}</pubDate>{extra}</item>"
class FeedTests(unittest.TestCase):
    def test_rss_and_cleaning(self):
        a=parse_feed(rss(item("Neurons in a new study","https://www.example.org/story?utm_source=abc&amp;id=7#section")),SOURCE,NOW)
        self.assertEqual(len(a),1)
        self.assertEqual(a[0]["url"],"https://www.example.org/story?id=7")
        self.assertIn("Neuroscience",a[0]["topics"])
    def test_deny_outside_domains_and_paid_items(self):
        a=parse_feed(rss(item("Out of domain article","https://example.org.evil.test/story")+item("Subscriber-only article","https://example.org/story")+item("Paid test article","https://example.org/story2",extra="<isAccessibleForFree>false</isAccessibleForFree>")),SOURCE,NOW)
        self.assertEqual(a,[])
    def test_atom(self):
        a=parse_feed(b'<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>AI research arrives</title><link rel="alternate" href="https://example.org/story"/><published>2026-12-29T00:00:00Z</published><summary type="html">&lt;b&gt;A result&lt;/b&gt;</summary></entry></feed>',SOURCE,NOW)
        self.assertEqual(len(a),1);self.assertIn("AI",a[0]["topics"]);self.assertEqual(a[0]["summary"],"A result")
    def test_stale_or_undated(self):
        self.assertEqual(parse_feed(rss(item("Very old article","https://example.org/story",date="2025-01-01") + item("Undated news","https://example.org/story2",date="")),SOURCE,NOW),[])
    def test_nonhttps_unsafe_links(self):
        self.assertIsNone(clean_url("javascript:alert(1)",["example.org"],SOURCE["feed"]))
        self.assertIsNone(clean_url("https://example.org:9999/story",["example.org"],SOURCE["feed"]))
        self.assertIsNone(clean_url("https://user@example.org/story",["example.org"],SOURCE["feed"]))
    def test_merge_dedupe(self):
        a=parse_feed(rss(item("Neurons in a new study","https://example.org/story")),SOURCE,NOW)[0]
        b={**a,"topics":["Technology"]}
        result=merge_articles([a],[b],{"test":SOURCE},NOW)
        self.assertEqual(len(result),1)
        self.assertIn("Science",result[0]["topics"])
        self.assertIn("Technology",result[0]["topics"])
    def test_expanded_index_is_bounded_and_specialists_preserved(self):
        from update_feed import MAX_ITEMS, MIN_ITEMS_PER_FEED
        sources=json.loads((Path(__file__).resolve().parents[1]/"sources.json").read_text())
        self.assertGreaterEqual(len(sources),80)
        self.assertEqual(len({s["id"] for s in sources}),len(sources))
        self.assertEqual(len({s["feed"] for s in sources}),len(sources))
        self.assertTrue(all(s["feed"].startswith("https://") and s["hosts"] for s in sources))
        self.assertLessEqual(len(sources)*MIN_ITEMS_PER_FEED,MAX_ITEMS)
        for wanted in ("woodworking","gardening","motorcycles","cycling","photography","board games","music","chess","cooking","crafts"):
            self.assertTrue(any(wanted in s.get("searchTags",[]) for s in sources),wanted)
    def test_source_and_item_tags_are_retained(self):
        source={**SOURCE,"searchTags":["motorcycles"],"excerptOnly":True}
        a=parse_feed(rss(item("New Honda model","https://example.org/story",extra="<category>Adventure riding</category>")),source,NOW)[0]
        self.assertEqual(a["searchTags"],["motorcycles","Adventure riding"])
        self.assertTrue(a["excerptOnly"])
    def test_prior_snapshot_uses_current_preview_policy(self):
        a=parse_feed(rss(item("A story","https://example.org/story")),{**SOURCE,"excerptOnly":True},NOW)[0]
        self.assertTrue(a["excerptOnly"])
        result=merge_articles([a],[],{"test":SOURCE},NOW)
        self.assertFalse(result[0]["excerptOnly"])
        result=merge_articles(result,[],{"test":{**SOURCE,"excerptOnly":True}},NOW)
        self.assertTrue(result[0]["excerptOnly"])
    def test_low_volume_specialist_feed_survives_index_cap(self):
        big=[{**parse_feed(rss(item("News headline",f"https://example.org/story{i}")),SOURCE,NOW)[0],"publishedAt":"2026-12-30T12:00:00Z"} for i in range(20)]
        small_source={**SOURCE,"id":"small"}
        small=parse_feed(rss(item("Special interest","https://example.org/special",date="Mon, 28 Dec 2026 12:00:00 GMT")),small_source,NOW)[0]
        with patch("update_feed.MAX_ITEMS", 6),patch("update_feed.MIN_ITEMS_PER_FEED",2):
            result=merge_articles([],big+[small],{"test":SOURCE,"small":small_source},NOW)
        self.assertEqual(len(result),6)
        self.assertIn(small["id"],[a["id"] for a in result])
    def test_short_excerpt(self):
        result=excerpt("<p>Hi</p><script>hidden()</script><p>"+"word "*100+"</p>")
        self.assertLessEqual(len(result),181)
        self.assertNotIn("hidden",result)
    def test_entity_rejected(self):
        with self.assertRaises(ValueError):parse_feed(b'<!DOCTYPE rss [<!ENTITY a "secret">]><rss/>',SOURCE,NOW)
if __name__=="__main__":
    unittest.main()
