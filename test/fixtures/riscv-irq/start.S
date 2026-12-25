# PicoRV32-specific IRQ instructions. The first 16 bytes contain the reset vector.
.section .text.start
.global _start
_start:
    j main
.org 0x10
handler:
    lw t2, 4(a0)                    # Read the timer's pending bit
    sw t2, 4(a0)                    # Write one to clear it
    .insn r 0x0b, 0, 2, x0, x0, x0 # retirq

main:
    li a0, 0x10000000
    li t2, 0
    li t0, -17                     # Only external IRQ 4 is unmasked
    .insn r 0x0b, 0, 3, x0, t0, x0 # maskirq
    li t1, 7
    sw t1, 0(a0)                   # Start countdown
1:  beqz t2, 1b                    # Only the handler updates t2
    sw t2, 8(a0)                   # Signal completion after returning
2:  j 2b
