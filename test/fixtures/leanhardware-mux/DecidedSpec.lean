import LeanSpec
structure Stim where
  steps : List (Bool × Bool × Bool)
structure Observation where
  steps : List Bool
def decidedSpec := ()
def selectedBit (i : Bool × Bool × Bool) := if i.2.2 then i.2.1 else i.1
def admits (_ : Unit) (c : Stim) (o : Observation) := decide (o.steps = c.steps.map selectedBit)
