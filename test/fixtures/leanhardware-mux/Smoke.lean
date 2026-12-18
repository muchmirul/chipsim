import HandoffContract
import Imported
import FrozenContract
open FrozenRefinement
open SpecIR.Gen

theorem selected_ok (x : Bool × Bool × Bool) : selected x = selectedBit x := by
  rcases x with ⟨a,b,s⟩
  cases a <;> cases b <;> cases s <;> rfl

theorem handoff_exact : HandoffContract.Exact := by
  intro xs ys
  simp [admits, show selected = selectedBit from funext selected_ok]

theorem imported_checks : FrozenContract.valid V2LeanImported.impl = true := by decide +kernel

abbrev rtl := V2LeanImported.impl
def outLaw (i : In) (o : LeanRTL.Symbolic.Oracle) : Prop :=
  OutputsRefine (SpecIR.Gen.spec.machine.out () i)
    (symbolicOutputs (rtl.outputs [] (inputValues SpecIR.Gen.spec i) o))

theorem bitPins (i : In) (o : LeanRTL.Symbolic.Oracle) :
    outLaw (FrozenContract.normalizeInput i) o := by
  rcases i with ⟨a,b,s⟩
  simp only [FrozenContract.normalizeInput, Nat.reducePow]
  rcases Nat.mod_two_eq_zero_or_one a with ha|ha <;>
    rcases Nat.mod_two_eq_zero_or_one b with hb|hb <;>
    rcases Nat.mod_two_eq_zero_or_one s with hs|hs <;>
    rw [ha,hb,hs] <;> exact .cons ⟨rfl,rfl,rfl⟩ .nil

theorem frozen_refinement : FrozenRefinement.Refines FrozenContract.spec
    (FrozenContract.model V2LeanImported.impl) := by
  apply Certificate.refines
  refine ⟨rfl, fun _ r => r = [], ?_, ?_, ?_⟩
  · intro o
    rfl
  · rintro _ r i o rfl
    rfl
  · rintro s r i o rfl
    exact bitPins i o

#print axioms handoff_exact
#print axioms frozen_refinement
