declare module 'fast-text-encoding' {
  export class TextDecoder {
    constructor(label?: string, options?: { fatal?: boolean; ignoreBOM?: boolean });
    decode(input?: ArrayBuffer | ArrayBufferView): string;
  }
  export class TextEncoder {
    encode(input?: string): Uint8Array;
  }
}

declare module 'js-md5' {
  interface Md5 {
    (message: string | ArrayBuffer | Uint8Array): string;
    hex(message: string | ArrayBuffer | Uint8Array): string;
    arrayBuffer(message: string | ArrayBuffer | Uint8Array): ArrayBuffer;
    base64(message: string | ArrayBuffer | Uint8Array): string;
  }
  const md5: Md5;
  export default md5;
}

declare module 'react-native-qrcode-svg' {
  import type { Component } from 'react';

  export interface QRCodeProps {
    value: string;
    size?: number;
    color?: string;
    backgroundColor?: string;
    quietZone?: number;
    ecl?: 'L' | 'M' | 'Q' | 'H';
    getRef?: (ref: { toDataURL: (callback: (data: string) => void) => void }) => void;
  }

  export default class QRCode extends Component<QRCodeProps> {}
}
