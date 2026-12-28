"""Small synthesizable reference designs, interfaces and single-site mutations."""

from dataclasses import dataclass, replace


@dataclass(frozen=True)
class Design:
    goal: str
    inputs: dict
    before: dict
    after: dict
    body: str
    faults: dict

    @property
    def header(self):
        ports = ["input wire clk"]
        for direction, fields in (
            ("input wire", self.inputs),
            ("output logic", self.before | self.after),
        ):
            for name, width in fields.items():
                ports.append(f"{direction} [{width - 1}:0] {name}")
        return "module dut(\n    " + ",\n    ".join(ports) + "\n);\n"

    def source(self, fault=None):
        body = self.body
        if fault:
            old, new = self.faults[fault]
            if body.count(old) != 1:
                raise ValueError(f"mutation site changed for {fault}")
            body = body.replace(old, new)
        return self.header + body + "\nendmodule\n"


COUNTER = Design(
    "Four-bit counter. Priority reset to zero, then load data, then increment if en. "
    "When sat=1 hold at 15, otherwise wrap to 0. Hold while idle.",
    {"rst": 1, "en": 1, "load": 1, "sat": 1, "data": 4},
    {},
    {"count": 4},
    """
always @(posedge clk) begin
    if (rst) count <= 0;
    else if (load) count <= data;
    else if (en && !(sat && count == 15)) count <= count + 1'b1;
end""",
    {
        "reset-priority": ("if (rst)", "if (rst && !load)"),
        "missed-enable": ("if (en &&", "if (en && !data[0] &&"),
        "early-saturation": ("count == 15", "count >= 14"),
        "load-priority": ("else if (load)", "else if (load && !en)"),
    },
)

FSM = Design(
    "Four-phase handshake. Reset to idle 0. Idle samples req and enters busy 1. "
    "Busy waits for done, then enters ack 2. Stay there until req drops. "
    "ack is high only in 2. inject forces state 3 except during reset. "
    "Recover from state 3 to idle on the next non-injected edge.",
    {"rst": 1, "req": 1, "done": 1, "inject": 1},
    {},
    {"state": 2, "ack": 1},
    """
assign ack = (state == 2);
always @(posedge clk) begin
    if (rst) state <= 0;
    else if (inject) state <= 3;
    else case (state)
        0: if (req) state <= 1;
        1: if (done) state <= 2;
        2: if (!req) state <= 0;
        default: state <= 0;
    endcase
end""",
    {
        "early-ack": ("assign ack = (state == 2)", "assign ack = (state == 1)"),
        "missed-request": ("if (req)", "if (req && !done)"),
        "illegal-recovery": ("default: state <= 0", "default: state <= 3"),
        "ack-release": ("if (!req)", "if (req)"),
    },
)

STREAM = {"rst": 1, "valid": 1, "data": 8, "ready": 1}
PORTS = {"accept": 1, "present": 1, "head": 8}
RULES = (
    "Eight-bit ready/valid queue. Enqueue on valid && accept, dequeue on present && ready. "
    "No empty bypass. Always accept with room or concurrent dequeue. "
    "Hold a stalled word. Reset clears occupancy and masks both handshakes. "
    "Ignore head unless present."
)
BUFFER = Design(
    RULES + " Depth one.",
    STREAM,
    PORTS,
    {"level": 1},
    """
assign present = !rst && level;
assign accept = !rst && (!level || ready);
always @(posedge clk) begin
    if (rst) level <= 0;
    else if (accept) begin
        level <= valid;
        if (valid) head <= data;
    end
end""",
    {
        "lost-replacement": ("!level || ready", "!level"),
        "stalled-overwrite": ("else if (accept)", "else if (accept || valid)"),
        "reset-occupancy": ("if (rst) level <= 0", "if (rst) level <= 1"),
    },
)

FIFO = Design(
    RULES + " Depth four.",
    STREAM,
    PORTS,
    {"level": 3},
    """
reg [7:0] words [0:3];
reg [1:0] front, back;
wire take = present && ready;
wire put = valid && accept;
assign accept = !rst && (level < 4 || take);
assign present = !rst && level != 0;
assign head = words[front];
always @(posedge clk) begin
    if (rst) begin
        level <= 0;
        front <= 0;
        back <= 0;
    end else begin
        if (put) begin
            words[back] <= data;
            back <= back + 1;
        end
        if (take) front <= front + 1;
        if (put != take) level <= put ? level + 1 : level - 1;
    end
end""",
    {
        "stuck-read": ("front + 1", "front"),
        "missed-wrap": ("back + 1", "(back == 3) ? 1 : back + 1"),
        "bad-occupancy": ("put != take", "put || take"),
        "lost-replacement": ("level < 4 || take", "level < 4"),
        "corrupt-word": ("words[back] <= data", "words[back] <= data ^ 1"),
    },
)

BUS = {"rst": 1, "op": 2, "addr": 32, "wdata": 32}
READ = {"error": 1, "rdata": 32}
BUS_RULES = (
    "One transaction per edge. op 0 idle, 1 read, 2 write. Byte offsets. "
    "On non-idle unmapped or misaligned access assert error with no bus side effects. "
    "Read pre-edge state. rdata zero except valid reads. All registers reset to zero. "
    "Reserved bits read zero and ignore writes. "
)
BANK = Design(
    BUS_RULES
    + "0 CTRL RW bits 3:0, 4 DATA RW bits 7:0, 8 PINS RO equals DATA if CTRL[0] else zero. "
    "12 FLAGS sticky bit 0 set by a DATA write, write one to clear. Ignore RO writes. "
    "Expose pins and pending (FLAGS[0]) after the edge.",
    BUS,
    READ,
    {"pins": 8, "pending": 1},
    """
reg [3:0] ctrl;
reg [7:0] data;
assign pins = ctrl[0] ? data : 0;
assign error = op != 0 && (addr > 12 || addr[1:0] != 0);
always @* begin
    rdata = 0;
    if (op == 1) case (addr)
        0: rdata = ctrl;
        4: rdata = data;
        8: rdata = pins;
        12: rdata = pending;
    endcase
end
always @(posedge clk) begin
    if (rst) begin
        ctrl <= 0;
        data <= 0;
        pending <= 0;
    end else if (op == 2) case (addr)
        0: ctrl <= wdata[3:0];
        4: begin data <= wdata[7:0]; pending <= 1; end
        12: if (wdata[0]) pending <= 0;
    endcase
end""",
    {
        "mask": ("wdata[3:0]", "wdata[2:0]"),
        "decode": ("addr > 12", "addr > 16"),
        "write-one-clear": ("if (wdata[0]) pending", "if (!wdata[0]) pending"),
        "read-only-write": (
            "12: if (wdata[0])",
            "8: data <= wdata;\n        12: if (wdata[0])",
        ),
    },
)

TIMER = Design(
    BUS_RULES
    + "0 CTRL RW bits 0 enable and 1 periodic. Write restarts count and phase, no count on that edge. "
    "Bit 2 soft reset pulse overrides other bits, clears enable, count, phase and pending only. "
    "4 PRESCALE and 8 PERIOD are 32-bit RW only writable when disabled. "
    "12 COUNT RO. 16 IRQ_ENABLE bit 0 RW. 20 IRQ_STATUS bit 0 sticky write-one-clear. "
    "Tick every PRESCALE+1 enabled edges starting after enable. Expire if old COUNT == PERIOD on a tick, "
    "else increment COUNT. Expiry resets count and phase, sets pending even on a clear, and disables "
    "one-shot mode. irq = pending AND IRQ_ENABLE. Disabling preserves pending. Reads see pre-edge state.",
    BUS,
    READ,
    {"count": 32, "irq": 1},
    """
reg enabled, periodic, irq_en, pending;
reg [31:0] prescale, period, phase;
assign irq = irq_en && pending;
assign error = op != 0 && (addr > 20 || addr[1:0] != 0);
always @* begin
    rdata = 0;
    if (op == 1) case (addr)
        0: rdata = {periodic,enabled};
        4: rdata = prescale;
        8: rdata = period;
        12: rdata = count;
        16: rdata = irq_en;
        20: rdata = pending;
    endcase
end
always @(posedge clk) begin
    if (rst) begin
        enabled <= 0;
        periodic <= 0;
        phase <= 0;
        count <= 0;
        prescale <= 0;
        period <= 0;
        irq_en <= 0;
        pending <= 0;
    end else begin
        if (op == 2) case (addr)
            4: if (!enabled) prescale <= wdata;
            8: if (!enabled) period <= wdata;
            16: irq_en <= wdata[0];
            20: if (wdata[0]) pending <= 0;
        endcase
        if (op == 2 && addr == 0) begin
            count <= 0;
            phase <= 0;
            if (wdata[2]) begin
                enabled <= 0;
                pending <= 0;
            end else begin
                enabled <= wdata[0];
                periodic <= wdata[1];
            end
        end else if (enabled) begin
            if (phase == prescale) begin
                phase <= 0;
                if (count == period) begin
                    count <= 0;
                    pending <= 1;
                    if (!periodic) enabled <= 0;
                end else count <= count + 1;
            end else phase <= phase + 1;
        end
    end
end""",
    {
        "divider": ("phase == prescale", "phase + 1 == prescale"),
        "period": ("count == period", "count + 1 == period"),
        "ack-priority": (
            "pending <= 1;",
            "pending <= !(op == 2 && addr == 20 && wdata[0]);",
        ),
        "irq-mask": ("irq_en && pending", "pending"),
        "live-write": ("if (!enabled) period <=", "period <="),
        "one-shot": ("if (!periodic) enabled <= 0", "if (periodic) enabled <= 0"),
        "soft-reset": ("if (wdata[2])", "if (1'b0)"),
        "enable-edge": (
            "enabled <= wdata[0];",
            "enabled <= wdata[0];\n                if (wdata[0]) count <= 1;",
        ),
    },
)

DESIGNS = {
    "counter": COUNTER,
    "fsm": FSM,
    "buffer": BUFFER,
    "fifo": FIFO,
    "bank": BANK,
    "timer": TIMER,
}


# Additional private verification and qualification controls. Keep the original
# repair and diagnosis catalog stable, including its public witness schedules.
EXTRA_FAULTS = {
    "counter": {"lost-load": ("count <= data;", "count <= (data == 5 ? 0 : data);")},
    "fsm": {"req-gated-done": ("1: if (done)", "1: if (done && req)")},
    "buffer": {"narrow-head": ("head <= data;", "head <= data[6:0];")},
    "fifo": {"narrow-word": ("words[back] <= data;", "words[back] <= data[6:0];")},
    "bank": {"partial-address": ("addr > 12", "addr[15:0] > 12")},
    "timer": {"partial-address": ("addr > 20", "addr[15:0] > 20")},
}


def verification_design(family):
    design = DESIGNS[family]
    return replace(design, faults=design.faults | EXTRA_FAULTS[family])


ALTERNATIVES = {
    "counter": ("count <= data;", "count <= data + 0;"),
    "fsm": ("1: if (done)", "1: if (done == 1)"),
    "buffer": ("head <= data;", "head <= {data[7:4],data[3:0]};"),
    "fifo": ("words[back] <= data;", "words[back] <= data ^ 0;"),
    "bank": ("addr > 12", "addr >= 13"),
    "timer": ("addr > 20", "addr >= 21"),
}


def alternative(family):
    source = DESIGNS[family].source()
    old, new = ALTERNATIVES[family]
    if source.count(old) != 1:
        raise ValueError("alternative site changed")
    return source.replace(old, new)
