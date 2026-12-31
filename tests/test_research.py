import unittest,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from update_research import parse_record, terms, queries, MAX_PAPERS
from datetime import datetime, timezone
class ResearchTests(unittest.TestCase):
    def fixture(self):
        return {"pmcid":"PMC12345678","isOpenAccess":"Y","inEPMC":"Y","title":"Dopamine &lt;i&gt;D2&lt;/i&gt; circuits in the striatum","authorString":"A Smith, B Jones","journalInfo":{"journal":{"title":"Test Journal"}},"firstPublicationDate":"2026-12-01","abstractText":"Feeding behavior in mice with obesity changes neuronal response.","citedByCount":12}
    def test_filters_paywalls(self):
        record=self.fixture()
        for field in ["isOpenAccess","inEPMC"]:
            self.assertIsNone(parse_record({**record,field:"N"}))
        self.assertIsNone(parse_record({**record,"pmcid":"bad"}))
    def test_parse_and_tags(self):
        p=parse_record(self.fixture())
        self.assertEqual(p["url"],"https://pmc.ncbi.nlm.nih.gov/articles/PMC12345678/")
        self.assertEqual(p["citedBy"],12)
        self.assertEqual(set(p["themes"]),{"Dopamine","Basal ganglia","Feeding & obesity","Mouse studies"})
        self.assertNotIn("<i>",p["title"])
        self.assertIn("neuronal",p["terms"])
    def test_shared_broad_index_is_bounded_and_open_access(self):
        collections=queries(datetime.now(timezone.utc))
        self.assertTrue(any(q[0]=="ecology-climate" for q in collections))
        self.assertTrue(any(q[0]=="computing-engineering" for q in collections))
        self.assertTrue(all("OPEN_ACCESS:Y AND IN_EPMC:Y" in q[1] for q in collections))
        self.assertLessEqual(sum(q[3] for q in collections),MAX_PAPERS)
    def test_terms_unique(self):
        self.assertEqual(terms("mice mice and brain"),["brain","mice"])
if __name__=="__main__":unittest.main()
