  wire [31:0] ia, ra, rb, rw;
  wire [4:0] aa, ab, aw;
  wire we, ireq, double_fault, retire_trap;
  assign trap = double_fault || (retire && retire_trap);
  reg iv = 0, dv = 0, instruction_error = 0;
  reg [31:0] ir, dr;
  assign fetch = 0;
  always @(posedge clk) begin
    iv <= resetn && ireq;
    instruction_error <= ia < RAM || ia >= RAM + SIZE;
    if (ireq) ir <= read_ram(ia);
    dv <= resetn && ack;
    if (ack) dr <= rdata;
  end
  ibex_register_file_ff rf(
    .clk_i(clk), .rst_ni(resetn), .test_en_i(1'b0),
    .dummy_instr_id_i(1'b0), .dummy_instr_wb_i(1'b0),
    .raddr_a_i(aa), .raddr_b_i(ab), .rdata_a_o(ra), .rdata_b_o(rb),
    .waddr_a_i(aw), .wdata_a_i(rw), .we_a_i(we));
  ibex_core cpu(
    .clk_i(clk), .rst_ni(resetn), .hart_id_i(0), .boot_addr_i(32'h10000),
    .fetch_enable_i(4'b0101), .debug_req_i(1'b0), .ic_scr_key_valid_i(1'b0),
    .instr_req_o(ireq), .instr_gnt_i(ireq), .instr_rvalid_i(iv),
    .instr_addr_o(ia), .instr_rdata_i(ir), .instr_err_i(instruction_error),
    .data_req_o(req), .data_gnt_i(ack), .data_rvalid_i(dv), .data_we_o(write),
    .data_be_o(lanes), .data_addr_o(addr), .data_wdata_o(wdata),
    .data_rdata_i(dr), .data_err_i(1'b0),
    .rf_raddr_a_o(aa), .rf_raddr_b_o(ab), .rf_waddr_wb_o(aw), .rf_we_wb_o(we),
    .rf_wdata_wb_ecc_o(rw), .rf_rdata_a_ecc_i(ra), .rf_rdata_b_ecc_i(rb),
    .irq_software_i(1'b0), .irq_timer_i(1'b0), .irq_external_i(1'b0),
    .irq_nm_i(1'b0), .irq_fast_i(irq ? (15'b1 << @IRQ@) : 15'b0),
    .double_fault_seen_o(double_fault), .rvfi_trap(retire_trap), .rvfi_valid(retire), .rvfi_pc_rdata(pc),
    .rvfi_insn(insn), .rvfi_rd_addr(rd), .rvfi_rd_wdata(rdval));
