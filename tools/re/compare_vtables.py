"""Shows the main vtables of several classes side by side, slot by slot: which functions they share and where they differ.

usage: compare_vtables.py CLASSES.json CLASS CLASS...        (CLASSES.json from rtti_classes.py)"""
import json
import sys


def main():
    if len(sys.argv) < 4:
        sys.exit(__doc__)
    classes = json.load(open(sys.argv[1]))
    names = sys.argv[2:]
    tables = []
    for n in names:
        if n not in classes:
            sys.exit('%s: no such class' % n)
        tables.append(next((v['functions'] for v in classes[n]['vtables'] if v['this_offset'] == 0), []))
    width = max(10, *(len(n) for n in names))
    print('slot  ' + ' '.join(n.rjust(width) for n in names))
    for s in range(max(len(t) for t in tables)):
        row = [t[s] if s < len(t) else '-' for t in tables]
        mark = '' if len(set(row)) == 1 else '  *'
        print('%4d  %s%s' % (s, ' '.join(r.rjust(width) for r in row), mark))


if __name__ == '__main__':
    main()
