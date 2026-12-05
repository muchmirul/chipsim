import LeanSpec
open LeanSpec

structure Sample where
  ui : BitVec 8
  uio : BitVec 8
  ena : BitVec 1
  rst_n : BitVec 1
  deriving Repr, DecidableEq

abbrev Outputs := List (String × Nat × Nat)
structure Cfg where
  deriving Repr, DecidableEq
structure Ctx where
  steps : List Sample
  deriving Repr, DecidableEq
structure Obs where
  steps : List Outputs
  deriving Repr, DecidableEq

namespace StateSpec

abbrev State := List (BitVec 8)

def advance (q : State) (p : Sample) : State :=
  if p.rst_n = 0 then [] else if p.ena = 0 then q else
  let retained := if p.uio.getLsbD 1 then q.drop 1 else q
  if p.uio.getLsbD 0 && retained.length < 4 then retained ++ [p.ui] else retained

def matchesPins (q : State) (_ : Sample) (o : Outputs) :=
  decide (o = [("uo_out", 8, (q.headD 0).toNat),
               ("uio_out", 8, (if q.isEmpty then 4 else if q.length = 4 then 8 else 0 : BitVec 8).toNat),
               ("uio_oe", 8, 12)])

def initial : State := []


def checkTrace : State → List Sample → List Outputs → Bool
  | _, [], [] => true
  | s, p :: ps, o :: os =>
    let next := advance s p
    matchesPins next p o && checkTrace next ps os
  | _, _, _ => false
end StateSpec

def admits (_ : Cfg) (c : Ctx) (o : Obs) := StateSpec.checkTrace StateSpec.initial c.steps o.steps
def defaultCfg : Cfg := {}
def resetSample : Sample := ⟨0, 0, 1, 0⟩
def activeSample : Sample := ⟨91, 3, 1, 1⟩
def readPins (d b e : Nat) : Outputs := [("uo_out", 8, d), ("uio_out", 8, b), ("uio_oe", 8, e)]
def resetOut := readPins 0 4 12
def activeOut := readPins 91 0 12
def ctxUniverse : List Ctx := [⟨[]⟩, ⟨[resetSample]⟩, ⟨[resetSample, activeSample]⟩]
def obsUniverse : List Obs := [⟨[]⟩, ⟨[resetOut]⟩, ⟨[resetOut, activeOut]⟩, ⟨[activeOut, resetOut]⟩]
def ctxCost (c : Ctx) := c.steps.length
def legal (c : Ctx) := c.steps.head?.all fun p => p.rst_n == 0
def ctxJson (c : Ctx) := jobj [("steps", jarr (c.steps.map fun p => jobj
  [("ui_in", jnat p.ui.toNat), ("uio_in", jnat p.uio.toNat), ("ena", jnat p.ena.toNat),
   ("rst_n", jnat p.rst_n.toNat)]))]
def ctxLean (c : Ctx) := "(⟨[" ++ String.intercalate ", " (c.steps.map fun p =>
  "⟨" ++ String.intercalate ", " [jnat p.ui.toNat, jnat p.uio.toNat, jnat p.ena.toNat, jnat p.rst_n.toNat] ++ "⟩") ++ "]⟩ : Ctx)"
def obsJson (o : Obs) := jobj [("steps", jarr (o.steps.map fun pins =>
  jobj (pins.map fun (n, _, v) => (n, jnat v))))]
def «case» : Case Ctx Obs := ⟨ctxUniverse, obsUniverse, legal, ctxCost, ctxJson, ctxLean, obsJson⟩

def prop_edgeWitness : Property Ctx Obs where
  name := "edgeWitness"
  ante := fun c => c.steps == [resetSample, activeSample]
  holds := fun _ o => o.steps == [resetOut, activeOut]
def properties : List (Property Ctx Obs) := [prop_edgeWitness]
