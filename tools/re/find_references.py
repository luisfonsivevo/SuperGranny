"""Finds where the code mentions an address: every place in the code section where its 4 bytes (little-endian) appear,
as an immediate or a memory operand. Handy for "who uses this global / string / function pointer".

usage: find_references.py EXE ADDRESS...        (hex)"""
import struct
import sys

from pe import Exe, address


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    exe = Exe(sys.argv[1])
    code, start = exe.text_bytes()
    for a in map(address, sys.argv[2:]):
        pattern, hits, i = struct.pack('<I', a), [], 0
        while (i := code.find(pattern, i)) >= 0:
            hits.append(start + i)
            i += 1
        print('%08x: %s' % (a, ' '.join('%08x' % h for h in hits) or 'none'))


if __name__ == '__main__':
    main()
