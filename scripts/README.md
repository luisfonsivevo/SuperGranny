# Scripts

`loadscreen-font.ts` and `unpack-data.ts` work on the game's data and are run through npm (see the main README).
The rest are the reverse-engineering tools used to port the game from `prog.exe` (the original Windows executable, not
in this repository). Every address in the source's comments (`0x4548b0`, `app+0xf2cc`, slot numbers) can be looked up
with them.

Python 3.9+ with `pip install -r scripts/requirements.txt` (pefile, capstone). Addresses are hex, with or without `0x`.

| Tool                                                       | What it does                                                                           |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `disassemble.py EXE START END`                             | Disassembles an address range, noting the strings and imported functions it points at. |
| `read_constants.py EXE ADDRESS...`                         | The value at each address as float, double, int32 and bytes (the game's constants).    |
| `find_references.py EXE ADDRESS...`                        | Where the code mentions an address (a global, a string, a function pointer).           |
| `find_references_in_range.py EXE LOW HIGH`                 | Every instruction using an address in a range (a block of globals, a table).           |
| `find_strings.py EXE REGEX`                                | The exe's strings matching a regular expression, with their addresses.                 |
| `rtti_classes.py EXE OUT.json`                             | The C++ classes from the run-time type information: base classes and vtables.          |
| `list_overrides.py CLASSES.json [CLASS...] [--root CLASS]` | The vtable slots each class overrides from its base class.                             |
| `compare_vtables.py CLASSES.json CLASS CLASS...`           | Several classes' vtables side by side.                                                 |
| `decompile.sh GHIDRA_DIR EXE OUT.c`                        | Decompiles the whole exe with Ghidra (headless; a few minutes).                        |
| `show_function.py [--clean] DECOMPILED.c ADDRESS...`       | Decompiled functions by address; `--clean` drops MSVC noise.                           |
| `function_constants.py EXE DECOMPILED.c ADDRESS...`        | The values of the constants the decompiled functions use.                              |
| `ftol_args.py EXE FTOL_ADDRESS ADDRESS...`                 | What each `_ftol` call in the functions truncates (Ghidra shows a bare `ftol()`).      |

`decompile.sh` needs [Ghidra](https://ghidra-sre.org/) (tested with 12.2) and a JDK; `ghidra/` holds its scripts
(`EnableDecompilerParameterId.java` before the analysis; after it, `CreateFunctionsFromPointers.java` makes a function
at every code address the data holds that no function covers, such as vtable slots nothing calls directly, then
`DecompileAll.java` writes them all).
