`timescale 1ns/1ps
module tb #(parameter integer WIDTH=4, SEED=0);
    reg [$clog2(WIDTH)-1:0] index;
    reg enable;
    wire [WIDTH-1:0] encoded;
    reg [WIDTH-1:0] expected;
    reg seen_disabled = 0, seen_first = 0, seen_last = 0, complete = 0;
    integer i, j;
    prim_onehot_enc #(.OneHotWidth(WIDTH)) dut(.in_i(index), .en_i(enable), .out_o(encoded));
    initial begin
        $dumpfile("trace.vcd");
        $dumpvars(0, tb);
        if (SEED < 0 || SEED > 1 || (WIDTH != 4 && WIDTH != 8)) $fatal(1, "unsupported matrix");
        // Stratified seeds partition the input space by address parity.
        for (i=SEED; i<WIDTH; i=i+2) begin
            for (j=0; j<2; j=j+1) begin
                index=i;
                enable=j;
                expected=enable ? (1 << i) : 0;
                #1;
                if (encoded !== expected)
                    $fatal(1,"ENCODE width=%0d seed=%0d index=%0d en=%0d expected=%h actual=%h",WIDTH,SEED,i,enable,expected,encoded);
                if (!enable) seen_disabled=1;
                if (enable && i==0) seen_first=1;
                if (enable && i==WIDTH-1) seen_last=1;
            end
        end
        complete=1;
        #1; $finish;
    end
endmodule
