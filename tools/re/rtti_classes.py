"""Reads the C++ classes of the exe from its MSVC run-time type information: each class's name, its base classes (nearest
first) and its vtables (address, the offset of that part of the object, and the function in every slot). Writes them as
JSON, the input of list_overrides.py and compare_vtables.py.

usage: rtti_classes.py EXE OUT.json"""
import json
import re
import struct
import sys

from pe import Exe


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    exe = Exe(sys.argv[1])

    # type descriptors: vtable pointer, spare, then the decorated name ".?AVName@@"
    names = {}
    for m in re.finditer(rb'\.\?AV([A-Za-z0-9_@]+)@@\0', exe.data):
        va = exe.va(m.start() - 8)
        if va is not None:
            names[va] = m.group(1).decode()

    def class_name(type_descriptor):
        return names.get(type_descriptor)

    # complete object locators: signature 0, this-offset, ctor displacement, type descriptor, class hierarchy descriptor
    locators = {}
    for sec, start, size, raw in exe.sections:
        if sec == '.text':
            continue
        for i in range(0, size - 20, 4):
            sig, offset, _, td, chd = struct.unpack('<5I', exe.data[raw + i:raw + i + 20]) if raw + i + 20 <= len(exe.data) else (1, 0, 0, 0, 0)
            if sig == 0 and td in names:
                locators[start + i] = (names[td], offset, chd)

    classes = {}
    for sec, start, size, raw in exe.sections:
        if sec == '.text':
            continue
        for i in range(0, size - 8, 4):
            if raw + i + 4 > len(exe.data):
                break
            col, = struct.unpack('<I', exe.data[raw + i:raw + i + 4])
            if col not in locators:
                continue
            # a vtable: the locator pointer, then code pointers
            vtable, functions = start + i + 4, []
            while (f := exe.u32(vtable + 4 * len(functions))) is not None and exe.in_text(f) and len(functions) < 200:
                functions.append(f)
            if not functions:
                continue
            name, offset, chd = locators[col]
            c = classes.setdefault(name, {'bases': None, 'vtables': []})
            c['vtables'].append({'address': '%08x' % vtable, 'this_offset': offset, 'functions': ['%08x' % f for f in functions]})
            if c['bases'] is None:
                # class hierarchy descriptor: signature, attributes, base count, base class array; each base class
                # descriptor starts with its type descriptor; the class itself comes first
                count, array = exe.u32(chd + 8), exe.u32(chd + 12)
                bases = [class_name(exe.u32(exe.u32(array + 4 * k))) for k in range(count or 0)]
                c['bases'] = [b for b in bases[1:] if b]
    json.dump(classes, open(sys.argv[2], 'w'), indent=1, sort_keys=True)
    print('%d classes written to %s' % (len(classes), sys.argv[2]))


if __name__ == '__main__':
    main()
