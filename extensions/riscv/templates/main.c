#include "platform.h"
#include <stdint.h>
#define REG(offset) (*(volatile uint32_t *)(IO_BASE + (offset)))
volatile uint32_t serviced;
static volatile uint32_t scratch;

void main(void) {
    scratch = GPIO_VALUE;
    REG(0) = scratch;
    uint32_t result = REG(0) + 1;
#ifdef WITH_IRQ
    REG(12) = 17;
    while (!serviced) {}
    if (REG(16) != 0) result = 0;
#endif
    REG(4) = result;
    REG(8) = 1;
    for (;;) {}
}
