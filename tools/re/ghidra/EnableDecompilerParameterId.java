// Turns on the "Decompiler Parameter ID" analysis before the auto-analysis runs, so the decompiler works out the functions'
// parameters (most of prog.exe's functions are __thiscall / __fastcall). Usage (headless): -preScript EnableDecompilerParameterId.java
import ghidra.app.script.GhidraScript;

public class EnableDecompilerParameterId extends GhidraScript {
  public void run() throws Exception {
    setAnalysisOption(currentProgram, "Decompiler Parameter ID", "true");
  }
}
