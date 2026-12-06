// A second connection to the database file, in its own thread, for busy-timeout.test.ts: SQLite
// connections in one thread cannot wait for each other, as the waiting one blocks the thread.
import { parentPort as port, workerData } from 'node:worker_threads';
import Database from 'better-sqlite3';
import { setUpConnection } from './sqlite.js';

const parentPort = /** @type {import('node:worker_threads').MessagePort} */ (port);

const { path, mode, holdMs = 0, writes = 0 } = workerData;
const client = new Database(path);
setUpConnection(client);
/** @param {number} ms */
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

if (mode === 'hold') {
  // Takes the write lock, says so, keeps it a while, then commits.
  client.exec('begin immediate');
  client.prepare("insert into hammer (who) values ('holder')").run();
  parentPort.postMessage('locked');
  pause(holdMs);
  client.exec('commit');
} else {
  // Many short write transactions, as fast as it can.
  const insert = client.prepare('insert into hammer (who) values (?)');
  const save = client.transaction((i) => {
    insert.run(`${workerData.who}-${i}`);
    pause(1);
  });
  let failures = 0;
  for (let i = 0; i < writes; i++) {
    try {
      save(i);
    } catch {
      failures++;
    }
  }
  parentPort.postMessage({ failures });
}
client.close();
