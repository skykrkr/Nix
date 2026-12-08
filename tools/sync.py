#!/usr/bin/env python3
"""Sync extension/ -> docs/, or verify with --check.

extension/ is the only source of truth.
docs/index.html = extension/index.html + localStorage shim + selftest.js
测试台 nix-selftest/__*.html 直接加载 /extension/index.html，不再存三件套副本。
"""
import sys
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
EXT, DOCS = ROOT / "extension", ROOT / "docs"

SHIM = """<script>
try{localStorage.getItem('__probe');}catch(e){
  var __m={};var __ls={getItem:function(k){return k in __m?__m[k]:null},setItem:function(k,v){__m[k]=String(v)},removeItem:function(k){delete __m[k]},clear:function(){__m={}}};
  try{Object.defineProperty(window,'localStorage',{value:__ls,configurable:true})}catch(_){}
}
</script>"""

COPIES = [("script.js", DOCS), ("style.css", DOCS)]
ICON_SRC, ICON_DST = EXT / "icons", DOCS / "icons"


def docs_index() -> str:
    html = (EXT / "index.html").read_text(encoding="utf-8")
    html = html.replace("<title>Nix</title>", "<title>Nix 自测页</title>", 1)
    tag = '<script src="script.js"></script>'
    if html.count(tag) != 1:
        raise SystemExit("extension/index.html: expected exactly one script.js tag")
    inject = SHIM + "\n" + tag + '\n<script src="selftest.js"></script>'
    return html.replace(tag, inject, 1)


def icon_files():
    return sorted(f for f in ICON_SRC.iterdir() if f.is_file())


def sync_icons():
    """extension/icons → docs/icons（Pages 页的 favicon 靠它，缺了就 404）"""
    ICON_DST.mkdir(parents=True, exist_ok=True)
    for f in icon_files():
        (ICON_DST / f.name).write_bytes(f.read_bytes())


def problems():
    out = []
    for name, d in COPIES:
        if (EXT / name).read_bytes() != (d / name).read_bytes():
            out.append(str((d / name).relative_to(ROOT)))
    for f in icon_files():
        target = ICON_DST / f.name
        if not target.exists() or target.read_bytes() != f.read_bytes():
            out.append(str(target.relative_to(ROOT)))
    if docs_index() != (DOCS / "index.html").read_text(encoding="utf-8"):
        out.append("docs/index.html")
    return out


def main() -> int:
    if "--check" in sys.argv:
        bad = problems()
        if bad:
            print("out of sync:")
            for p in bad:
                print("  " + p)
            print("run: python3 tools/sync.py")
            return 1
        print("ok: docs/ matches extension/")
        return 0
    for name, d in COPIES:
        (d / name).write_bytes((EXT / name).read_bytes())
    (DOCS / "index.html").write_text(docs_index(), encoding="utf-8")
    sync_icons()
    print("synced docs/ from extension/")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
