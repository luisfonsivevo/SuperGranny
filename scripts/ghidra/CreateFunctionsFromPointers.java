// Makes a function at every code address stored in the data sections that no function covers yet: vtable slots and other
// function pointers that Ghidra's analysis leaves as bare labels, since nothing calls them directly. Run after the
// analysis, before DecompileAll.java. Usage (headless): -postScript CreateFunctionsFromPointers.java
import ghidra.app.cmd.disassemble.DisassembleCommand;
import ghidra.app.cmd.function.CreateFunctionCmd;
import ghidra.app.script.GhidraScript;
import ghidra.program.model.address.Address;
import ghidra.program.model.address.AddressSet;
import ghidra.program.model.mem.Memory;
import ghidra.program.model.mem.MemoryBlock;
import java.util.TreeSet;

public class CreateFunctionsFromPointers extends GhidraScript {
  public void run() throws Exception {
    Memory mem = currentProgram.getMemory();
    TreeSet<Address> targets = new TreeSet<>();
    for (MemoryBlock b : mem.getBlocks()) {
      if (b.isExecute() || !b.isInitialized()) continue;
      for (Address a = b.getStart(); a.add(3).compareTo(b.getEnd()) <= 0; a = a.add(4)) {
        Address t;
        try {
          t = a.getNewAddress(mem.getInt(a) & 0xffffffffL);
        } catch (Exception e) {
          continue;
        }
        MemoryBlock tb = mem.getBlock(t);
        if (tb == null || !tb.isExecute()) continue;
        if (getFunctionContaining(t) != null) continue;
        targets.add(t);
      }
    }
    int made = 0;
    for (Address t : targets) {
      if (getFunctionContaining(t) != null) continue;
      if (getInstructionAt(t) == null) new DisassembleCommand(new AddressSet(t), null, true).applyTo(currentProgram, monitor);
      if (getInstructionAt(t) == null) continue;
      if (new CreateFunctionCmd(t).applyTo(currentProgram, monitor)) made++;
    }
    println("functions made from pointers: " + made + " of " + targets.size());
  }
}
