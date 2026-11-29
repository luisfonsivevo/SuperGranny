/* Numeric helpers matching the x87/MSVC code in granny.exe.
   The game computes in x87 registers and rounds whenever it stores to a float variable; single() is that store.
   Doubles stand in for the 80-bit registers (the difference does not show at these magnitudes). */
export const single = Math.fround
/** _ftol (0x42f93c): truncate toward zero to int32. */
export const ftol = (x: number) => (x < 0 ? Math.ceil(x) : Math.floor(x)) | 0
/** (int)x >> 5 as the compiler emits it for signed division by 32 (rounds toward zero). */
export const cellOf = (i: number) => (i + ((i >> 31) & 31)) >> 5

/** MSVCRT rand(): holdrand = holdrand*214013 + 2531011; return (holdrand >> 16) & 0x7fff. The game seeds it with the time
    (srand(time(NULL)) in the game's init 0x407e10). */
let holdrand = Math.trunc(Date.now() / 1000) >>> 0
export function srand(seed: number) {
  holdrand = seed >>> 0
}
export function rand(): number {
  holdrand = (Math.imul(holdrand, 214013) + 2531011) >>> 0
  return (holdrand >>> 16) & 0x7fff
}
/** rand() * 3.05185094e-05 (DAT_0043533c), the game's rand() / 32767 */
export const randUnit = () => Math.fround(rand() * Math.fround(3.05185094e-5))
