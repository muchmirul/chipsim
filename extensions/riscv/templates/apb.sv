  // Single-master APB setup, access and optional wait cycles.
  wire psel = req && io_sel;
  reg penable = 0;
  integer delay_count = 0;
  wire pready = delay_count == @WAIT@;
  wire [31:0] paddr = addr, pwdata = wdata, prdata = dev_rdata;
  wire pwrite = write;
  wire [3:0] pstrb = write ? lanes : 0;
  always @(posedge clk) begin
    penable <= resetn && psel && !bus_ack;
    delay_count <= penable && !pready ? delay_count + 1 : 0;
  end
  assign access = psel && penable && pready;
  assign bus_ack = access;
  assign dev_write = pwrite;
  assign offset = paddr[11:0];
  assign dev_wdata = pwdata;
  assign strobe = pstrb;
  assign bus_rdata = prdata;
