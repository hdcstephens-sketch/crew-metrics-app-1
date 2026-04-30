import { Buffer } from 'buffer';

export function decodeBase64(value: string) {
  return Uint8Array.from(Buffer.from(value, 'base64'));
}

export function encodeBytes(bytes: number[]) {
  return Buffer.from(Uint8Array.from(bytes)).toString('base64');
}

export function readUInt16LE(bytes: Uint8Array, offset: number) {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
}

export function readUInt24LE(bytes: Uint8Array, offset: number) {
  return (
    (bytes[offset] ?? 0) |
    ((bytes[offset + 1] ?? 0) << 8) |
    ((bytes[offset + 2] ?? 0) << 16)
  );
}
