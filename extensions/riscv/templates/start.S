#include "platform.h"
#ifdef WITH_IRQ
.section .vector,"ax"
#ifdef IBEX
    .space 4 * IRQ_INDEX
#endif
    j handler
#endif
.section .text.start
.global _start
_start:
    la sp, _stack
    li t1, 0
#ifdef WITH_IRQ
#ifdef IBEX
    li t0, 0x10001
    csrw mtvec, t0
    li t0, IRQ_MASK
    csrw mie, t0
    csrsi mstatus, 8
#else
    li t0, ~IRQ_MASK
    .insn r 0x0b, 0, 3, zero, t0, zero
#endif
#endif
    call main
1:  j 1b

#ifdef WITH_IRQ
.balign 4
.global handler
handler:
    addi sp, sp, -16
    sw t0, 0(sp)
    sw t1, 4(sp)
    li t0, IO_BASE
    lw t1, 16(t0)
    sw t1, 16(t0)
    la t0, serviced
    sw t1, 0(t0)
    lw t0, 0(sp)
    lw t1, 4(sp)
    addi sp, sp, 16
#ifdef IBEX
    mret
#else
    .insn r 0x0b, 0, 2, zero, zero, zero
#endif
#endif
