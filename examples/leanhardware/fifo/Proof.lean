import Contract
import Imported
import Std.Tactic.BVDecide
open ChipSim LeanRTL.Symbolic
namespace Proof
set_option maxRecDepth 65536
set_option maxHeartbeats 4000000
set_option linter.unusedSimpArgs false
abbrev rtl := V2LeanImported.impl
abbrev Byte := BitVec 8

structure Ring where
  a : Byte
  b : Byte
  c : Byte
  d : Byte
  rd : BitVec 2
  wr : BitVec 2
  n : BitVec 3

def regs (r : Ring) : Values :=
  [("r0",r.a.toNat), ("r1",r.b.toNat), ("r2",r.c.toNat), ("r3",r.d.toNat),
   ("r4",r.rd.toNat), ("r5",r.wr.toNat), ("r6",r.n.toNat)]

def slot (r : Ring) (idx : BitVec 2) : Byte :=
  if idx = 0 then r.a else if idx = 1 then r.b else if idx = 2 then r.c else r.d

def pop (r : Ring) (p : Pins) := p.ena = 1 && p.uio.getLsbD 1 && r.n != 0
def push (r : Ring) (p : Pins) := p.ena = 1 && p.uio.getLsbD 0 && (r.n != 4 || pop r p)

def advance (r : Ring) (p : Pins) : Ring :=
  if p.rst_n = 0 then { r with rd := 0, wr := 0, n := 0 } else
  let store := fun address old => if push r p && r.wr = address then p.ui else old
  { a := store 0 r.a, b := store 1 r.b, c := store 2 r.c, d := store 3 r.d,
    rd := if pop r p then r.rd + 1 else r.rd,
    wr := if push r p then r.wr + 1 else r.wr,
    n := r.n + (if push r p then 1 else 0) - (if pop r p then 1 else 0) }

def flags (r : Ring) := observe (if r.n = 0 then 0 else slot r r.rd)
  (if r.n = 0 then 4 else if r.n = 4 then 8 else 0) 12

theorem pinLaw (r : Ring) (p : Pins) (o : Oracle) :
    rtl.outputs (regs r) p.values o = flags r := by
  simp (config := { decide := true, maxSteps := 2000000 }) only
    [rtl, V2LeanImported.impl, V2LeanImported.core, Module.next, Module.outputs, Module.settle,
     Module.environment, Module.inputEnv, LeanRTL.cycleEnv, LeanRTL.evalWires, LeanRTL.eval,
     LeanRTL.Env.lookup, LeanRTL.Env.ofList, List.lookup, regs, Pins.values, flags, observe, slot,
     List.map_cons, List.map_nil, List.foldl_cons, List.foldl_nil, List.contains_cons, List.contains_nil,
     List.any_cons, List.any_nil, Bool.false_or, Bool.true_or, Option.getD_some, Option.getD_none,
     Option.isNone_none, List.cons.injEq, Prod.mk.injEq, true_and, and_true, ↓reduceIte,
     String.reduceBEq, Bool.false_eq_true, BitVec.ofNat_toNat, BitVec.setWidth_eq, Nat.reduceAdd,
     Bool.true_eq, BitVec.toNat_inj]
  bv_decide
theorem nextLaw (r : Ring) (p : Pins) (o : Oracle) :
    rtl.next (regs r) p.values o = regs (advance r p) := by
  by_cases h : p.rst_n = 0
  all_goals simp only [advance, h, if_true, if_false, pop, push]
  all_goals simp (config := { decide := true, maxSteps := 2000000 }) only
    [rtl, V2LeanImported.impl, V2LeanImported.core, Module.next, Module.outputs, Module.settle,
     Module.environment, Module.inputEnv, LeanRTL.cycleEnv, LeanRTL.evalWires, LeanRTL.eval,
     LeanRTL.Env.lookup, LeanRTL.Env.ofList, List.lookup, regs, Pins.values, flags, observe, slot,
     List.map_cons, List.map_nil, List.foldl_cons, List.foldl_nil, List.contains_cons, List.contains_nil,
     List.any_cons, List.any_nil, Bool.false_or, Bool.true_or, Option.getD_some, Option.getD_none,
     Option.isNone_none, List.cons.injEq, Prod.mk.injEq, true_and, and_true, ↓reduceIte,
     String.reduceBEq, Bool.false_eq_true, BitVec.ofNat_toNat, BitVec.setWidth_eq, Nat.reduceAdd,
     Bool.true_eq, BitVec.toNat_inj]
  all_goals bv_decide
def queue (r : Ring) : List Byte :=
  [slot r r.rd, slot r (r.rd+1), slot r (r.rd+2), slot r (r.rd+3)].take r.n.toNat

def valid (r : Ring) : Prop := r.n ≤ 4 ∧ r.wr = r.rd + r.n.setWidth 2

theorem validNext (r : Ring) (p : Pins) (h : valid r) : valid (advance r p) := by
  unfold valid at *
  by_cases hr : p.rst_n = 0 <;> simp [advance, hr, pop, push] <;> bv_decide

private theorem rdCases : ∀ x : BitVec 2, x = 0 ∨ x = 1 ∨ x = 2 ∨ x = 3 := by decide +kernel
private theorem countCases : ∀ x : BitVec 3, x ≤ 4 → x = 0 ∨ x = 1 ∨ x = 2 ∨ x = 3 ∨ x = 4 := by decide +kernel
private theorem bitCases : ∀ x : BitVec 1, x = 0 ∨ x = 1 := by decide +kernel

theorem queueNext (r : Ring) (p : Pins) (h : valid r) :
    queue (advance r p) = Contract.machine.step (queue r) p := by
  obtain ⟨hn, hw⟩ := h
  rcases bitCases p.rst_n with hz | hz
  · simp [queue, advance, Contract.machine, hz]
  · rcases bitCases p.ena with he | he
    · simp [queue, advance, Contract.machine, pop, push, hz, he, slot]
    · rcases rdCases r.rd with hd | hd | hd | hd <;>
        rcases countCases r.n hn with hc | hc | hc | hc | hc <;>
        cases hpush : p.uio[0] <;> cases hpop : p.uio[1] <;>
        simp [queue, advance, Contract.machine, slot, pop, push, hw, hd, hc, hz, he, hpush, hpop]

theorem queuePins (r : Ring) (p : Pins) (h : valid r) : flags r = Contract.machine.out (queue r) p := by
  rcases countCases r.n h.1 with hn | hn | hn | hn | hn <;>
    simp [flags, Contract.machine, queue, hn]

theorem refinement : Refines Contract.machine rtl := by
  refine ⟨by decide +kernel, rfl, by decide +kernel, ?_⟩
  intro initial choices p ps hz
  let r : Ring := ⟨BitVec.ofNat 8 (initial "r0"), BitVec.ofNat 8 (initial "r1"),
    BitVec.ofNat 8 (initial "r2"), BitVec.ofNat 8 (initial "r3"),
    BitVec.ofNat 2 (initial "r4"), BitVec.ofNat 2 (initial "r5"), BitVec.ofNat 3 (initial "r6")⟩
  have hi : rtl.initial initial = regs r := rfl
  let rel := fun (q : List Byte) (s : Values) => ∃ t, valid t ∧ queue t = q ∧ regs t = s
  have obs : ∀ q s i o, rel q s → rtl.outputs s (Pins.values i) o = Contract.machine.out q i := by
    rintro _ _ i o ⟨t, hv, rfl, rfl⟩
    exact (pinLaw t i o).trans (queuePins t i hv)
  have resetValid : valid (advance r p) := by simp [valid, advance, hz]
  have resetQueue : queue (advance r p) = Contract.machine.reset := by simp [Contract.machine, queue, advance, hz]
  have resetRel : rel Contract.machine.reset (regs (advance r p)) :=
    ⟨_, resetValid, resetQueue, rfl⟩
  simp only [rtlTrace, hi, nextLaw, obs _ _ p _ resetRel]
  apply congrArg (List.cons _)
  apply trace_of_steps Contract.machine rtl rel _ obs _ _ resetRel
  rintro q s i o ⟨t, hv, rfl, rfl⟩
  exact ⟨_, validNext t i hv, queueNext t i hv, (nextLaw t i o).symm⟩

end Proof
