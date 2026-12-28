"""The simulator receives only the submitted HDL and a stimulus monitor. No host mounts."""

import json
import re
import subprocess
import sys
from pathlib import Path

from chipsim_rl.workbench import Infrastructure, digest, encode, sha

from .designs import DESIGNS
from .oracle import mismatch, valid_rows

IMAGE = "chipsim-rl-grader:debian-v1"
ROOT = Path(__file__).resolve().parent


def pins():
    try:
        result = subprocess.run(
            ["docker", "image", "inspect", "--format", "{{.Id}}", IMAGE],
            capture_output=True,
            timeout=10,
            check=True,
            text=True,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        raise Infrastructure(f"unavailable Docker grader {IMAGE}") from exc
    files = [
        *ROOT.glob("*.py"),
        *ROOT.glob("bank.*"),
        ROOT.parent / "run.py",
        ROOT.parent / "solver.ts",
        ROOT.parent / "Grader.Dockerfile",
        ROOT.parent / "chipsim_rl/episode.py",
        ROOT.parent / "chipsim_rl/workbench.py",
    ]
    return {
        "image": result.stdout.strip(),
        "python": sys.version.split()[0],
        "implementation": digest(
            {str(p.relative_to(ROOT.parent)): sha(p.read_bytes()) for p in files}
        ),
    }


def valid_source(family, text):
    header = DESIGNS[family].header
    if (
        not isinstance(text, str)
        or not text.isascii()
        or len(text) > 16384
        or not text.startswith(header)
    ):
        return False
    body = re.sub(r"//[^\n]*", "", text[len(header) :]).strip()
    if not body.endswith("endmodule"):
        return False
    body = body[:-9]
    return (
        not re.search(
            r"\b(module|endmodule|primitive|interface|initial|final|program|bind|force|release|import|export|forever|while|task|function|fork|specify|wait)\b",
            body,
        )
        and "/*" not in body
        and re.fullmatch(r"[\w\s'()\[\]{}:;,@+*/%<>=&|^~!?-]+", body) is not None
    )


def monitor(family, rows):
    design = DESIGNS[family]
    signals = design.before | design.after
    declarations = ["module bench;", "reg clk = 0;"]
    for kind, fields in (("reg", design.inputs), ("wire", signals)):
        declarations.extend(f"{kind} [{w - 1}:0] {k};" for k, w in fields.items())
    declarations += ["dut candidate(.*);", "initial begin"]

    def sample(fields):
        if fields:
            return (
                '$display("'
                + " ".join(["%h"] * len(fields))
                + '",'
                + ",".join(fields)
                + ");"
            )
        return ""

    for row in rows:
        assignments = " ".join(
            f"{k} = {w}'h{v:x};" for (k, w), v in zip(design.inputs.items(), row)
        )
        declarations.append(
            f"{assignments} #2; {sample(design.before)} clk=1; #2; {sample(design.after)} clk=0; #2;"
        )
    return "\n".join(declarations + ["$finish; end", "endmodule"])


# Runs as an unprivileged user with an empty, bounded tmpfs. No network or shell.
RUNNER = """
import json,subprocess,sys
from pathlib import Path
def run(pair):
    for path,text in zip(('dut.sv','bench.sv'),pair):
        Path(path).write_text(text)
    for phase,args in [('compile',['iverilog','-g2012','-s','bench','-o','sim','dut.sv','bench.sv']),('simulate',['vvp','sim'])]:
        try:
            p=subprocess.run(args,stdin=subprocess.DEVNULL,capture_output=True,timeout=4)
        except subprocess.TimeoutExpired:
            raise RuntimeError(phase+' time limit')
        if p.returncode:
            if p.returncode<0 or phase!='compile':
                raise RuntimeError('simulator stopped')
            return {'error':p.stderr[:512].decode(errors='replace') or 'compile error'}
    return {'raw':p.stdout.decode()}
print(json.dumps([run(p) for p in json.load(sys.stdin)]))
"""


def simulate(image, cases):
    try:
        run = subprocess.run(
            [
                "docker",
                "run",
                "--rm",
                "-i",
                "--pull=never",
                "--network=none",
                "--read-only",
                "--user=65534:65534",
                "--cap-drop=ALL",
                "--security-opt=no-new-privileges",
                "--pids-limit=48",
                "--memory=256m",
                "--cpus=1",
                "--tmpfs=/tmp:rw,noexec,nosuid,size=32m",
                "-w",
                "/tmp",
                image,
                "timeout",
                "30",
                "python",
                "-I",
                "-B",
                "-c",
                RUNNER,
            ],
            input=encode(cases),
            capture_output=True,
            check=False,
            timeout=40,
        )
        if run.returncode:
            raise Infrastructure(
                "Docker or simulator failed: "
                + run.stderr[:200].decode(errors="replace")
            )
        results = json.loads(run.stdout)
        return results
    except (OSError, subprocess.SubprocessError, ValueError) as exc:
        raise Infrastructure("simulator unavailable") from exc


def evaluate(family, source, rows, raw):
    bench = monitor(family, rows)
    entry = {
        "rtl": sha(source.encode()),
        "monitor": sha(bench.encode()),
        "stimulus": digest(rows),
        "raw": raw,
    }
    if "error" in raw:
        entry.update(passed=False, witness=raw)
        return entry
    samples = decode(family, rows, raw)
    failure = mismatch(family, rows, samples)
    entry.update(passed=failure is None, witness=failure)
    return entry


def decode(family, rows, raw):
    design = DESIGNS[family]
    names = list(design.before) + list(design.after)
    tokens = raw["raw"].split()
    if len(tokens) != len(names) * len(rows):
        raise Infrastructure("incomplete cycle samples")

    def value(t):
        if not re.fullmatch(r"[0-9A-Fa-fxXzZ]+", t):
            raise Infrastructure("invalid simulator sample")
        return t.lower() if re.search("[xXzZ]", t) else int(t, 16)

    samples = [
        dict(zip(names, map(value, tokens[i : i + len(names)])))
        for i in range(0, len(tokens), len(names))
    ]
    return samples


class Engine:
    """Record Icarus evidence or recompute every decision from saved samples."""

    def __init__(self, image, recorded=None):
        self.image = image
        self.records = []
        self.saved = recorded

    def run(self, family, cases, robust=False):
        for source, rows in cases:
            if not valid_source(family, source) or not valid_rows(family, rows, robust):
                raise ValueError("invalid design or stimulus")
        if self.saved is None:
            results = simulate(self.image, [[s, monitor(family, r)] for s, r in cases])
        else:
            i = len(self.records)
            results = [item["raw"] for item in self.saved[i : i + len(cases)]]
        if (
            not isinstance(results, list)
            or len(results) != len(cases)
            or any(
                not isinstance(r, dict)
                or set(r) not in ({"raw"}, {"error"})
                or not isinstance(next(iter(r.values())), str)
                for r in results
            )
        ):
            if self.saved is not None:
                raise ValueError("missing archived case")
            raise Infrastructure("incomplete simulator batch")
        records = [evaluate(family, s, r, raw) for (s, r), raw in zip(cases, results)]
        self.records.extend(records)
        return records
