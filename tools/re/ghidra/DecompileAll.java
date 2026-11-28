// Decompiles every function of the program into one C file, each preceded by "// ===== <address> <name>" (the format
// show_function.py reads). Usage (headless): -postScript DecompileAll.java OUT.c
import ghidra.app.decompiler.DecompInterface;
import ghidra.app.decompiler.DecompileResults;
import ghidra.app.script.GhidraScript;
import ghidra.program.model.listing.Function;
import java.io.FileWriter;
import java.io.PrintWriter;

public class DecompileAll extends GhidraScript {
  public void run() throws Exception {
    String[] args = getScriptArgs();
    if (args.length != 1) throw new IllegalArgumentException("usage: DecompileAll.java OUT.c");
    DecompInterface decompiler = new DecompInterface();
    decompiler.openProgram(currentProgram);
    int n = 0;
    try (PrintWriter out = new PrintWriter(new FileWriter(args[0]))) {
      for (Function f : currentProgram.getFunctionManager().getFunctions(true)) {
        DecompileResults r = decompiler.decompileFunction(f, 60, monitor);
        out.println("// ===== " + f.getEntryPoint() + " " + f.getName());
        if (r != null && r.decompileCompleted()) out.println(r.getDecompiledFunction().getC());
        else out.println("// (failed)");
        n++;
      }
    }
    println("functions: " + n);
  }
}
