import { randomInt } from 'node:crypto';
import type { CodeGenerator } from '../../application/ports/CodeGenerator.js';

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** Cryptographically random base62 codes, so codes are not guessable/enumerable. */
export class RandomCodeGenerator implements CodeGenerator {
  constructor(private readonly length: number) {}

  generate(): string {
    let code = '';
    for (let i = 0; i < this.length; i++) {
      code += BASE62.charAt(randomInt(BASE62.length));
    }
    return code;
  }
}
