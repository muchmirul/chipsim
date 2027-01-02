"""Author-controlled starter RTL and independently testable injected changes."""

from dataclasses import dataclass
from textwrap import dedent

from chipsim_rl.episode import require

FAMILIES = {
    "expression": (1, "Combinational bit-vector composition"),
    "saturate": (1, "Unsigned addition with saturation and overflow"),
    "sequence": (2, "Enabled overlapping sequence detector"),
    "fifo": (3, "Backpressured FIFO with full replacement"),
    "arbiter": (3, "Round-robin arbitration under stalls"),
    "pipeline": (3, "Two-stage pipeline with bubbles, hold and flush"),
    "memory": (3, "Masked register array with write-through reads"),
    "integration": (4, "Three-file peripheral and bus integration"),
    "regression": (5, "Localize a repository regression or retain a correct design"),
    "share": (6, "Area-constrained equivalent architecture selection"),
}
ARCHITECTURES = {
    "parallel": "((a + b) & {W{~sel}}) | ((a + c) & {W{sel}})",
    "shared": "a + (sel ? c : b)",
    "exclusive": "a ^ (sel ? c : b)",
    "swapped": "a + (sel ? b : c)",
}


@dataclass
class Design:
    family: str
    width: int
    inputs: dict
    before: dict
    after: dict
    goal: str
    files: dict
    faults: tuple
    editable: tuple
    dependencies: dict

    def variant(self, fault):
        sources = self.files.copy()
        if fault is not None:
            name, good, bad = self.faults[fault]
            assert sources[name].count(good) == 1
            sources[name] = sources[name].replace(good, bad)
        return sources

    def coverage_fault(self):
        """Separate experiment control that must survive every visible example."""
        name, old, new = {
            "expression": ("dut.sv", "assign y = ", "assign y = (a == b && a != 0) ^ "),
            "saturate": ("dut.sv", "overflow = ", "overflow = (!a && b != 0) || "),
            "sequence": ("dut.sv", "if (en) case", "if (en || matched == 0) case"),
            "fifo": (
                "dut.sv",
                "count < 2 || pop",
                "(count < 2 || pop) && !(pop && push && count == 0)",
            ),
            "arbiter": ("dut.sv", "ack && grant != 0", "ack"),
            "pipeline": ("dut.sv", "din + 1 : 0", "din + 1 : din"),
            "memory": (
                "dut.sv",
                "mem[wr] <= next_value",
                "if (wr != 0) mem[wr] <= next_value",
            ),
            "integration": ("dut.sv", "decoder(sel,en", "decoder(en,en"),
            "regression": ("events.sv", "!mask && !clear", "!(mask ^ clear)"),
            "share": ("dut.sv", "sel ? c : b", "sel && c != 0 ? c : b"),
        }[self.family]
        sources = self.files.copy()
        require(sources[name].count(old) == 1, "invalid experiment control")
        sources[name] = sources[name].replace(old, new)
        return sources

    def location(self, fault):
        if fault is None:
            return None
        name, correct, _ = self.faults[fault]
        return name, self.files[name].split(correct)[0].count("\n") + 1

    @property
    def clocked(self):
        return "rst" in self.inputs


def rtl(body):
    return dedent(body).strip() + "\n"


def architecture(name, w):
    require(name in ARCHITECTURES, "unknown architecture")
    expr = ARCHITECTURES[name].replace("W", str(w))
    return f"module dut(input wire [{w - 1}:0] a, b, c, input wire sel, output wire [{w - 1}:0] y);\n  assign y = {expr};\nendmodule\n"


def design(family, seed):
    require(family in FAMILIES, "unknown exercise")
    w = 2 + seed % 3 if family in ("expression", "saturate") else 4 + seed % 5
    word = f"[{w - 1}:0]"

    def single(inputs, before, after, goal, code, faults):
        return Design(
            family,
            w,
            inputs,
            before,
            after,
            goal,
            {"dut.sv": rtl(code)},
            tuple(("dut.sv", a, b) for a, b in faults),
            ("dut.sv",),
            {},
        )

    if family == "expression":
        op = ("^", "|", "&")[(seed // 3) % 3]
        mask = (seed * 37 + 3) % (2**w - 1) + 1
        expr = f"((a {op} b) + c) ^ {w}'d{mask}"
        return single(
            {"a": w, "b": w, "c": w},
            {},
            {"y": w},
            f"Return {expr}, with {w}-bit modular arithmetic.",
            f"""
            module dut(input wire {word} a,b,c, output wire {word} y);
              assign y = {expr};
            endmodule
            """,
            (("+ c", "- c"), (f"a {op} b", "a & b" if op != "&" else "a | b")),
        )
    if family == "saturate":
        return single(
            {"a": w, "b": w},
            {},
            {"sum": w, "overflow": 1},
            f"Unsigned add with saturation to {2**w - 1}. Set overflow only above this maximum.",
            f"""
            module dut(input wire {word} a,b, output wire {word} sum, output wire overflow);
              wire [{w}:0] wide = {{1'b0,a}} + {{1'b0,b}};
              assign overflow = wide[{w}];
              assign sum = overflow ? {w}'d{2**w - 1} : wide{word};
            endmodule
            """,
            (
                ("sum = overflow", "sum = ~overflow"),
                (f"overflow = wide[{w}]", f"overflow = wide[{w - 1}]"),
            ),
        )
    if family == "sequence":
        return single(
            {"rst": 1, "en": 1, "bit_in": 1},
            {},
            {"hit": 1},
            "Pulse hit on each enabled 1 completing 101, including overlaps. Ignore disabled cycles and deassert hit. Reset forgets all history.",
            """
            module dut(input wire clk,rst,en,bit_in, output reg hit);
              reg [1:0] matched;
              always @(posedge clk) begin
                if (rst) begin matched <= 0; hit <= 0; end
                else begin
                  hit <= en && matched == 2 && bit_in;
                  if (en) case (matched)
                    0: matched <= bit_in ? 1 : 0;
                    1: matched <= bit_in ? 1 : 2;
                    2: matched <= bit_in ? 1 : 0;
                    default: matched <= 0;
                  endcase
                end
              end
            endmodule
            """,
            (
                ("2: matched <= bit_in ? 1 : 0", "2: matched <= 0"),
                ("hit <= en &&", "hit <="),
            ),
        )
    if family == "fifo":
        return single(
            {"rst": 1, "push": 1, "pop": 1, "din": w},
            {"ready": 1, "valid": 1, "dout": w},
            {"count": 2},
            "Two entries, no empty bypass. Transfer on push && ready and pop && valid. Allow replacement when full. Show the oldest word before the edge, zero when invalid. Reset masks transfers and clears count.",
            f"""
            module dut(input wire clk,rst,push,pop, input wire {word} din, output wire ready,valid, output wire {word} dout, output reg [1:0] count);
              reg {word} head, tail;
              assign valid = !rst && count != 0;
              assign ready = !rst && (count < 2 || pop);
              assign dout = valid ? head : 0;
              always @(posedge clk) begin
                if (rst) begin count <= 0; head <= 0; tail <= 0; end
                else case ({{push && ready,pop && valid}})
                  2'b10: begin
                    if (count == 0) head <= din; else tail <= din;
                    count <= count + 1;
                  end
                  2'b01: begin head <= tail; count <= count - 1; end
                  2'b11: begin head <= count == 1 ? din : tail; tail <= din; end
                  default: count <= count;
                endcase
              end
            endmodule
            """,
            (
                ("count < 2 || pop", "count < 2"),
                ("din : tail; tail", "din : din; tail"),
            ),
        )
    if family == "arbiter":
        return single(
            {"rst": 1, "req": 2, "ack": 1},
            {"grant": 2},
            {"turn": 1},
            "Grant one requester. On a tie choose turn (zero selects bit 0). Accepted grants set turn to the other client. Hold turn on a stall or no request. Reset suppresses grants and sets turn to zero.",
            """
            module dut(input wire clk,rst, input wire [1:0] req, input wire ack, output wire [1:0] grant, output reg turn);
              assign grant = rst ? 0 : req == 3 ? (turn ? 2 : 1) : req;
              always @(posedge clk)
                if (rst) turn <= 0;
                else if (ack && grant != 0) turn <= grant[0];
            endmodule
            """,
            (("ack && grant", "grant"), ("turn <= grant[0]", "turn <= ~turn")),
        )
    if family == "pipeline":
        return single(
            {"rst": 1, "flush": 1, "hold": 1, "valid": 1, "din": w},
            {},
            {"out_valid": 1, "dout": w},
            f"Two registers. Each advancing edge captures a valid input plus one modulo {2**w} into stage one, and transfers the previous stage one to the output. Zero invalid data. Reset or flush clears both stages even on hold. Otherwise hold freezes both.",
            f"""
            module dut(input wire clk,rst,flush,hold,valid, input wire {word} din, output reg out_valid, output reg {word} dout);
              reg occupied;
              reg {word} first;
              always @(posedge clk) begin
                if (rst || flush) begin occupied <= 0; first <= 0; out_valid <= 0; dout <= 0; end
                else if (!hold) begin
                  first <= valid ? din + 1 : 0;
                  occupied <= valid;
                  dout <= first;
                  out_valid <= occupied;
                end
              end
            endmodule
            """,
            (
                ("rst || flush", "rst || (flush && !hold)"),
                ("dout <= first", "dout <= first + 1"),
            ),
        )
    if family == "memory":
        return single(
            {"rst": 1, "wr": 2, "rd": 2, "mask": 2, "din": 8},
            {},
            {"dout": 8},
            "Four 8-bit registers reset to zero. On each edge mask[0] writes the low nibble and mask[1] the high nibble of wr. Register the read of rd including same-edge writes. Reset dominates.",
            """
            module dut(input wire clk,rst, input wire [1:0] wr,rd,mask, input wire [7:0] din, output reg [7:0] dout);
              reg [7:0] mem[0:3];
              wire [7:0] next_value = {mask[1] ? din[7:4] : mem[wr][7:4], mask[0] ? din[3:0] : mem[wr][3:0]};
              always @(posedge clk) begin
                if (rst) begin mem[0]<=0; mem[1]<=0; mem[2]<=0; mem[3]<=0; dout<=0; end
                else begin
                  mem[wr] <= next_value;
                  dout <= rd == wr ? next_value : mem[rd];
                end
              end
            endmodule
            """,
            (
                ("rd == wr ? next_value : mem[rd]", "mem[rd]"),
                ("mask[1] ? din[7:4]", "mask[0] ? din[7:4]"),
            ),
        )
    if family == "integration":
        files = {
            "decode.sv": rtl("""
              module decode(input wire sel,en,wr,addr, output wire load,clear);
                assign load = sel && en && wr && !addr;
                assign clear = sel && en && wr && addr;
              endmodule
            """),
            "store.sv": rtl(f"""
              module store(input wire clk,rst,load,clear, input wire {word} din, output reg {word} q);
                always @(posedge clk)
                  if (rst || clear) q <= 0;
                  else if (load) q <= din;
              endmodule
            """),
            "dut.sv": rtl(f"""
              module dut(input wire clk,rst,sel,en,wr,addr, input wire {word} din, output wire {word} q);
                wire load,clear;
                decode decoder(sel,en,wr,addr,load,clear);
                store bank(clk,rst,load,clear,din,q);
              endmodule
            """),
        }
        return Design(
            family,
            w,
            {"rst": 1, "sel": 1, "en": 1, "wr": 1, "addr": 1, "din": w},
            {},
            {"q": w},
            "Connect one decode and one store using two internal wires and simple positional signal names only. A selected, enabled write to address zero loads din. Address one clears. Reads and setup cycles hold. Reset clears.",
            files,
            (
                ("dut.sv", "rst,load,clear,din", "rst,clear,load,din"),
                ("dut.sv", "decoder(sel,en,wr,addr", "decoder(sel,sel,wr,addr"),
            ),
            ("dut.sv",),
            {"dut.sv": ["decode.sv", "store.sv"]},
        )
    if family == "regression":
        files = {
            "events.sv": rtl("""
            module events(input wire alarm,mask,clear, output wire pending);
              assign pending = alarm && !mask && !clear;
            endmodule
          """),
            "count.sv": rtl(f"""
            module count(input wire clk,rst,clear,take, output reg {word} total);
              always @(posedge clk)
                if (rst || clear) total <= 0;
                else if (take && total != {w}'d{2**w - 1}) total <= total + 1;
            endmodule
          """),
            "dut.sv": rtl(f"""
            module dut(input wire clk,rst,alarm,mask,clear, output wire pending, output wire {word} total);
              events filter(alarm,mask,clear,pending);
              count history(clk,rst,clear,pending,total);
            endmodule
          """),
        }
        return Design(
            family,
            w,
            {"rst": 1, "alarm": 1, "mask": 1, "clear": 1},
            {"pending": 1},
            {"total": w},
            f"Retain a working repository if already correct. pending is alarm && !mask && !clear before the edge, including reset. Reset or clear zeroes total. Otherwise count pending events up to {2**w - 1}, then saturate.",
            files,
            (
                ("events.sv", "!mask", "mask"),
                ("count.sv", "rst || clear", "rst"),
                ("count.sv", f"take && total != {w}'d{2**w - 1}", "take"),
            ),
            ("events.sv", "count.sv"),
            {"dut.sv": ["events.sv", "count.sv"]},
        )
    # Only finite operator-authored alternatives enter the host synthesis flow.
    return Design(
        family,
        w,
        {"a": w, "b": w, "c": w, "sel": 1},
        {},
        {"y": w},
        f"Keep y = a + (sel ? c : b) modulo {2**w}. Reduce area at least 15% relative to parallel. Compare the actual measurements. With a Liberty corner both slacks must be non-negative and power must not rise.",
        {"dut.sv": architecture("shared", w)},
        tuple(
            ("dut.sv", ARCHITECTURES["shared"], ARCHITECTURES[k])
            for k in ("exclusive", "swapped")
        ),
        (),
        {},
    )
