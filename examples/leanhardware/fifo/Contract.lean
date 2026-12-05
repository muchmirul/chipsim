import Workflow
open ChipSim

namespace Contract
/-- The oldest accepted byte is at the head. Pop observes the old occupancy. -/
def machine : Machine (List (BitVec 8)) where
  reset := []
  step q p :=
    if p.rst_n = 0 then [] else if p.ena = 0 then q else
    let remaining := if p.uio.getLsbD 1 then q.drop 1 else q
    if p.uio.getLsbD 0 && remaining.length < 4 then remaining ++ [p.ui] else remaining
  out q _ := observe (q.headD 0) (if q.isEmpty then 4 else if q.length = 4 then 8 else 0) 12
end Contract
