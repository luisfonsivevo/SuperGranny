"""Prints functions of the decompiled exe (decompile.sh's output) by address. --clean drops the noise of MSVC builds:
local declarations, the exception-frame bookkeeping and the vector bounds checks.

usage: show_function.py [--clean] DECOMPILED.c ADDRESS...        (hex)"""
import re
import sys


class Decompiled:
    def __init__(self, path):
        self.src = open(path).read()
        self.starts = {m.group(1).lower(): m.start() for m in re.finditer(r'^// ===== ([0-9a-fA-F]{8}) ', self.src, re.M)}
        self.order = sorted(self.starts.values())

    def get(self, addr):
        """the decompiled function at addr (hex), or None"""
        start = self.starts.get(addr.lower().removeprefix('0x').zfill(8))
        if start is None:
            return None
        i = self.order.index(start)
        return self.src[start:self.order[i + 1] if i + 1 < len(self.order) else len(self.src)]


DECLARATION = re.compile(r'^(undefined\d?|float(?:10)?|int|uint|char|bool|byte|ushort|short|code|void|double|ulonglong|longlong'
                         r'|undefined8)\s+\*?\w+(\s*\[\w+\])?;$')


def clean(text):
    out, body = [], False
    for line in text.split('\n'):
        t = line.strip()
        if t == '{' and not body:
            body = True
            continue
        if not body:
            if t.startswith('//') or re.match(r'^\w.*\(.*', t):
                out.append(line)
            continue
        if (DECLARATION.match(t) or t == '' or t.startswith('/* WARNING')
                # the exception frame: ExceptionList and its state variable
                or ('ExceptionList' in t and '=' in t) or re.match(r'^(local_4|uStack_4|puStack_8|local_c)\b.*=', t)
                or re.match(r'^\w+ = CONCAT31\(local_4', t)
                # std::vector's out-of-range call (_invalid_parameter)
                or ('FUN_00489586' in t and t.endswith(';') and not t.startswith('if'))):
            continue
        out.append(line)
    return re.sub(r'\n\s*if \([^\n]*\) \{\n\s*FUN_00489586\(\);\n\s*\}', '', '\n'.join(out))


def main():
    args = sys.argv[1:]
    tidy = '--clean' in args
    args = [a for a in args if a != '--clean']
    if len(args) < 2:
        sys.exit(__doc__)
    d = Decompiled(args[0])
    for a in args[1:]:
        f = d.get(a)
        print(('// not found: ' + a) if f is None else clean(f) if tidy else f)


if __name__ == '__main__':
    main()
