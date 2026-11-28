"""Disassembles an address range of the exe, noting the strings and imported functions the instructions point at.

usage: disassemble.py EXE START END        (addresses in hex, END exclusive)"""
import re
import sys

from capstone import CS_ARCH_X86, CS_MODE_32, Cs

from pe import Exe, address


def main():
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    exe, start, end = Exe(sys.argv[1]), address(sys.argv[2]), address(sys.argv[3])
    imports = exe.imports()
    md = Cs(CS_ARCH_X86, CS_MODE_32)
    for i in md.disasm(exe.read(start, end - start), start):
        note = ''
        for m in re.finditer(r'0x[0-9a-f]{5,8}', i.op_str):
            v = int(m.group(), 16)
            if v in imports:
                note = ' ; ' + imports[v]
            elif exe.offset(v) is not None and not exe.in_text(v) and (s := exe.cstring(v)):
                note = ' ; "%s"' % s
        print('%08x  %-6s %s%s' % (i.address, i.mnemonic, i.op_str, note))


if __name__ == '__main__':
    main()
