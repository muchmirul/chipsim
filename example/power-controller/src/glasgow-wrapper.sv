// SPDX-License-Identifier: MIT
// Glasgow C3 compatibility wrapper for the ChipSim power-controller example.
//
// The example is a Tiny Tapeout module (ui_in/uo_out/uio_*, 50 MHz).
// This wrapper adapts it to the Glasgow C3 iCE40HX8K pin contract
// (iCE40HX8K-BG121) without changing the design itself:
//
//   port_a 0..3 : request_on, power_good, fault_in, clear_fault  (inputs, active high)
//   port_a 4..7 : duty_command[0]..[3]  (4-bit BCD command, active low active? see below)
//   port_b 0    : pwm_out        (output, ~256-clk frame)
//   port_b 1    : power_enable   (output)
//   port_b 2    : ready          (output)
//   port_b 3    : fault_latched  (output, active high)
//   clk         : clk_if (Glasgow 48 MHz), not the example's 50 MHz
//   rst_n       : tied to 1 (see limitations below)
//
// Pin contract is INTENTIONALLY NOT the one scored by the TT 14-case
// testbench. The example still ships as-is for TT; this wrapper exists for
// the C3 bench only.

module glasgow_wrapper(
    input  wire clk,        // clk_if (Glasgow 48 MHz)
    input  wire p_request_on,
    input  wire p_power_good,
    input  wire p_fault_in,
    input  wire p_clear_fault,
    input  wire [3:0] p_duty_command,
    output wire pwm_out,
    output wire power_enable,
    output wire ready,
    output wire fault_latched
);

    wire [7:0] ui_in;
    wire [7:0] uo_out;
    wire [7:0] uio_in;
    wire [7:0] uio_out;
    wire [7:0] uio_oe;
    wire [7:0] _ignore;

    // Input packing: match ui_in bit order in project.v.
    //   ui_in[0] request_on, ui_in[1] power_good, ui_in[2] fault_in,
    //   ui_in[3] clear_fault, ui_in[4..7] duty_command
    assign ui_in = {p_duty_command, p_clear_fault, p_fault_in, p_power_good, p_request_on};

    tt_um_chipsim_power_controller core (
        .ui_in   (ui_in),
        .uo_out  (uo_out),
        .uio_in  (8'b00000000),
        .uio_out (uio_out),
        .uio_oe  (uio_oe),
        .ena     (1'b1),
        .clk     (clk),
        .rst_n   (1'b1)          // see limitations
    );

    // uo_out bit order (see project.v): [0] pwm_out, [1] power_enable,
    //   [2] ready, [3] fault_latched, [7:4] zero
    assign pwm_out       = uo_out[0];
    assign power_enable  = uo_out[1];
    assign ready         = uo_out[2];
    assign fault_latched = uo_out[3];

    // Silence linter warnings about unused wires; uio_in/out/oe are not
    // used by the design or by the wrapper (design holds them constant).
    wire _unused = &{8'b0, uio_in, uio_out, uio_oe};
    wire _unused2 = &_ignore;

endmodule
