`timescale 1ns/1ps
// Test-only RV32I program memory and a one-shot timer with a wait state.
module soc_tb;
  reg clk = 0, resetn = 0;
  always #5 clk = ~clk;
  reg [7:0] rom [0:4095];
  reg [7:0] count = 0;
  reg pending = 0, ready = 0;
  wire valid, trap, instr;
  wire [31:0] addr, wdata, eoi;
  wire [3:0] strobe;
  wire [11:0] base = {addr[11:2], 2'b00};
  wire [31:0] rdata = addr < 4096 ?
    {rom[base+3], rom[base+2], rom[base+1], rom[base]} :
    addr == 32'h10000004 ? {31'b0, pending} : 0;
  wire [31:0] irq = {27'b0, pending, 4'b0};
  picorv32 #(.ENABLE_IRQ(1), .ENABLE_IRQ_TIMER(0), .LATCHED_IRQ(0)) cpu (
    .clk(clk), .resetn(resetn), .trap(trap), .mem_valid(valid),
    .mem_instr(instr), .mem_ready(ready), .mem_addr(addr), .mem_wdata(wdata),
    .mem_wstrb(strobe), .mem_rdata(rdata), .irq(irq), .eoi(eoi),
    .pcpi_wr(1'b0), .pcpi_rd(32'b0), .pcpi_wait(1'b0), .pcpi_ready(1'b0)
  );

  integer phase = 0;
  initial begin
    $readmemh("firmware.hex", rom);
    $dumpfile("trace.vcd");
    $dumpvars(1, soc_tb);
    repeat (3) @(negedge clk);
    resetn = 1;
    repeat (500) @(posedge clk);
    $fatal(1, "IRQ timeout at phase %0d", phase);
  end
  always @(posedge clk) if (resetn) begin
    if (trap) $fatal(1, "Unexpected CPU trap");
    ready <= valid && !ready;
    if (count != 0) begin
      count <= count - 1;
      if (count == 1) pending <= 1;
    end
    if (valid && ready && !instr) begin
      case (phase)
        0: begin
          if ({addr, strobe, wdata} !== {32'h10000000, 4'hf, 32'd7})
            $fatal(1, "Expected timer load");
          count <= wdata[7:0];
        end
        1: begin
          if ({addr, strobe, rdata, eoi} !== {32'h10000004, 4'h0, 32'd1, 32'h10})
            $fatal(1, "Expected IRQ handler status read");
        end
        2: begin
          if ({addr, strobe, wdata, eoi} !== {32'h10000004, 4'hf, 32'd1, 32'h10})
            $fatal(1, "Expected interrupt acknowledgement");
          pending <= 0;
        end
        3: begin
          if ({addr, strobe, wdata, eoi, pending} !== {32'h10000008, 4'hf, 32'd1, 32'd0, 1'b0})
            $fatal(1, "Expected return from handler with IRQ cleared");
          $finish;
        end
      endcase
      phase <= phase + 1;
    end
  end
endmodule
