// All binary enable and address combinations at both example widths.
module properties(input wire [2:0] index, input wire enable);
    wire [3:0] narrow;
    wire [7:0] wide;
    prim_onehot_enc #(.OneHotWidth(4)) a(.in_i(index[1:0]), .en_i(enable), .out_o(narrow));
    prim_onehot_enc #(.OneHotWidth(8)) b(.in_i(index), .en_i(enable), .out_o(wide));
    always @* begin
        assert(narrow == (enable ? (4'b1 << index[1:0]) : 0));
        assert(wide == (enable ? (8'b1 << index) : 0));
    end
endmodule
