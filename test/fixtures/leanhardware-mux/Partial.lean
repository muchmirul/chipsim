import LeanSpec
open LeanSpec

abbrev Pins := Bool × Bool × Bool

structure Cfg where
  deriving Repr, DecidableEq
structure Ctx where
  steps : List Pins
  deriving Repr, DecidableEq
structure Obs where
  steps : List Bool
  deriving Repr, DecidableEq

def selectedBit (p : Pins) := if p.2.2 then p.2.1 else p.1
def admits (_ : Cfg) (c : Ctx) (o : Obs) := decide (o.steps = c.steps.map selectedBit)
def defaultCfg : Cfg := {}
def ctxUniverse : List Ctx := [⟨[]⟩, ⟨[(false, false, false)]⟩, ⟨[(false, false, true)]⟩,
  ⟨[(false, true, false)]⟩, ⟨[(false, true, true)]⟩, ⟨[(true, false, false)]⟩,
  ⟨[(true, false, true)]⟩, ⟨[(true, true, false)]⟩, ⟨[(true, true, true)]⟩]
def obsUniverse : List Obs := [⟨[]⟩, ⟨[false]⟩, ⟨[true]⟩]
def ctxCost (c : Ctx) := c.steps.length
def legal (_ : Ctx) := true
def ctxJson (c : Ctx) := jobj [("steps", jarr (c.steps.map fun (a, b, s) =>
  jobj [("a", jnat a.toNat), ("b", jnat b.toNat), ("sel", jnat s.toNat)]))]
def ctxLean (c : Ctx) := "(⟨" ++ reprStr c.steps ++ "⟩ : Ctx)"
def obsJson (o : Obs) := jobj [("steps", jarr (o.steps.map fun bit => jobj [("out", jnat bit.toNat)]))]
def «case» : Case Ctx Obs := ⟨ctxUniverse, obsUniverse, legal, ctxCost, ctxJson, ctxLean, obsJson⟩
def properties : List (Property Ctx Obs) := []
