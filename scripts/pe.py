"""Reading a 32-bit Windows executable (prog.exe) by virtual address: the shared part of the Python tools in this folder."""
import re
import struct

import pefile


class Exe:
    def __init__(self, path):
        self.pe = pefile.PE(path)
        self.data = open(path, 'rb').read()
        self.base = self.pe.OPTIONAL_HEADER.ImageBase
        # (name, first VA, size, file offset)
        self.sections = [(s.Name.rstrip(b'\0').decode(), self.base + s.VirtualAddress, max(s.Misc_VirtualSize, s.SizeOfRawData),
                          s.PointerToRawData) for s in self.pe.sections]
        self.text = next(s for s in self.sections if s[0] == '.text')

    def offset(self, va):
        """the file offset of a virtual address, or None outside the sections"""
        for _, start, size, raw in self.sections:
            if start <= va < start + size:
                return raw + va - start
        return None

    def va(self, offset):
        """the virtual address of a file offset, or None outside the sections"""
        for _, start, size, raw in self.sections:
            if raw <= offset < raw + size:
                return start + offset - raw
        return None

    def read(self, va, n):
        o = self.offset(va)
        return b'' if o is None else self.data[o:o + n]

    def u32(self, va):
        b = self.read(va, 4)
        return struct.unpack('<I', b)[0] if len(b) == 4 else None

    def in_text(self, va):
        return self.text[1] <= va < self.text[1] + self.text[2]

    def text_bytes(self):
        """the code section's bytes and its first address"""
        _, start, _, raw = self.text
        s = next(s for s in self.pe.sections if s.Name.startswith(b'.text'))
        return self.data[raw:raw + s.SizeOfRawData], start

    def cstring(self, va, minimum=3):
        """the printable ASCII string at va, if there is one"""
        m = re.match(rb'[\x20-\x7e]{%d,}' % minimum, self.read(va, 120))
        return m.group().decode() if m else None

    def imports(self):
        """{IAT address: 'dll!function'}"""
        out = {}
        for e in getattr(self.pe, 'DIRECTORY_ENTRY_IMPORT', []):
            for i in e.imports:
                if i.name:
                    out[i.address] = e.dll.decode() + '!' + i.name.decode()
        return out


def address(s):
    """an address argument: hex, with or without 0x"""
    return int(s, 16)
