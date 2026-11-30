const http = require('http');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason
} = require('@whiskeysockets/baileys');

const pino = require('pino');
const qrcode = require('qrcode-terminal');

// سيرفر بسيط عشان Render يتأكد إن الخدمة شغالة على المنفذ المطلوب
const PORT = process.env.PORT || 3000;
http
  .createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Kingdom Almajal Bot is running');
  })
  .listen(PORT, () => {
    console.log(`Server listening on port ${PORT}`);
  });

async function startBot() {
  const { state, saveCreds } =
    await useMultiFileAuthState('./session');

  const sock = makeWASocket({
    auth: state,
    logger: pino({ level: 'silent' }),
    browser: ['مملكة المجال', 'Chrome', '1.0.0']
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', ({ connection, qr, lastDisconnect }) => {
    if (qr) {
      console.log('رمز ربط مملكة المجال:');
      qrcode.generate(qr, { small: true });
    }

    if (connection === 'open') {
      console.log('👑 مملكة المجال متصل بنجاح!');
    }

    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;

      if (code !== DisconnectReason.loggedOut) {
        setTimeout(startBot, 5000);
      } else {
        console.log('الحساب يحتاج إعادة ربط.');
      }
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;

    for (const msg of messages) {
      if (!msg.message || msg.key.fromMe) continue;

      const jid = msg.key.remoteJid;
      const body =
        msg.message.conversation ||
        msg.message.extendedTextMessage?.text || '';

      if (body.trim() === '.منيو') {
        await sock.sendMessage(jid, {
          text: '👑 أهلاً بك في مملكة المجال!\n\n📌 الأوامر:\n.منيو'
        });
      }
    }
  });
}

startBot().catch(console.error);
