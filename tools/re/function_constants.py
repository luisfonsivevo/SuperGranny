"""Prints the values of the constants that decompiled functions use (the DAT_xxxxxxxx in the exe's read-only data): as a
float, a double and a 32-bit integer, since the decompiler often shows only the address.

usage: function_constants.py EXE DECOMPILED.c ADDRESS...        (function addresses, hex)"""
import re
import struct
import sys

from pe import Exe
from show_function import Decompiled


def main():
    if len(sys.argv) < 4:
        sys.exit(__doc__)
    exe, d = Exe(sys.argv[1]), Decompiled(sys.argv[2])
    rdata = next((s for s in exe.sections if s[0] == '.rdata'), None)
    seen = set()
    for a in sys.argv[3:]:
        text = d.get(a) or ''
        for m in re.finditer(r'_?(?:DAT|PTR)_([0-9a-f]{8})', text):
            va = int(m.group(1), 16)
            if va in seen or not (rdata and rdata[1] <= va < rdata[1] + rdata[2]):
                continue
            seen.add(va)
            b = exe.read(va, 8)
            if len(b) == 8:
                f, = struct.unpack('<f', b[:4])
                dd, = struct.unpack('<d', b)
                i, = struct.unpack('<i', b[:4])
                print('%08x  float %-14.9g double %-14.9g int32 %d' % (va, f, dd, i))


if __name__ == '__main__':
    main()
