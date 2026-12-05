`timescale 1ns/1ps
module tb;
reg [7:0] ui_in=0,uio_in=0; reg clk=0,rst_n=0,ena=1; wire [7:0] uo_out,uio_out,uio_oe;
integer i,j,k,f,expected;
tt_um_chipsim_fifo dut(.*); always #10 clk=~clk;
task tick; begin @(posedge clk); #2; end endtask
initial begin
$dumpfile("waveform.vcd"); $dumpvars(1,tb); tick(); @(negedge clk); rst_n=1;

if(uio_out[3:2]!==1 || uo_out!==0 || uio_oe!==12) $fatal(1,"FIFO reset");
for(k=0;k<3;k=k+1) begin
 for(i=0;i<4;i=i+1) begin @(negedge clk); ui_in=k*16+i;uio_in=1;tick();end
 if(uio_out[3:2]!==2) $fatal(1,"FIFO full");
 @(negedge clk);ui_in=255;tick();
 for(i=0;i<4;i=i+1) begin
  expected=k*16+i;if(uo_out!==expected[7:0]) $fatal(1,"FIFO ordering");
  @(negedge clk);uio_in=2;tick();
 end
 tick();if(uio_out[3:2]!==1) $fatal(1,"FIFO empty read");
end
for(i=0;i<4;i=i+1) begin @(negedge clk);uio_in=1;ui_in=60+i;tick();end
@(negedge clk);uio_in=3;ui_in=99;tick();
if(uio_out[3:2]!==2 || uo_out!==61) $fatal(1,"FIFO full simultaneous");
for(i=0;i<4;i=i+1) begin
 expected=(i==3?99:61+i);if(uo_out!==expected[7:0]) $fatal(1,"FIFO replacement ordering");
 @(negedge clk);uio_in=2;tick();
end
@(negedge clk);uio_in=3;ui_in=42;tick();if(uo_out!==42) $fatal(1,"FIFO empty simultaneous");
@(negedge clk);ui_in=77;tick();if(uo_out!==77 || uio_out[3:2]!==0) $fatal(1,"FIFO simultaneous");
@(negedge clk);ena=0;ui_in=99;tick();if(uo_out!==77) $fatal(1,"FIFO disabled");
@(negedge clk);rst_n=0;tick();if(uio_out[3:2]!==1) $fatal(1,"FIFO active reset");

f=$fopen("results.xml","w"); $fwrite(f,"<testsuite><testcase name='public-pin-contract'/></testsuite>"); $fclose(f); $finish;
end
initial begin #1000000; $fatal(1,"watchdog"); end
endmodule