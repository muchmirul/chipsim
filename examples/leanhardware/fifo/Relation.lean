import DecidedSpec
import Workflow

namespace Reviewed
def sample (p : ChipSim.Pins) : Sample := ⟨p.ui, p.uio, p.ena, p.rst_n⟩
def context (ps : List ChipSim.Pins) : Ctx := ⟨ps.map sample⟩
def observation (os : List ChipSim.Outputs) : Obs := ⟨os⟩
def accepts (ps : List ChipSim.Pins) (os : List ChipSim.Outputs) :=
  admits decidedSpec (context ps) (observation os)
end Reviewed
