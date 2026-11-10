import json
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path
import app
from calendar_import import parse_ics, london_offset

class LedgerContractTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='test-data-', dir=Path(__file__).parent)
        self.db = Path(self.temp.name) / 'fixture.sqlite3'
        app.init_db(self.db, Path(self.temp.name) / 'absent-seed.json')
    def tearDown(self):
        self.temp.cleanup()
    def event(self):
        return {'id':'demo-lecture','summary':'Example lecture','start':'2026-11-05T09:00:00Z','end':'2026-11-05T10:00:00Z'}
    def test_refresh_preserves_review_decisions_and_does_not_duplicate(self):
        event=self.event(); app.import_events([event], self.db)
        with app.open_db(self.db) as db:
            db.execute('UPDATE events SET attendance=?,catchup_done=?,catchup_minutes=?,category=? WHERE id=?',('missed',1,45,'study',event['id']))
        event['summary']='Updated lecture title';app.import_events([event], self.db)
        events=app.get_state(self.db)['events']
        self.assertEqual(len(events),1)
        self.assertEqual((events[0]['attendance'],events[0]['catchup_done'],events[0]['catchup_minutes']),('missed',1,45))
        self.assertEqual(events[0]['title'],'Updated lecture title')
    def test_calendar_import_does_not_assume_attendance(self):
        app.import_events([self.event()], self.db)
        self.assertEqual(app.get_state(self.db)['events'][0]['attendance'],'unreviewed')
    def test_standard_ics_import_is_repeatable(self):
        calendar='BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:example-study\r\nDTSTART:20261105T090000Z\r\nDTEND:20261105T100000Z\r\nSUMMARY:Example session\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n'
        events=parse_ics(calendar)
        self.assertEqual(len(events),1)
        app.import_events(events,self.db);app.import_events(events,self.db)
        self.assertEqual(len(app.get_state(self.db)['events']),1)
    def test_last_sunday_is_correct_when_month_ends_on_a_sunday(self):
        self.assertEqual(london_offset(datetime(2024,3,30,12)).utcoffset(None),timedelta(0))
        self.assertEqual(london_offset(datetime(2024,3,31,12)).utcoffset(None),timedelta(hours=1))
        self.assertEqual(london_offset(datetime(2027,10,30,12)).utcoffset(None),timedelta(hours=1))
        self.assertEqual(london_offset(datetime(2027,10,31,12)).utcoffset(None),timedelta(0))

if __name__=='__main__':unittest.main()
