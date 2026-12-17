"""Encrypted backup of the website sources (this folder) for a PUBLIC repository.

The page sources hold everything the notebook's password protects, so they are never
pushed in clear text. This packs website/ (minus _test/ and caches) into a tar.gz and
encrypts it with the notebook's scheme: AES-256-GCM, key from PBKDF2-SHA256 (600,000
rounds), file layout b"PC1" | salt 16 | iv 12 | ciphertext+tag. The password comes from
the environment and is never stored.

    SITE_PASSWORD='...' python backup_sources.py pack OUT_DIR       # writes OUT_DIR/website-src.tar.gz.enc
    SITE_PASSWORD='...' python backup_sources.py unpack FILE DEST   # restores website/ under DEST

Pushed to the `website` branch of the site repository (MessinaVincenzo.github.io).
"""
from __future__ import annotations

import io
import os
import sys
import tarfile

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

HERE = os.path.dirname(os.path.abspath(__file__))
ITER = 600_000
NAME = "website-src.tar.gz.enc"
SKIP = {"_test", "__pycache__", ".pytest_cache"}


def _key(pw: str, salt: bytes) -> bytes:
    return PBKDF2HMAC(hashes.SHA256(), 32, salt, ITER).derive(pw.encode())


def _filter(ti: tarfile.TarInfo):
    if set(ti.name.split("/")) & SKIP or ti.name.endswith(".pyc"):
        return None
    ti.uid = ti.gid = 0
    ti.uname = ti.gname = ""
    return ti


def pack(out_dir: str, pw: str) -> str:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz", compresslevel=9) as tar:
        tar.add(HERE, arcname="website", filter=_filter)
    raw = buf.getvalue()
    salt, iv = os.urandom(16), os.urandom(12)
    blob = b"PC1" + salt + iv + AESGCM(_key(pw, salt)).encrypt(iv, raw, None)
    assert AESGCM(_key(pw, salt)).decrypt(iv, blob[31:], None) == raw  # round trip
    path = os.path.join(out_dir, NAME)
    with open(path, "wb") as f:
        f.write(blob)
    return path


def unpack(path: str, dest: str, pw: str) -> None:
    d = open(path, "rb").read()
    assert d[:3] == b"PC1", "not a PC1 file"
    raw = AESGCM(_key(pw, d[3:19])).decrypt(d[19:31], d[31:], None)
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz") as tar:
        tar.extractall(dest, filter="data")


if __name__ == "__main__":
    pw = os.environ.get("SITE_PASSWORD") or sys.exit("set SITE_PASSWORD")
    if sys.argv[1:2] == ["pack"]:
        print(pack(sys.argv[2], pw))
    elif sys.argv[1:2] == ["unpack"]:
        unpack(sys.argv[2], sys.argv[3], pw)
    else:
        sys.exit(__doc__)
