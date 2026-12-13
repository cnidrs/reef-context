import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export const pin='805bdf41b0fae43d34df6c382585824f7b3a0b3d086ed6c9f276f2f61e048b45';
if(process.argv.length!==3)throw Error('supply exactly one compiled bundle path');
const file=resolve(process.argv[2]);
if(createHash('sha256').update(readFileSync(file)).digest('hex')!==pin)throw Error('wrong bundle');
export const {Run}=await import(pathToFileURL(file).href);

