import { randomBytes, scryptSync } from 'node:crypto';
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const password = Buffer.concat(chunks).toString().replace(/\r?\n$/, '');
if (password.length < 14 || password.length > 128) throw new Error('Нууц үг 14–128 тэмдэгттэй байна.');
const salt = randomBytes(16);
console.log(salt.toString('hex') + ':' + scryptSync(password, salt, 64).toString('hex'));
