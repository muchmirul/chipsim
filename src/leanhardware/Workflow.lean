import LeanRTL.Core.Symbolic
import LeanSpec

namespace ChipSim
open LeanRTL.Symbolic

/-- A sample at a rising edge. Outputs are observed after the edge with inputs held. -/
structure Pins where
  ui : BitVec 8
  uio : BitVec 8
  ena : BitVec 1
  rst_n : BitVec 1
  deriving Repr, DecidableEq

def Pins.values (p : Pins) : Values :=
  [("ui_in", p.ui.toNat), ("uio_in", p.uio.toNat), ("ena", p.ena.toNat),
   ("clk", 1), ("rst_n", p.rst_n.toNat)]

abbrev Outputs := List (String × Nat × Nat)
def observe (data bus enable : BitVec 8) : Outputs :=
  [("uo_out", 8, data.toNat), ("uio_out", 8, bus.toNat), ("uio_oe", 8, enable.toNat)]

structure Machine (S : Type) where
  reset : S
  step : S → Pins → S
  out : S → Pins → Outputs

def Machine.trace (m : Machine S) (s : S) : List Pins → List Outputs
  | [] => []
  | p :: ps => let s' := m.step s p; m.out s' p :: m.trace s' ps

def rtlTrace (rtl : Module) (s : Values) (choices : Nat → Oracle) (n : Nat) :
    List Pins → List Outputs
  | [] => []
  | p :: ps =>
    let s' := rtl.next s p.values (choices n)
    rtl.outputs s' p.values (choices n) :: rtlTrace rtl s' choices (n+1) ps

def Refines (m : Machine S) (rtl : Module) : Prop :=
  rtl.cycleValid = true ∧ rtl.core.clock = some "clk" ∧
  rtl.core.regs.all (fun r => !r.negedge) = true ∧
  ∀ (initial : Oracle) (choices : Nat → Oracle) (p : Pins) (ps : List Pins),
    p.rst_n = 0 → rtlTrace rtl (rtl.initial initial) choices 0 (p :: ps) =
      m.out m.reset p :: m.trace m.reset ps

/-- Per-edge lemmas suffice for arbitrary finite traces including later resets. -/
theorem trace_of_steps (m : Machine S) (rtl : Module) (rel : S → Values → Prop)
    (step : ∀ s r p o, rel s r → rel (m.step s p) (rtl.next r p.values o))
    (obs : ∀ s r p o, rel s r → rtl.outputs r p.values o = m.out s p)
    (s : S) (r : Values) (h : rel s r) (choices : Nat → Oracle) (n : Nat)
    (ps : List Pins) : rtlTrace rtl r choices n ps = m.trace s ps := by
  induction ps generalizing s r n with
  | nil => rfl
  | cons p ps ih =>
    have hs := step s r p (choices n) h
    simp only [rtlTrace, Machine.trace, obs _ _ p _ hs, ih _ _ hs _]

end ChipSim
