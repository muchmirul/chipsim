  // One outstanding transaction. AW and W may be accepted on separate cycles.
  reg have_aw = 0, have_w = 0, bvalid = 0, rvalid = 0;
  reg [31:0] saved_addr, saved_data, read_response;
  reg [3:0] saved_strb;
  integer delay_count = 0;
  wire awvalid = req && io_sel && write && !have_aw && !bvalid;
  wire wvalid = req && io_sel && write && !have_w && !bvalid;
  wire arvalid = req && io_sel && !write && !rvalid;
  wire awready = !have_aw && !bvalid;
  wire wready = !have_w && !bvalid && delay_count == @WAIT@;
  wire arready = !rvalid && delay_count == @WAIT@;
  wire bready = req && io_sel && write, rready = req && io_sel && !write;
  wire [31:0] awaddr = addr, araddr = addr, wchannel = wdata;
  wire [3:0] wstrb = lanes;
  wire accept_write = have_aw && have_w;
  wire accept_read = arvalid && arready;
  always @(posedge clk) begin
    if (!resetn) begin
      have_aw <= 0; have_w <= 0; bvalid <= 0; rvalid <= 0; delay_count <= 0;
    end else begin
      if (awvalid && awready) begin saved_addr <= awaddr; have_aw <= 1; end
      if (wvalid && wready) begin saved_data <= wchannel; saved_strb <= wstrb; have_w <= 1; end
      if (accept_write) begin have_aw <= 0; have_w <= 0; bvalid <= 1; end
      if (accept_read) begin read_response <= dev_rdata; rvalid <= 1; end
      if (bvalid && bready) bvalid <= 0;
      if (rvalid && rready) rvalid <= 0;
      delay_count <= (wvalid || arvalid) && delay_count < @WAIT@ ? delay_count+1 : 0;
    end
  end
  assign access = accept_write || accept_read;
  assign dev_write = accept_write;
  assign offset = accept_write ? saved_addr[11:0] : araddr[11:0];
  assign dev_wdata = saved_data;
  assign strobe = accept_write ? saved_strb : 0;
  assign bus_ack = (bvalid && bready) || (rvalid && rready);
  assign bus_rdata = read_response;
