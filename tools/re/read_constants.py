"""Reads the value at each address of the exe as a float, a double, a 32-bit integer and raw bytes: the game keeps its
constants (speeds, timers, alpha scales) in its data section, and the code loads them by address.

usage: read_constants.py EXE ADDRESS...        (hex)"""
import struct
import sys

from pe import Exe, address


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    exe = Exe(sys.argv[1])
    for a in map(address, sys.argv[2:]):
        b = exe.read(a, 8)
        if len(b) < 8:
            print('%08x  outside the exe' % a)
            continue
        f, = struct.unpack('<f', b[:4])
        d, = struct.unpack('<d', b)
        i, = struct.unpack('<i', b[:4])
        print('%08x  float %-14.9g double %-14.9g int32 %-12d bytes %s' % (a, f, d, i, b.hex(' ')))


if __name__ == '__main__':
    main()
