module tt_um_chipsim_fifo(input wire [7:0] ui_in, output wire [7:0] uo_out, input wire [7:0] uio_in, output wire [7:0] uio_out,uio_oe,input wire ena,clk,rst_n); 
reg [7:0] mem[0:3]; reg [1:0] rd,wr; reg [2:0] count;
wire pop=ena && uio_in[1] && count!=0;
wire push=ena && uio_in[0] && (count!=4 || pop);
assign uo_out=count==0 ? 0 : mem[rd]; assign uio_out={4'b0,count==4,count==0,2'b0}; assign uio_oe=8'h0c;
always @(posedge clk) if(!rst_n) begin rd<=0;wr<=0;count<=0;end else begin
if(push) begin mem[wr]<=ui_in;wr <= wr + 1;end
if(pop) rd<=rd+1;
case({push,pop}) 2'b10:count<=count+1;2'b01:count<=count-1;default:count<=count;endcase end
 endmodule