import unittest,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from update_research import parse_record, terms, queries, MAX_PAPERS
from datetime import datetime, timezone
class ResearchTests(unittest.TestCase):
    def fixture(self):
        return {"pmcid":"PMC12345678","isOpenAccess":"Y","inEPMC":"Y","title":"Dopamine &lt;i&gt;D2&lt;/i&gt; circuits in the striatum","authorString":"A Smith, B Jones","journalInfo":{"journal":{"title":"Test Journal"}},"firstPublicationDate":"2026-12-01","abstractText":"Feeding behavior in mice with obesity changes neuronal response.","citedByCount":12}
    def test_only_verified_open_access_has_full_text_link(self):
        record=self.fixture()
        for field in ["isOpenAccess","inEPMC"]:
            self.assertIsNone(parse_record({**record,field:"N"}))
        self.assertIsNone(parse_record({**record,"pmcid":"bad"}))
        p=parse_record(record)
        self.assertTrue(p["openAccess"])
        self.assertNotIn("abstract",p)

    def test_non_open_access_abstract_only(self):
        record={**self.fixture(),"isOpenAccess":"N","inEPMC":"N","pmcid":"","source":"MED","id":"12345","pmid":"12345","doi":"10.1234/paper","abstractText":"A public abstract. "*100}
        p=parse_record(record)
        self.assertEqual(p["id"],"paper-pmid12345")
        self.assertFalse(p["openAccess"])
        self.assertEqual(p["url"],"https://doi.org/10.1234/paper")
        self.assertEqual(p["abstract"],record["abstractText"].strip())
        self.assertEqual(parse_record({**record,"doi":"https://invalid.example"})["url"],"https://pubmed.ncbi.nlm.nih.gov/12345/")
        self.assertIsNone(parse_record({**record,"abstractText":""}))
        self.assertIsNone(parse_record({**record,"isOpenAccess":""}))
        self.assertIsNone(parse_record({**record,"source":"PPR"}))
        p=parse_record({**record,"pmcid":"PMC1234","inEPMC":"Y"})
        self.assertEqual(p["id"],"paper-pmc1234")
        self.assertFalse(p["openAccess"])
        self.assertEqual(p["url"],"https://doi.org/10.1234/paper")
    def test_parse_and_tags(self):
        p=parse_record(self.fixture())
        self.assertEqual(p["url"],"https://pmc.ncbi.nlm.nih.gov/articles/PMC12345678/")
        self.assertEqual(p["citedBy"],12)
        self.assertEqual(set(p["themes"]),{"Dopamine","Basal ganglia","Feeding & obesity","Mouse studies"})
        self.assertNotIn("<i>",p["title"])
        self.assertIn("neuronal",p["terms"])
    def test_shared_broad_index_is_bounded_with_reserved_coverage(self):
        collections=queries(datetime.now(timezone.utc))
        self.assertTrue(any(q[0]=="ecology-climate" for q in collections))
        self.assertTrue(any(q[0]=="computing-engineering" for q in collections))
        oa=[q for q in collections if "OPEN_ACCESS:Y AND IN_EPMC:Y" in q[1]]
        restricted=[q for q in collections if "OPEN_ACCESS:N AND SRC:MED" in q[1]]
        self.assertEqual(len(oa),13)
        self.assertEqual(len(restricted),13)
        self.assertEqual(len(oa)+len(restricted),len(collections))
        self.assertLessEqual(sum(q[3] for q in collections),MAX_PAPERS)
    def test_terms_unique(self):
        self.assertEqual(terms("mice mice and brain"),["brain","mice"])
if __name__=="__main__":unittest.main()
