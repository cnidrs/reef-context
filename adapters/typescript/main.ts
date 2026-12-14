import { once } from 'node:events';
import { Service } from './service.ts';
import { check, invariant, limits, object, Rejection } from './wire.ts';

const service = new Service();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

async function respond(line: Buffer) {
  invariant(line.length + 1 <= limits.request && !line.includes(13));
  const request: unknown = JSON.parse(decoder.decode(line));
  invariant(object(request));
  const head = { v: 1, id: request.id };
  let reply;
  try {
    check(typeof request.id === 'string');
    reply = { ...head, ok: await service.exchange(request) };
  } catch (err) {
    if (!(err instanceof Rejection)) throw err;
    reply = { ...head, error: err.message };
  }
  const frame = JSON.stringify(reply) + '\n';
  invariant(Buffer.byteLength(frame) <= limits.reply);
  if (!process.stdout.write(frame)) await once(process.stdout, 'drain');
}

try {
  let pending = Buffer.alloc(0);
  for await (const chunk of process.stdin) {
    pending = Buffer.concat([pending, chunk]);
    let end;
    while ((end = pending.indexOf(10)) >= 0) {
      await respond(pending.subarray(0, end));
      pending = pending.subarray(end + 1);
    }
    invariant(pending.length < limits.request);
  }
  invariant(pending.length === 0);
} finally {
  service.store.close();
}
