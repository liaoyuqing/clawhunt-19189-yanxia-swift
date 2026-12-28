// 重复装载同一组确定性的合成数据，并打印计数与摘要。
import { openDatabase, defaultDbFile } from '../server/db.mjs';
import { seedDatabase, snapshotDigest } from '../server/seed-data.mjs';

const file = defaultDbFile();
const db = openDatabase(file);
seedDatabase(db);
const snap = snapshotDigest(db);
console.log('SEED_DB ' + file);
console.log('SEED_COUNTS ' + JSON.stringify(snap.counts));
console.log('SEED_DIGEST ' + snap.digest);
db.close();
