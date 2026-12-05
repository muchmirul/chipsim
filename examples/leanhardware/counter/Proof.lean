import Std.Tactic.BVDecide
import Contract
import Imported
open ChipSim LeanRTL.Symbolic
namespace Proof
abbrev rtl := V2LeanImported.impl
def regs (q : BitVec 8) : Values := [("r0", q.toNat)]

theorem nextCount (q : BitVec 8) (p : Pins) (o : Oracle) :
    rtl.next (regs q) p.values o = regs (Contract.machine.step q p) := by
  simp (config := { decide := true }) [rtl, V2LeanImported.impl, V2LeanImported.core, Module.next, Module.outputs, Module.settle, Module.environment, Module.inputEnv, LeanRTL.cycleEnv, LeanRTL.evalWires, LeanRTL.eval, LeanRTL.Env.lookup, LeanRTL.Env.ofList, List.lookup, regs, Pins.values, Contract.machine, observe]
  apply congrArg BitVec.toNat
  have bound := q.isLt
  have small : q.toNat + 1 < 4294967296 := by omega
  rw [Nat.mod_eq_of_lt small]
  have reset := (by decide +kernel : ∀ x : BitVec 1, x = 0 ∨ x = 1) p.rst_n
  rcases reset with h | h <;> simp [h] <;> rfl

theorem pins (q : BitVec 8) (p : Pins) (o : Oracle) :
    rtl.outputs (regs q) p.values o = Contract.machine.out q p := by
  simp (config := { decide := true }) [rtl, V2LeanImported.impl, V2LeanImported.core, Module.next, Module.outputs, Module.settle, Module.environment, Module.inputEnv, LeanRTL.cycleEnv, LeanRTL.evalWires, LeanRTL.eval, LeanRTL.Env.lookup, LeanRTL.Env.ofList, List.lookup, regs, Pins.values, Contract.machine, observe]

theorem refinement : Refines Contract.machine rtl := by
  refine ⟨by decide +kernel, rfl, by decide +kernel, ?_⟩
  intro initial choices p ps hr
  let q := BitVec.ofNat 8 (initial "r0")
  have hi : rtl.initial initial = regs q := rfl
  have hreset : Contract.machine.step q p = 0 := by simp [Contract.machine, hr]
  unfold rtlTrace
  simp only [hi, nextCount, hreset, pins]
  apply congrArg (List.cons _)
  apply trace_of_steps Contract.machine rtl (fun s r => r = regs s)
  · rintro s _ i o rfl; exact nextCount s i o
  · rintro s _ i o rfl; exact pins s i o
  · rfl
end Proof
