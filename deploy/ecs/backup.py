"""Checkpoint a live SQLite database and open an isolated restored copy."""
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
import os
import sqlite3
import subprocess
import shutil

source = Path("/var/lib/jinhua/campaigns.sqlite")
store = Path("/var/backups/jinhua/daily")
store.mkdir(mode=0o700, exist_ok=True)
weekday = datetime.now(timezone.utc).strftime("%u")
with TemporaryDirectory(dir=store) as workspace:
    image = Path(workspace) / "image.sqlite"
    clone = Path(workspace) / "restore.sqlite"
    live = sqlite3.connect("file:" + str(source) + "?mode=ro", uri=True)
    db = sqlite3.connect(image)
    try:
        live.backup(db, pages=128)
        if db.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise RuntimeError("Integrity check failed")
        if db.execute("PRAGMA foreign_key_check").fetchone():
            raise RuntimeError("Unresolved reference")
    finally:
        db.close()
        live.close()
    shutil.copyfile(image, clone)
    probe = """
      import {Campaigns} from './packages/realm/campaigns.ts'
      const game = new Campaigns(process.argv[1])
      for (const [id,room] of game.rooms) {
        const start = room.state.world.tick
        game.tick(id)
        if (room.state.world.tick !== start + 1) throw Error('Restore failed')
      }
      console.log('Restored and advanced', game.rooms.size, 'worlds on a test copy')
      game.dispose()
    """
    subprocess.run(["/opt/jinhua/bin/node","--max-old-space-size=144","--input-type=module","-e",probe,str(clone)],check=True,timeout=120)
    os.replace(image,store/("day-"+weekday+".sqlite"))
