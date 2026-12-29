`timescale 1ns/1ps
module soc_tb;
  localparam [31:0] RAM = 32'h10000, SIZE = @RAM@, IO = @BASE@;
  reg clk = 0, resetn = 0;
  always #5 clk = ~clk;
  reg [7:0] mem [RAM:RAM+SIZE-1];
  function automatic [31:0] read_ram(input [31:0] a);
    reg [31:0] b;
    begin
      b = {a[31:2], 2'b00};
      read_ram = {mem[b+3],mem[b+2],mem[b+1],mem[b]};
    end
  endfunction
  wire req, ack, write, fetch, trap, irq, retire;
  wire [31:0] addr, wdata, rdata, pc, insn, rdval, result, gpio;
  wire [4:0] rd;
  wire [3:0] lanes;
  wire ram_sel = addr >= RAM && addr < RAM + SIZE;
  wire io_sel = addr[31:12] == IO[31:12] && !fetch;
  wire access, bus_ack, dev_write;
  wire [31:0] dev_rdata, dev_wdata, bus_rdata;
  wire [11:0] offset;
  wire [3:0] strobe;
  assign ack = req && (ram_sel || (io_sel && bus_ack));
  wire [31:0] aligned = {addr[31:2],2'b00};
  assign rdata = ram_sel ?
    {mem[aligned+3],mem[aligned+2],mem[aligned+1],mem[aligned]} : bus_rdata;

  @CPU@
  @BUS@

  peripheral device(.clk(clk), .resetn(resetn), .access(access), .write(dev_write),
    .offset(offset), .wdata(dev_wdata), .strobe(strobe), .rdata(dev_rdata),
    .irq(irq), .gpio(gpio), .result(result));

  integer transfers = 0;
  reg [31:0] last_addr, last_data;
  reg [3:0] last_mask;
  reg last_write;
  integer i, cycle = 0, retired = 0, finish_at = 0;
  reg [31:0] last_pc, last_insn, last_value;
  reg [4:0] last_rd;
  reg seen_irq = 0, entered = 0, acknowledged = 0, returned = 0;
  reg wrote_gpio = 0, wrote_result = 0;
  initial begin
    for (i=RAM; i<RAM+SIZE; i=i+1) mem[i]=0;
    $readmemh("firmware.hex", mem);
    $dumpfile("trace.vcd");
    $dumpvars(1, soc_tb);
    repeat (4) @(negedge clk);
    resetn = 1;
    repeat (@CYCLES@) @(posedge clk);
    $fatal(1, "Firmware timeout cycle=%0d last_pc=%h last_addr=%h irq_seen=%b entered=%b ack=%b",cycle,last_pc,last_addr,seen_irq,entered,acknowledged);
  end
  always @(posedge clk) if (resetn) begin
    cycle <= cycle + 1;
    if (trap) $fatal(1, "Processor trap");
    if (req && !ram_sel && !io_sel) $fatal(1, "Unmapped address %h", addr);
    if (ack && ram_sel && write)
      for (i=0; i<4; i=i+1) if (lanes[i]) mem[{addr[31:2],2'b00}+i] <= wdata[i*8+:8];
    if (ack && !fetch) begin
      transfers <= transfers + 1;
      last_addr <= addr;
      last_data <= write ? wdata : rdata;
      last_mask <= write ? lanes : 0;
      last_write <= write;
    end
    if (retire) begin
      retired <= retired + 1;
      if (seen_irq && pc == @VECTOR@) entered <= 1;
      if (acknowledged && insn == @RETURN@) returned <= 1;
      last_pc <= pc;
      last_insn <= insn;
      last_rd <= rd;
      last_value <= rdval;
    end
    if (irq && !seen_irq) $display("IRQ asserted cycle=%0d last_pc=%h",cycle,last_pc);
    if (irq) seen_irq <= 1;
    if (access && dev_write && offset == 0 && |strobe) wrote_gpio <= 1;
    if (access && dev_write && offset == 4 && |strobe) begin
      if (!wrote_result && strobe == 15 && dev_wdata !== @EXPECTED@)
        $display("RESULT cycle=%0d addr=%h expected=%h actual=%h",cycle,addr,@EXPECTED@,dev_wdata);
      wrote_result <= 1;
    end
    if (access && dev_write && offset == 16 && strobe[0] && dev_wdata[0] && irq)
      acknowledged <= 1;
    if (access && dev_write && offset == 8) begin
      if (finish_at != 0 || strobe !== 15 || dev_wdata !== 1 ||
          !wrote_gpio || !wrote_result || gpio !== @GPIO@ || result !== @EXPECTED@)
        $fatal(1, "MMIO signature failed: gpio=%h result=%h",gpio,result);
      if (@WITH_IRQ@ && {seen_irq,entered,acknowledged,returned,irq} !== 5'b11110)
        $fatal(1, "Missing interrupt service or interrupt still pending");
      finish_at <= cycle + 16;
    end
    if (finish_at != 0 && cycle == finish_at) $finish;
  end
endmodule
