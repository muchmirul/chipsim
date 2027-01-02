module accumulator(
  input wire clk, rst, load, valid, ready,
  input wire [3:0] data,
  output reg [3:0] total
);
  wire [3:0] sum;
  step add_word(.prior(total), .data(data), .sum(sum));
  always @(posedge clk)
    if (rst) total <= 0;
    else if (load) total <= data;
    else if (valid && ready) total <= sum;
endmodule
