// SPDX-License-Identifier: MIT
module tt_um_chipsim_delivery_counter(input wire [7:0] ui_in, output wire [7:0] uo_out,
 input wire [7:0] uio_in, output wire [7:0] uio_out, uio_oe, input wire ena, clk, rst_n);
 reg [7:0] count;
 always @(posedge clk) if (!rst_n) count <= 0; else if (ena) count <= count + 1;
 assign uo_out = count;
 assign uio_out = ui_in ^ uio_in;
 assign uio_oe = 8'hff;
endmodule
