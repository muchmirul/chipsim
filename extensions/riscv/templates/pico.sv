  wire [31:0] eoi;
  wire [31:0] irq_bus = irq ? (32'b1 << @IRQ@) : 0;
  wire [3:0] strobes;
  assign write = |strobes;
  assign lanes = strobes;
  picorv32 #(.PROGADDR_RESET(32'h10080), .PROGADDR_IRQ(32'h10040),
    .ENABLE_IRQ(1), .ENABLE_IRQ_TIMER(0), .LATCHED_IRQ(0)) cpu (
    .clk(clk), .resetn(resetn), .trap(trap),
    .mem_valid(req), .mem_instr(fetch), .mem_ready(ack),
    .mem_addr(addr), .mem_wdata(wdata), .mem_wstrb(strobes), .mem_rdata(rdata),
    .pcpi_wr(1'b0), .pcpi_rd(32'b0), .pcpi_wait(1'b0), .pcpi_ready(1'b0),
    .irq(irq_bus), .eoi(eoi),
    .rvfi_valid(retire), .rvfi_pc_rdata(pc), .rvfi_insn(insn),
    .rvfi_rd_addr(rd), .rvfi_rd_wdata(rdval));
