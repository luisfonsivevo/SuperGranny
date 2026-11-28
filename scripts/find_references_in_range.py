"""Lists every instruction whose operands mention an address in [LOW, HIGH): who reads or writes a block of globals,
or a table. Disassembles the whole code section, so it takes a few seconds.

usage: find_references_in_range.py EXE LOW HIGH        (hex)"""
import re
import sys

from capstone import CS_ARCH_X86, CS_MODE_32, Cs

from pe import Exe, address


def main():
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    exe, low, high = Exe(sys.argv[1]), address(sys.argv[2]), address(sys.argv[3])
    code, start = exe.text_bytes()
    md = Cs(CS_ARCH_X86, CS_MODE_32)
    md.skipdata = True
    for i in md.disasm(code, start):
        if any(low <= int(m.group(), 16) < high for m in re.finditer(r'0x[0-9a-f]+', i.op_str)):
            print('%08x  %-6s %s' % (i.address, i.mnemonic, i.op_str))


if __name__ == '__main__':
    main()
