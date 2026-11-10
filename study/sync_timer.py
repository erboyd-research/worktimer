"""Idempotent, transactional Timer-to-Study snapshot. Receives JSON on stdin only."""
import argparse
import json
import re
import sqlite3
import sys
from datetime import date
from pathlib import Path
from contextlib import closing

def sync_days(db_path, days):
    if not isinstance(days,list) or len(days)>40000:
        raise ValueError('Invalid timer snapshot')
    seen=set()
    for item in days:
        if not isinstance(item,dict) or not isinstance(item.get('day'),str):raise ValueError('Invalid study day')
        date.fromisoformat(item['day'])
        if item['day'] in seen:raise ValueError('Duplicate study day')
        seen.add(item['day'])
        value=item.get('duration_ms')
        if isinstance(value,bool) or not isinstance(value,int) or not 0<value<=10**15:raise ValueError('Invalid study duration')
    db=sqlite3.connect(str(db_path),timeout=10)
    try:
        columns={row[1] for row in db.execute('PRAGMA table_info(manual_sessions)')}
        if not {'id','day','title','minutes'}.issubset(columns):raise ValueError('Study database is not initialized')
        backup=Path(str(db_path)+'.pre-timer-sync.bak')
        if 'source' not in columns and not backup.exists():
            with closing(sqlite3.connect(str(backup))) as snapshot:db.backup(snapshot)
        db.execute('BEGIN IMMEDIATE')
        columns={row[1] for row in db.execute('PRAGMA table_info(manual_sessions)')}
        if not {'id','day','title','minutes'}.issubset(columns):raise ValueError('Study database is not initialized')
        if 'source' not in columns:db.execute("ALTER TABLE manual_sessions ADD COLUMN source TEXT NOT NULL DEFAULT 'manual'")
        if 'source_key' not in columns:db.execute('ALTER TABLE manual_sessions ADD COLUMN source_key TEXT')
        if 'duration_ms' not in columns:db.execute('ALTER TABLE manual_sessions ADD COLUMN duration_ms INTEGER')
        db.execute('CREATE UNIQUE INDEX IF NOT EXISTS manual_source_key ON manual_sessions(source,source_key)')
        for item in days:
            db.execute("""INSERT INTO manual_sessions(day,title,minutes,source,source_key,duration_ms)
                VALUES (?,?,?,'timer',?,?) ON CONFLICT(source,source_key) DO UPDATE SET
                day=excluded.day,title=excluded.title,minutes=excluded.minutes,duration_ms=excluded.duration_ms""",
                (item['day'],'Timer study time',item['duration_ms']//60000,item['day'],item['duration_ms']))
        existing=list(db.execute("SELECT source_key FROM manual_sessions WHERE source='timer'"))
        for (key,) in existing:
            if key not in seen:db.execute("DELETE FROM manual_sessions WHERE source='timer' AND source_key=?",(key,))
        db.commit()
    except:
        db.rollback();raise
    finally:db.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--db',required=True);args=parser.parse_args()
    payload=sys.stdin.buffer.read(8*1024*1024+1)
    if len(payload)>8*1024*1024:raise ValueError('Timer snapshot is too large')
    sync_days(args.db,json.loads(payload))
    print(json.dumps({'ok':True}))
