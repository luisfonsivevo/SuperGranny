/* Numeric helpers matching the x87/MSVC code in prog.exe.
   The game computes in x87 registers and rounds whenever it stores to a float variable; single() is that store.
   Doubles stand in for the 80-bit registers (the difference does not show at these magnitudes). */
export const single = Math.fround
/** _ftol (0x488bc0): truncate toward zero to int32. */
export const ftol = (x: number) => (x < 0 ? Math.ceil(x) : Math.floor(x)) | 0
/** floor 0x488fb0 / ceil 0x488e90 on a double. */
export const floor = Math.floor
export const ceil = Math.ceil
/** (int)x >> 5 as the compiler emits it for signed division by 32 (rounds toward zero). */
export const cellOf = (i: number) => ((i + ((i >> 31) & 31)) >> 5)

/** MSVC CRT rand(): holdrand = holdrand*214013 + 2531011; return (holdrand >> 16) & 0x7fff. */
let holdrand = 1
export function srand(seed: number) { holdrand = seed >>> 0 }
export function rand(): number {
  holdrand = (Math.imul(holdrand, 214013) + 2531011) >>> 0
  return (holdrand >>> 16) & 0x7fff
}
/** rand()/32767.0 as the game writes it (double). */
export const randUnit = () => rand() / 32767.0
