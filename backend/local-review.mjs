// Local task workspace only. Never expose the workstation's mailer to remote clients.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';

function enqueue(recipient, message) {
  return new Promise((resolve, reject) => {
    const mail = spawn('/usr/sbin/sendmail', ['-i', '--', recipient], { stdio: ['pipe', 'ignore', 'ignore'], timeout: 30000 });
    mail.on('error', reject);
    mail.stdin.on('error', reject);
    mail.on('close', code => code === 0 ? resolve() : reject(new Error('Mailer rejected submission')));
    mail.stdin.end(message);
  });
}

const encode = text => Buffer.from(text).toString('base64');
const wrap = data => data.match(/.{1,76}/g).join('\r\n');
const maxBytes = 20 * 1024 * 1024;
const pending = new Set();

export function reviewHandler(deliver = enqueue) {
  return async (req, res, next) => {
    if (req.url !== '/api/external-review') return next();
    const reply = status => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ accepted: status === 202 }));
    };
    const host = req.headers.host;
    if (req.method !== 'POST' || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
      || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)
      || req.headers.origin !== 'http://' + host || req.headers['x-hmg-review'] !== 'technical'
      || req.headers['sec-fetch-site'] !== 'same-origin') return reply(403);
    const length = Number(req.headers['content-length']);
    if (!Number.isSafeInteger(length) || length < 1 || length > maxBytes) return reply(413);
    let form;
    try {
      const data = [];
      for await (const chunk of req) data.push(chunk);
      form = await new Response(Buffer.concat(data), { headers: { 'Content-Type': req.headers['content-type'] } }).formData();
    } catch { return reply(400); }
    const recipient = form.get('recipient');
    const file = form.get('attachment');
    const meta = Object.fromEntries(['project','regulation','taskId','templateId','operator'].map(key => [key,form.get(key)]));
    if (Object.values(meta).some(v => typeof v !== 'string' || !v || v.length > 512 || /[\r\n\0]/.test(v))
      || typeof recipient !== 'string' || recipient.length > 200 || !/^[a-z0-9_+][a-z0-9._+-]*@[a-z0-9.-]+\.[a-z]{2,}$/i.test(recipient)
      || !file?.size || !/\.(docx|pdf)$/i.test(file.name)) return reply(400);
    const pdf = /\.pdf$/i.test(file.name);
    const bytes = Buffer.from(await file.arrayBuffer());
    if (!bytes.subarray(0, pdf ? 5 : 4).equals(Buffer.from(pdf ? '%PDF-' : 'PK\x03\x04'))) return reply(400);
    if (pending.has(meta.taskId)) return reply(409);
    pending.add(meta.taskId);
    const boundary = randomUUID();
    const type = pdf ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const message = [
      'To: ' + recipient, 'Subject: =?UTF-8?B?' + encode('技术资料外部审核') + '?=', 'MIME-Version: 1.0',
      'Content-Type: multipart/mixed; boundary="' + boundary + '"', '',
      '--' + boundary, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '',
      wrap(encode('请审核附件中的技术资料。\n任务编号：' + meta.project + '\n法规编号：' + meta.regulation)),
      '--' + boundary, 'Content-Type: ' + type, 'Content-Transfer-Encoding: base64',
      "Content-Disposition: attachment; filename*=UTF-8''" + encodeURIComponent(file.name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16)),
      '', wrap(bytes.toString('base64')), '--' + boundary + '--', ''
    ].join('\r\n');
    let status = 502;
    try {
      await deliver(recipient, message);
      status = 202;
    } catch { /* Never expose mailer diagnostics to the browser. */ }
    finally { pending.delete(meta.taskId); }
    console.info('technical-review', JSON.stringify({ ...meta, time: new Date().toISOString(), accepted: status === 202 }));
    reply(status);
  };
}

