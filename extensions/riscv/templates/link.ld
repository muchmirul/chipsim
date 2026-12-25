ENTRY(_start)
MEMORY { ram (rwx) : ORIGIN = 0x10000, LENGTH = @RAM@ }
_stack = ORIGIN(ram) + LENGTH(ram);
SECTIONS {
  .vector 0x10040 : { KEEP(*(.vector)) } > ram
  .text 0x10080 : { KEEP(*(.text.start)) *(.text*) *(.rodata*) } > ram
  .data : { *(.data*) *(.sdata*) } > ram
  .bss : { *(.bss*) *(.sbss*) *(COMMON) } > ram
  ASSERT(. <= _stack - 256, "reserve 256 bytes for stack")
}
