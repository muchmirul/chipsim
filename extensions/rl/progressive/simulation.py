"""Run bounded public or private traces with the pinned, isolated P0 simulator."""

import re

from chipsim_rl.episode import require
from chipsim_rl.workbench import Infrastructure, digest, sha
from curriculum.sandbox import simulate

from .oracle import reference, valid_rows


def validate_edit(d, path, text):
    require(path in d.editable, "read-only file")
    header = d.files[path].split("\n", 1)[0]
    require(
        isinstance(text, str)
        and text.isascii()
        and len(text) <= 8192
        and text.startswith(header + "\n"),
        "keep the module header and file size limit",
    )
    body = re.sub(r"//[^\n]*", "", text[len(header) :]).strip()
    require(body.endswith("endmodule"), "expected endmodule")
    body = body[:-9]
    # No hierarchical references, timing/delay controls, system tasks, file
    # access, directives, extra modules or calls into a monitor. Docker is still
    # mandatory. Solver text never enters any native host tool.
    require(
        "/*" not in body
        and not re.search(
            r"\b(module|endmodule|primitive|endprimitive|interface|initial|final|program|bind|force|release|import|export|forever|while|task|function|fork|specify|wait|repeat|for|generate|class|package|config|bench|alias|event|defparam)\b",
            body,
        )
        and re.fullmatch(r"[\w\s'()\[\]{}:;,@+*/%<>=&|^~!?-]+", body) is not None,
        "unsupported construct. Use the bounded RTL subset and positional connections",
    )
    rest = re.sub(r"@\s*\(\s*posedge\s+clk\s*\)", "", body) if d.clocked else body
    require("@" not in rest, "only positive edges of clk are supported")
    if d.family == "integration":
        wiring(body)


def wiring(body):
    """The two components must perform the work. The editable top is wiring only."""
    name = r"[a-zA-Z_]\w*"
    wires = []
    components = {}
    for item in body.split(";"):
        statement = item.strip()
        if not statement:
            continue
        if m := re.fullmatch(rf"wire\s+({name}(?:\s*,\s*{name})*)", statement):
            wires.extend(n.strip() for n in m[1].split(","))
            continue
        m = re.fullmatch(rf"(decode|store)\s+{name}\s*\(([^()]*)\)", statement)
        require(m and m[1] not in components, "use one decoder and one store only")
        components[m[1]] = [n.strip() for n in m[2].split(",")]
    require(
        len(wires) == len(set(wires)) == 2 and len(components) == 2,
        "declare two internal wires and connect both modules",
    )
    decoder = components["decode"]
    store = components["store"]
    require(
        len(decoder) == len(store) == 6
        and set(decoder[:4]) <= {"sel", "en", "wr", "addr"}
        and set(decoder[4:]) == set(wires) == set(store[2:4])
        and set(store[:2]) == {"clk", "rst"}
        and store[4:] == ["din", "q"],
        "use only the top inputs, the two control wires, and the store output",
    )


def monitor(d, rows):
    valid_rows(d, rows, 4096)
    lines = ["module bench;"]
    if d.clocked:
        lines.append("reg clk=0;")
    for kind, signals in (("reg", d.inputs), ("wire", d.before | d.after)):
        lines.extend(f"{kind} [{w - 1}:0] {n};" for n, w in signals.items())
    lines.extend(["dut candidate(.*);", "initial begin"])

    def sample(pins):
        if pins:
            lines.append(
                '$display("'
                + " ".join(["%b"] * len(pins))
                + '",'
                + ",".join(pins)
                + ");"
            )

    for row in rows:
        lines.append(
            " ".join(f"{k}={width}'d{row[k]};" for k, width in d.inputs.items())
            + " #2;"
        )
        sample(d.before)
        if d.clocked:
            lines.append("clk=1; #2;")
        sample(d.after)
        if d.clocked:
            lines.append("clk=0; #2;")
    lines.extend(['$display("END"); $finish; end', "endmodule"])
    return "\n".join(lines) + "\n"


def decode(d, rows, raw):
    tokens = raw.split()
    outputs = d.before | d.after
    if len(tokens) != len(outputs) * len(rows) + 1 or tokens[-1] != "END":
        raise Infrastructure("incomplete sample trace")
    it = iter(tokens)
    result = []
    for _ in rows:
        frame = {}
        for name, width in outputs.items():
            bits = next(it)
            if len(bits) != width or not re.fullmatch("[01xz]+", bits):
                raise Infrastructure("invalid sample width or value")
            frame[name] = int(bits, 2) if not set(bits) & set("xz") else bits
        result.append(frame)
    return result


def evaluate(d, seed, files, rows, bench, raw):
    base = {
        "manifest": digest(files),
        "stimulus": digest(rows),
        "monitor": sha(bench.encode()),
        "raw": raw,
    }
    if "error" in raw:
        return {
            **base,
            "passed": False,
            "first": None,
            "error": raw["error"],
            "matching": [],
        }
    expected = reference(d, seed, rows)
    actual = decode(d, rows, raw["raw"])
    first = None
    matching = []
    for i, (want, saw) in enumerate(zip(expected, actual, strict=True)):
        matching.append(want == saw)
        if not matching[-1] and first is None:
            pin = next(n for n in d.before | d.after if want[n] != saw[n])
            first = {
                "step": i,
                "phase": "before" if pin in d.before else "after",
                "signal": pin,
                "expected": want[pin],
                "actual": saw[pin],
            }
    return {**base, "passed": first is None, "matching": matching, "first": first}


def batch(d, seed, image, checks, recorded=None):
    cases = []
    for files, rows in checks:
        require(files.keys() == d.files.keys(), "source manifest changed")
        for path in d.editable:
            validate_edit(d, path, files[path])
        # File boundaries and source order are fixed by the assignment.
        source = "\n".join(files[name] for name in d.files)
        cases.append([source, monitor(d, rows)])
    records = (
        simulate(image, cases) if recorded is None else [r["raw"] for r in recorded]
    )
    if not isinstance(records, list) or len(records) != len(cases):
        raise Infrastructure("missing simulator outcomes")
    return [
        evaluate(d, seed, files, rows, bench, record)
        for (files, rows), (_, bench), record in zip(
            checks, cases, records, strict=True
        )
    ]
