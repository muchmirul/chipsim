// Two words, no empty bypass. Observe the new head after the rising edge.
module queue(
  input wire clk, rst, push, pop,
  input wire [3:0] din,
  output reg [1:0] count,
  output wire [3:0] dout
);
  reg [3:0] front, back;
  wire take = pop && count != 0;
  wire put = push && (count < 2 || take);
  assign dout = count == 0 ? 0 : front;
  always @(posedge clk)
    if (rst) begin
      count <= 0;
      front <= 0;
      back <= 0;
    end else case ({put, take})
      2'b10: begin
        if (count == 0) front <= din;
        else back <= din;
        count <= count + 1;
      end
      2'b01: begin
        front <= back;
        count <= count - 1;
      end
      2'b11: begin
        front <= count == 1 ? din : back;
        back <= din;
      end
      default: ;
    endcase
endmodule
