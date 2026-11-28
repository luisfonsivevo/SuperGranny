"""Lists the virtual functions each class overrides: the slots of its main vtable whose function differs from its direct
base class's, and the slots it adds. With --root, only the classes derived from that one (GameObject: every object of
a level). Slot 1 (the destructor) is left out.

usage: list_overrides.py CLASSES.json [CLASS...] [--root CLASS]        (CLASSES.json from rtti_classes.py)"""
import json
import sys


def main():
    args = sys.argv[1:]
    if not args:
        sys.exit(__doc__)
    root = None
    if '--root' in args:
        i = args.index('--root')
        root = args[i + 1]
        del args[i:i + 2]
    classes = json.load(open(args[0]))
    wanted = args[1:] or sorted(classes)

    def main_vtable(name):
        return next((v['functions'] for v in classes[name]['vtables'] if v['this_offset'] == 0), [])

    for name in wanted:
        c = classes.get(name)
        if not c:
            print('%s: no such class' % name)
            continue
        if root and root != name and root not in (c['bases'] or []):
            continue
        base = c['bases'][0] if c['bases'] else None
        mine, theirs = main_vtable(name), main_vtable(base) if base in classes else []
        changed = [(s, f) for s, f in enumerate(mine) if s != 1 and (s >= len(theirs) or theirs[s] != f)]
        if changed:
            print('%s (%s)' % (name, base or 'no base'))
            for s, f in changed:
                print('  slot %2d (+0x%02x) %s%s' % (s, 4 * s, f, '' if s < len(theirs) else '  (new)'))


if __name__ == '__main__':
    main()
