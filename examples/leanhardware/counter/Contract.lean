import Workflow
open ChipSim

namespace Contract
def machine : Machine (BitVec 8) where
  reset := 0
  step q p := if p.rst_n = 0 then 0 else if p.ena = 1 then q + 1 else q
  out q p := observe q (p.ui ^^^ p.uio) 255
end Contract
