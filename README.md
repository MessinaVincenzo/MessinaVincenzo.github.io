# Website sources (encrypted backup)

This branch holds an encrypted archive of the sources used to build parts of this site.
It is not served by GitHub Pages (the site builds from `master`).

Restore (needs Python with `cryptography` and the password):

    SITE_PASSWORD='...' python backup_sources.py unpack website-src.tar.gz.enc DEST
