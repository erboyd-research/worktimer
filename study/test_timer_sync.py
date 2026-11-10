import tempfile
import unittest
from pathlib import Path
import app
from sync_timer import sync_days

class TimerSyncTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(prefix='test-data-',dir=Path(__file__).parent)
        self.db=Path(self.temp.name)/'fixture.sqlite3';app.init_db(self.db,Path(self.temp.name)/'absent.json')
        with app.open_db(self.db) as db:db.execute("INSERT INTO manual_sessions(day,title,minutes) VALUES ('2026-11-05','Existing manual record',20)")
    def tearDown(self):self.temp.cleanup()
    def test_upsert_edit_delete_and_reclassification_preserve_manual_records(self):
        days=[{'day':'2026-11-05','duration_ms':3600123}]
        sync_days(self.db,days);sync_days(self.db,days)
        backup=Path(str(self.db)+'.pre-timer-sync.bak')
        self.assertTrue(backup.exists())
        self.assertEqual(app.get_state(backup)['manual_sessions'][0]['title'],'Existing manual record')
        records=app.get_state(self.db)['manual_sessions'];self.assertEqual(len(records),2)
        timer=next(row for row in records if row['source']=='timer');identity=timer['id']
        self.assertEqual(timer['duration_ms'],3600123)
        sync_days(self.db,[{'day':'2026-11-05','duration_ms':1800000}])
        timer=next(row for row in app.get_state(self.db)['manual_sessions'] if row['source']=='timer')
        self.assertEqual((timer['id'],timer['duration_ms']),(identity,1800000))
        sync_days(self.db,[]);remaining=app.get_state(self.db)['manual_sessions']
        self.assertEqual(len(remaining),1);self.assertEqual((remaining[0]['title'],remaining[0]['minutes']),('Existing manual record',20))
    def test_invalid_snapshot_cannot_partially_replace_existing_time(self):
        sync_days(self.db,[{'day':'2026-11-05','duration_ms':60000}])
        with self.assertRaises(ValueError):sync_days(self.db,[{'day':'2026-11-05','duration_ms':120000},{'day':'not-a-date','duration_ms':60000}])
        timer=next(row for row in app.get_state(self.db)['manual_sessions'] if row['source']=='timer')
        self.assertEqual(timer['duration_ms'],60000)

if __name__=='__main__':unittest.main()
