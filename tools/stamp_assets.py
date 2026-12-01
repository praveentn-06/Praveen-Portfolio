"""Add a version stamp to the CSS / JS links in index.html (css/style.css?v=1a2b3c4d).

Browsers keep CSS and JS for a while; without a stamp a visitor can get the new page
with old styles or scripts. The stamp is a hash of each file, so it only changes
when that file changes. Run before every publish:

    python tools/stamp_assets.py
"""
import hashlib
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGE = ROOT / "index.html"


def stamp(match):
    attr, path = match.group(1), match.group(2)
    f = ROOT / path
    if not f.is_file():
        return match.group(0)
    digest = hashlib.sha1(f.read_bytes().replace(b"\r\n", b"\n")).hexdigest()[:8]
    return '%s="%s?v=%s"' % (attr, path, digest)


def main():
    page = PAGE.read_text(encoding="utf-8")
    new = re.sub(r'(href|src)="((?:css|js)/[^"?]+\.(?:css|js))(?:\?v=[0-9a-f]+)?"', stamp, page)
    PAGE.write_text(new, encoding="utf-8")
    print("stamped" if new != page else "already up to date")


if __name__ == "__main__":
    main()
