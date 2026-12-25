  integer delay_count = 0;
  wire select = req && io_sel;
  assign bus_ack = select && delay_count == @WAIT@;
  always @(posedge clk)
    delay_count <= !resetn || !select || bus_ack ? 0 : delay_count + 1;
  assign access = bus_ack;
  assign dev_write = write;
  assign offset = addr[11:0];
  assign dev_wdata = wdata;
  assign strobe = write ? lanes : 0;
  assign bus_rdata = dev_rdata;
