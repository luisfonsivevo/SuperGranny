#!/bin/sh
# Decompiles the whole exe with Ghidra (headless) into one C file, the input of show_function.py and function_constants.py.
# Takes a few minutes. The Ghidra project is made in a temporary folder and deleted.
# usage: decompile.sh GHIDRA_DIR EXE OUT.c        (GHIDRA_DIR: the unpacked Ghidra release, with support/analyzeHeadless)
set -e
if [ $# -ne 3 ]; then sed -n '2,4p' "$0"; exit 1; fi
ghidra=$1 exe=$(realpath "$2") out=$(realpath -m "$3")
here=$(dirname "$(realpath "$0")")
project=$(mktemp -d)
trap 'rm -rf "$project"' EXIT
"$ghidra/support/analyzeHeadless" "$project" decompile -import "$exe" -scriptPath "$here/ghidra" \
  -preScript EnableDecompilerParameterId.java -postScript CreateFunctionsFromPointers.java \
  -postScript DecompileAll.java "$out" -deleteProject
