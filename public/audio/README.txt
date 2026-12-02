Radio music for the in-dash screen.

1. Put your files here with these exact names (as downloaded):
     90210 (feat. Kacy Hill).mp3
     Tuition.mp3
     Drugs You Should Try It.mp3
     TIL FURTHER NOTICE (feat. James Blake & 21 Savage).mp3
   (Names with spaces are written with %20 in playlist.json; that's expected.)
2. playlist.json lists them in play order: { "tracks": [ { "title": "...", "artist": "...", "url": "/audio/yourfile.mp3" } ] }
3. Reload. The first track starts when the radio lights up after the engine starts.

A missing file is skipped (the radio shows MISSING FILE for a moment, then moves on).
placeholder-01..03.mp3 are generated ambient loops and are no longer in the playlist; delete them whenever you like.
Settings (volume, radio effect, dropouts, static) are in Studio > Audio.
