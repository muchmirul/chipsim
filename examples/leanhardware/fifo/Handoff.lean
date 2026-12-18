import Relation
import Contract
open ChipSim

namespace Handoff

private theorem traceFrom (s : StateSpec.State) (ps : List Pins) (os : List ChipSim.Outputs) :
    StateSpec.checkTrace s (ps.map Reviewed.sample) os = true ↔ os = Contract.machine.trace s ps := by
  have step (q : StateSpec.State) (p : Pins) :
      StateSpec.advance q (Reviewed.sample p) = Contract.machine.step q p := rfl
  have pins (q : StateSpec.State) (p : Pins) (o : ChipSim.Outputs) :
      StateSpec.matchesPins q (Reviewed.sample p) o = true ↔ o = Contract.machine.out q p :=
    decide_eq_true_iff
  induction ps generalizing s os with
  | nil => cases os <;> simp [StateSpec.checkTrace, Machine.trace]
  | cons p ps ih =>
    cases os <;> simp [StateSpec.checkTrace, Machine.trace, pins, step, ih]

theorem exactTrace (ps : List Pins) (os : List ChipSim.Outputs) :
    Reviewed.accepts ps os = true ↔ os = Contract.machine.trace Contract.machine.reset ps :=
  traceFrom _ ps os

theorem resetStep (p : Pins) (h : p.rst_n = 0) :
    Contract.machine.step Contract.machine.reset p = Contract.machine.reset := by
  simp [Contract.machine, h]

theorem witness : Reviewed.accepts [{ ui := 0, uio := 0, rst_n := 0, ena := 1 }, { ui := 91, uio := 3, rst_n := 1, ena := 1 }]
    [observe 0 4 12, observe 91 0 12] = true := by decide +kernel

end Handoff
