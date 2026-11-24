import { randomInt } from "node:crypto";

// 去掉 0 o 1 l 的 32 個字元；32 整除 2^32，randomInt 無取模偏差。
const ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";

export function makeGiftCode(): string {
  return Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
}

export const isGiftCode = (value: string) => /^[abcdefghijkmnpqrstuvwxyz2-9]{12}$/.test(value);
