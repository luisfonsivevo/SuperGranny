"""The expressions the game truncates with _ftol, per function: Ghidra cannot see _ftol's argument (it is passed on the x87
stack), so its decompile shows bare ftol() calls. This replays the x87 instructions before each call to the _ftol address
symbolically and prints what was on top of the stack, with constants read from the exe.

usage: ftol_args.py EXE FTOL_ADDRESS FUNCTION_ADDRESS...   (granny.exe: 0x42f93c, prog.exe: 0x488bc0)"""
import re
import struct
import sys

from capstone import CS_ARCH_X86, CS_MODE_32, Cs

from pe import Exe


def main():
    if len(sys.argv) < 4:
        sys.exit(__doc__)
    exe, ftol = Exe(sys.argv[1]), int(sys.argv[2], 16)
    md = Cs(CS_ARCH_X86, CS_MODE_32)
    for f in (int(a, 16) for a in sys.argv[3:]):
        print(f'== {f:08x}')
        insns = []
        # to the padding after a ret (a function can return early)
        after_ret = False
        for i in md.disasm(exe.read(f, 0x4000), f):
            if after_ret and i.mnemonic in ('int3', 'nop'):
                break
            insns.append(i)
            after_ret = i.mnemonic == 'ret'
        stack = []
        for i in insns:
            op = i.op_str
            m = i.mnemonic

            def mem(o):
                """a memory operand as text; a constant address as its value"""
                c = re.match(r'(dword|qword|tbyte) ptr \[(0x[0-9a-f]+)\]$', o)
                if c:
                    a = int(c.group(2), 16)
                    try:
                        if c.group(1) == 'qword':
                            return '%g' % struct.unpack('<d', exe.read(a, 8))[0]
                        return '%g' % struct.unpack('<f', exe.read(a, 4))[0]
                    except Exception:
                        return o
                r = re.match(r'(?:dword|qword|word|tbyte) ptr \[(.*)\]$', o)
                return '[' + r.group(1) + ']' if r else o

            def st(o):
                n = re.match(r'st\((\d)\)', o)
                k = int(n.group(1)) if n else 0
                return k

            def get(k):
                return stack[-1 - k] if k < len(stack) else '?'

            def put(k, v):
                if k < len(stack):
                    stack[-1 - k] = v
                else:
                    stack[:0] = ['?'] * (k + 1 - len(stack))
                    stack[-1 - k] = v

            ops = {'fadd': '+', 'fsub': '-', 'fmul': '*', 'fdiv': '/'}
            if m == 'call':
                if op.startswith('0x') and int(op, 16) == ftol:
                    print(f'  {i.address:08x}  ftol({get(0)})')
                    if stack:
                        stack.pop()
                else:
                    stack = []
            elif m == 'fld':
                stack.append(get(st(op)) if op.startswith('st') else mem(op))
            elif m in ('fild', 'fild'):
                stack.append('(int)' + mem(op))
            elif m == 'fldz':
                stack.append('0')
            elif m == 'fld1':
                stack.append('1')
            elif m in ops or m in ('fsubr', 'fdivr') or m in (k + 'p' for k in ops) or m in ('fsubrp', 'fdivrp'):
                base = m.rstrip('p')
                rev = base.endswith('r')
                sym = ops[base[:-1] if rev else base]
                pop = m.endswith('p')
                args = [a.strip() for a in op.split(',')] if op else []
                if len(args) == 2:
                    d, s = st(args[0]), st(args[1])
                    a, b = get(d), get(s)
                    put(d, f'({b} {sym} {a})' if rev else f'({a} {sym} {b})')
                    if pop:
                        stack.pop()
                elif len(args) == 1 and args[0].startswith('st'):
                    a, b = get(0), get(st(args[0]))
                    put(0, f'({b} {sym} {a})' if rev else f'({a} {sym} {b})')
                elif len(args) == 1:
                    a, b = get(0), mem(args[0])
                    put(0, f'({b} {sym} {a})' if rev else f'({a} {sym} {b})')
                else:  # faddp with no operands: st(1) op st(0), pop
                    a, b = get(1), get(0)
                    put(1, f'({b} {sym} {a})' if rev else f'({a} {sym} {b})')
                    stack.pop()
            elif m in ('fiadd', 'fisub', 'fimul', 'fidiv'):
                put(0, f'({get(0)} {ops["f" + m[2:]]} (int){mem(op)})')
            elif m == 'fchs':
                put(0, f'-{get(0)}')
            elif m == 'fabs':
                put(0, f'abs({get(0)})')
            elif m == 'fsqrt':
                put(0, f'sqrt({get(0)})')
            elif m in ('fsin', 'fcos'):
                put(0, f'{m[1:]}({get(0)})')
            elif m == 'fxch':
                k = st(op) if op else 1
                a, b = get(0), get(k)
                put(0, b)
                put(k, a)
            elif m in ('fstp', 'fistp', 'fcomp'):
                if stack:
                    stack.pop()
            elif m == 'fcompp':
                stack = stack[:-2]
            elif m in ('fst', 'fist', 'fcom', 'fnstsw', 'fucom'):
                pass


if __name__ == '__main__':
    main()
