module step(input wire [3:0] prior, data, output wire [3:0] sum);
  assign sum = prior + data;
endmodule
