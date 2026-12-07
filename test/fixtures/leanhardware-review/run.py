"""Surface a FIFO ambiguity through the CLI and check the owner's recorded resolution."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[3]
FIFO = ROOT / "examples/leanhardware/fifo"


def main():
    with tempfile.TemporaryDirectory(prefix="chipsim-fifo-review-") as tmp:
        work = Path(tmp)
        approved = json.loads((FIFO / "requirements.json").read_text())
        draft = json.loads(json.dumps(approved))
        question = "When push and pop arrive together on an empty FIFO, which request takes effect first?"
        resolved = ("Pop an existing oldest byte, then append ui_in if space exists. "
                    "Full simultaneous pop/push replaces the head at the tail. "
                    "Empty simultaneous requests leave one newly enqueued byte.")
        ambiguous = ("For a nonempty FIFO, pop an existing oldest byte, then append ui_in if space exists. "
                     "Full simultaneous pop/push replaces the head at the tail.")
        assert resolved in draft["requirements"]["QUEUE"]
        draft["requirements"]["QUEUE"] = draft["requirements"]["QUEUE"].replace(resolved, ambiguous)
        draft["questions"] = [question]
        requirements = work / "requirements.json"
        requirements.write_text(json.dumps(draft))

        cli = ["node", ROOT / "scripts/chipsim.mjs", "leanhardware", "author",
               "--case", "fifo_review", "--work", work / "case", "--stage"]
        subprocess.run([*cli, "new", "--requirements", requirements], check=True, stdout=sys.stderr)
        prose = (work / "case/requirements.txt").read_text()
        assert prose.endswith("OPEN_QUESTION_1: " + question + "\n")
        case = work / "case/upstream/data/part1/local/fifo_review/base"
        authored = case / "authored/round1"
        shutil.copytree(FIFO / "stage1", authored)
        extraction = json.loads((authored / "extraction.json").read_text())
        texts = {**draft["requirements"], **{f"ASSUMPTION_{i}": v
                 for i, v in enumerate(draft["assumptions"], 1)}}
        for clause in extraction["clauses"]:
            text = texts[clause["id"]]
            offset = prose.index(text)
            clause.update(text=text, reading=text, span=[offset, offset + len(text)])
        offset = prose.index(question)
        extraction["clauses"].append({
            "id": "OPEN_QUESTION_1", "kind": "concurrency", "text": question,
            "reading": "Empty simultaneous push/pop can be ordered either way.",
            "span": [offset, offset + len(question)], "status": "choice", "choice_id": "K1",
        })
        extraction["choices"] = [{
            "id": "K1", "name": "emptyOrder", "basis": ["OPEN_QUESTION_1"], "default": "popFirst",
            "candidates": [
                {"tag": "popFirst", "reading": "Pop sees an empty FIFO. Push leaves one byte."},
                {"tag": "pushFirst", "reading": "Push adds a byte. Pop consumes it on the same edge."},
            ],
        }]
        extraction["properties"] = []
        (authored / "extraction.json").write_text(json.dumps(extraction))
        path = authored / "Partial.lean"
        partial = path.read_text().split("def prop_edgeWitness")[0]
        partial = partial.replace("structure Cfg where", """inductive KemptyOrder where
  | popFirst | pushFirst
  deriving Repr, DecidableEq
structure Cfg where
  c_emptyOrder : KemptyOrder := .popFirst""")
        partial = partial.replace("advance (q : State)", "advance (cfg : Cfg) (q : State)")
        partial = partial.replace("  let retained :=", """  if cfg.c_emptyOrder == .pushFirst && q.isEmpty && p.uio.getLsbD 0 && p.uio.getLsbD 1
    then [] else
  let retained :=""")
        partial = partial.replace("def checkTrace : State", "def checkTrace (cfg : Cfg) : State")
        partial = partial.replace("advance s p", "advance cfg s p")
        partial = partial.replace("checkTrace next", "checkTrace cfg next")
        partial = partial.replace("checkTrace StateSpec.initial", "checkTrace cfg StateSpec.initial")
        partial = partial.replace("def admits (_ : Cfg)", "def admits (cfg : Cfg)")
        partial = partial.replace("[resetOut, activeOut]", "[resetOut, resetOut]⟩, ⟨[resetOut, activeOut]")
        path.write_text(partial + "def properties : List (Property Ctx Obs) := []\n")

        result = json.loads(subprocess.check_output([*cli, "review"], text=True))
        assert len(result["witnesses"]) == 1, result
        witness = result["witnesses"][0]
        assert witness["kind"] == "ambiguity" and witness["discriminating"], witness
        assert witness["certificate"] == {"legal": True, "separation": True, "disjoint": True}
        assert witness["ctx"]["steps"] == [
            {"ui_in": 0, "uio_in": 0, "ena": 1, "rst_n": 0},
            {"ui_in": 91, "uio_in": 3, "ena": 1, "rst_n": 1},
        ]
        predictions = witness["predicted"]
        assert predictions["emptyOrder:popFirst"][0]["steps"][-1] == {
            "uo_out": 91, "uio_out": 0, "uio_oe": 12,
        }
        assert predictions["emptyOrder:pushFirst"][0]["steps"][-1] == {
            "uo_out": 0, "uio_out": 4, "uio_oe": 12,
        }
        review = json.loads((FIFO / "review.json").read_text())
        for name, key in (("Contract.lean", "contractSha256"), ("requirements.json", "requirementsSha256")):
            assert review[key] == hashlib.sha256((FIFO / name).read_bytes()).hexdigest()
        assert review["status"] == "approved" and not approved["questions"]
        assert resolved in approved["requirements"]["QUEUE"]
        print(json.dumps({"witness": witness, "approvedReading": "popFirst", "approval": review}, indent=2))


if __name__ == "__main__":
    main()
