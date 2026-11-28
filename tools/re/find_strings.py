"""Finds the strings of the exe (outside its code and resources) that match a regular expression, with their addresses,
to look up what refers to them (find_references.py).

usage: find_strings.py EXE REGEX        (case-insensitive)"""
import re
import sys

from pe import Exe


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    exe, pattern = Exe(sys.argv[1]), re.compile(sys.argv[2].encode(), re.I)
    for name, start, size, raw in exe.sections:
        if name in ('.text', '.rsrc'):
            continue
        # C strings: printable runs that end in a NUL; a run not preceded by a NUL starts after the bytes of whatever data is
        # in front of it, at the next 4-byte boundary (the compiler aligns strings that follow data)
        body = exe.data[raw:raw + size]
        for m in re.finditer(rb'[\x20-\x7e]{4,}(?=\0)', body):
            first = m.start()
            if first > 0 and body[first - 1] != 0:
                first = (first + 3) & ~3
            text = body[first:m.end()]
            if len(text) >= 4 and pattern.search(text):
                print('%08x  %-7s %r' % (start + first, name, text.decode()))


if __name__ == '__main__':
    main()
