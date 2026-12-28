// A word of two letters as a number: the two UTF-16 units, so that numbers and texts are in one order. Most words of a Japanese title are such
// (`cut-words.ts`), and Ether's engine puts numbers in order, and tells two apart, natively.

export const pairOf = (first: number, second: number): number => first * 65_536 + second;
export const pairText = (pair: number): string => String.fromCharCode(pair / 65_536, pair % 65_536);
