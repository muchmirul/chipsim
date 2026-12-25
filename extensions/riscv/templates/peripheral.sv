// Replace this module to attach custom RTL. 'access' pulses once per transfer.
// Reads are combinational. Offsets are byte addresses relative to IO_BASE.
module peripheral (
  input wire clk, resetn, access, write,
  input wire [11:0] offset, input wire [31:0] wdata,
  input wire [3:0] strobe, output reg [31:0] rdata,
  output reg irq, output reg [31:0] gpio, result
);
  reg [31:0] count;
  always @* case (offset)
    0: rdata = gpio;
    4: rdata = result;
    12: rdata = count;
    16: rdata = {31'b0,irq};
    default: rdata = 0;
  endcase
  integer i;
  always @(posedge clk) begin
    if (!resetn) begin
      count <= 0; gpio <= 0; result <= 0; irq <= 0;
    end else begin
      if (access && write) begin
        for (i=0; i<4; i=i+1) if (strobe[i]) case (offset)
          0: gpio[i*8+:8] <= wdata[i*8+:8];
          4: result[i*8+:8] <= wdata[i*8+:8];
        endcase
        if (offset == 16 && strobe[0] && wdata[0]) irq <= 0;
      end
      if (access && write && offset == 12 && strobe == 15)
        count <= wdata;
      else if (count != 0) begin
        count <= count - 1;
        if (count == 1) irq <= 1;
      end
    end
  end
endmodule
