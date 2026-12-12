"""Check the creatures of one field and draw a contact sheet (needs Pillow).

Usage: python3 sheet.py land out.png [scale=4] [--soft]      (run from tools/art/paradise/, or give the path to this file)
       the first argument is a module with a ROSTER (land, land_all, ...) or `all` (the 68 forms of the three fields, the special and the secrets)

Each creature is one row: standing, second drawing, happy, sad, eyes closed. With --soft each row is open, happy and sad,
each as the normal face then the Soft Mode face (docs/soften-plan.md), with the soft irises from src/data/soft.ts. The checks in
lib.problems() run first and every problem is printed; the sheet is drawn anyway so the problem can be looked at. Exit code 1 if
anything was wrong.
"""
import importlib
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lib  # noqa: E402


def main(argv):
    soft = "--soft" in argv
    argv = [a for a in argv if a != "--soft"]
    if len(argv) < 2 or any(a.startswith("--") for a in argv):
        sys.exit(__doc__)
    if argv[0] == "all":
        roster = [cr for name in ("land_all", "water_all", "sky_all", "special", "secret") for cr in importlib.import_module(name).ROSTER]
    else:
        roster = importlib.import_module(argv[0]).ROSTER
    out = argv[1]
    k = int(argv[2]) if len(argv) > 2 else 4
    found = lib.validate_patterns()
    if found:  # the creature checks read the patterns, so a broken file stops here
        print("\n".join(found))
        return 1
    found = [p for cr in roster for p in lib.problems(cr)]
    print("\n".join(found) if found else f"checks: no problems in {len(roster)} creatures")
    lib.sheet(roster, k, looks=lib.SOFT_SHEET_LOOKS if soft else None).save(out)
    print("wrote", out)
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
