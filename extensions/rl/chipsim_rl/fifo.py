"""Development task. The private monitor emits samples, never a score."""

import random
import re
from collections import deque

from .workbench import EXAMPLE, RTL, TB, Infrastructure, project_files

TASK = "fifo-stall-v1"
GOAL = (
    "Repair rv_fifo.sv. Reproduce the stall failure, inspect trace, edit only the RTL, "
    "simulate again and submit the passing job. Active-high synchronous reset masks "
    "transfers and clears occupancy. Sample valid && ready at rising edges. No empty "
    "bypass. At full allow replacement on a dequeue. Hold stalled data stable. "
    "Support widths 1..16 and power-of-two depths 2..8."
)
ACTIONS = {
    "read": [],
    "simulate": [],
    "trace": [],
    "logs": [],
    "edit": ["text"],
    "submit": ["job", "report"],
    "finish": [],
}


def reference():
    return (EXAMPLE / RTL).read_text()


def faulty():
    return (
        reference()
        .replace("wire pop =", "reg stalled;\n    wire pop =")
        .replace("rd_ptr <= 0;", "stalled <= 0;\n            rd_ptr <= 0;")
        .replace(
            "if (pop) rd_ptr",
            "stalled <= out_valid && !out_ready;\n"
            "            if (pop && !stalled) rd_ptr",
        )
    )


def public_files():
    # Sample before the rising edge. Preserve these values even on a failing job.
    bench = (
        (EXAMPLE / TB)
        .read_text()
        .replace(
            "cycles = cycles + 1;",
            """cycles = cycles + 1;
            if (DEPTH == 2 && cycles <= 16)
                $display("EDGE %0d %b %b %b %b %h %h %0d", cycles, rst, in_valid,
                         in_ready, out_ready, in_data, out_data, level);""",
        )
    )
    return project_files(faulty(), bench)


def trace(log):
    # A failed managed job repeats stdout in its diagnostic. Keep one copy.
    stdout = log.partition("[regress result stderr]")[0]
    stdout = stdout.replace("\n[regress simulate stdout] ", "")
    return {
        "columns": "cycle rst in_valid in_ready out_ready in_data out_data level",
        "samples": [line for line in stdout.splitlines() if line.startswith("EDGE ")][
            :16
        ],
    }


def validate_rtl(text):
    # Only the body of this small synthesizable module may change. This lexical
    # policy is defense in depth. Run untrusted workloads in disposable sandboxes.
    if not isinstance(text, str) or not 0 < len(text) <= 16384 or not text.isascii():
        return False
    body = re.sub(r"//[^\n]*", "", text).strip()
    header = re.sub(r"//[^\n]*", "", reference()).strip().split(");", 1)[0] + ");"
    if not body.startswith(header) or not body.endswith("endmodule"):
        return False
    body = body[len(header) : -len("endmodule")]
    return (
        re.fullmatch(r"[\w\s'()\[\]{}:;,@+*/%<>=&|^~!?-]+", body) is not None
        and "/*" not in body
        and not re.search(
            r"\b(module|endmodule|initial|final|force|release|bind|import|export|"
            r"forever|while|fork|wait|always_latch|primitive|specify|task|function)\b",
            body,
        )
    )


def vectors(seed, width, depth):
    rng = random.Random(seed + width)
    mask = (1 << width) - 1

    def transfer(push, ready, reset=0):
        return reset, push, ready, rng.randrange(mask + 1)

    yield transfer(1, 1, 1)
    yield transfer(0, 1)
    for i in range(depth):
        yield 0, 1, 0, i & mask
    for _ in range(4):
        yield transfer(1, 0)
    for _ in range(depth * 4):
        yield transfer(1, 1)
    yield transfer(1, 0, 1)
    yield transfer(1, 1)
    for _ in range(96):
        yield transfer(rng.randrange(2), rng.randrange(2), int(rng.randrange(31) == 0))
    for _ in range(depth + 1):
        yield transfer(0, 1)


CONFIGS = [(8, 4), (3, 2), (16, 8)]


def private_files(source, seed):
    parts = []
    for width, depth in CONFIGS:
        inputs = "\n".join(
            f"drive({r},{v},{a},{d});" for r, v, a, d in vectors(seed, width, depth)
        )
        parts.append(f"""
module probe{width}(output reg done = 0);
    reg clk=0, rst=1, in_valid=0, out_ready=0;
    reg [{width - 1}:0] in_data=0;
    wire in_ready, out_valid;
    wire [{width - 1}:0] out_data;
    wire [$clog2({depth}):0] level;
    rv_fifo #(.WIDTH({width}), .DEPTH({depth})) dut(.*);
    integer n=0;
    task drive(input reg r,v,a, input reg [{width - 1}:0] d);
      begin
        rst=r; in_valid=v; out_ready=a; in_data=d; #2;
        $display("S %0d %0d %b %b %h %0d", {width}, n, in_ready, out_valid, out_data, level);
        clk=1; #2; clk=0; #2; n=n+1;
      end
    endtask
    initial begin
        {inputs}
        done=1;
    end
endmodule""")
    instances = "\n".join(f"wire d{w}; probe{w} p{w}(d{w});" for w, _ in CONFIGS)
    done = " && ".join(f"d{w}" for w, _ in CONFIGS)
    parts.append(f"""module fifo_tb;
    {instances}
    initial begin
        $dumpfile("trace.vcd"); $dumpvars(1, fifo_tb);
        wait({done}); $finish;
    end
endmodule""")
    return project_files(source, "\n".join(parts), private=True)


def witness(seed, log):
    """Compute expectations outside Icarus using only primary inputs and a queue."""
    samples = {}
    # The managed logger prefixes stdout chunks, sometimes mid-record.
    stream = log.replace("\n[regress simulate stdout] ", "").replace(
        "[regress simulate stdout] ", ""
    )
    for line in re.split(r"\n|(?=S \d+ )|(?=\./tb/)", stream):
        match = re.search(r"(?:^|\] )S (\d+) (\d+) (\S+) (\S+) (\S+) (\S+)$", line)
        if match:
            width, index, *actual = match.groups()
            key = int(width), int(index)
            if key in samples:
                raise Infrastructure("duplicate private sample")
            samples[key] = actual
    for width, depth in CONFIGS:
        queue = deque()
        for n, (rst, valid, ready, data) in enumerate(vectors(seed, width, depth)):
            actual = samples.pop((width, n), None)
            if actual is None:
                raise Infrastructure("missing private sample")
            out_valid = not rst and bool(queue)
            in_ready = not rst and (len(queue) < depth or ready)
            expected = [
                str(int(in_ready)),
                str(int(out_valid)),
                f"{queue[0]:x}" if out_valid else None,
                str(len(queue)) if n else None,
            ]
            actual[2] = actual[2].lstrip("0") or "0"
            for field, want, got in zip(
                ("in_ready", "out_valid", "out_data", "level"), expected, actual
            ):
                if want is not None and want != got:
                    return {
                        "width": width,
                        "depth": depth,
                        "cycle": n,
                        "signal": field,
                        "expected": want,
                        "actual": got,
                    }
            if rst:
                queue.clear()
            else:
                if ready and out_valid:
                    queue.popleft()
                if valid and in_ready:
                    queue.append(data)
    if samples:
        raise Infrastructure("extra private samples")
    return None
