const { default: makeWASocket, useMultiFileAuthState, jidNormalizedUser } = require("@whiskeysockets/baileys");

// ====== حط أرقام المطورين هنا (بصيغة دولية بدون +) ======
const DEVELOPERS = ["201271663285", "201220485529", "20 11 08153328"];

// ====== اسم البوت ======
const BOT_NAME = "مملكة المجال";

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState("auth_info");
  const sock = makeWASocket({ auth: state, printQRInTerminal: true });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("messages.upsert", async ({ messages }) => {
    const msg = messages[0];
    if (!msg.message || msg.key.fromMe) return;

    const from = msg.key.remoteJid;
    const sender = jidNormalizedUser(msg.key.participant || msg.key.remoteJid);
    const senderNumber = sender.split("@")[0];

    const text =
      msg.message.conversation ||
      msg.message.extendedTextMessage?.text ||
      "";

    const isGroup = from.endsWith("@g.us");

    // ================= أمر ارفعني =================
    if (text.trim() === "ارفعني") {
      if (!isGroup) {
        return sock.sendMessage(from, { text: "❌ الأمر ده يشتغل في الجروبات بس" }, { quoted: msg });
      }

      // التأكد إن اللي كتب الأمر مطور
      if (!DEVELOPERS.includes(senderNumber)) {
        return sock.sendMessage(from, { text: "❌ الأمر ده للمطورين بس" }, { quoted: msg });
      }

      try {
        // جلب معلومات الجروب
        const groupMeta = await sock.groupMetadata(from);

        // التأكد إن البوت مشرف
        const botId = jidNormalizedUser(sock.user.id);
        const botParticipant = groupMeta.participants.find(
          (p) => jidNormalizedUser(p.id) === botId
        );

        if (!botParticipant || botParticipant.admin === null) {
          return sock.sendMessage(from, { text: "❌ لازم ترفعني مشرف أول عشان أقدر أرفعك" }, { quoted: msg });
        }

        // التأكد إن البوت عنده صلاحية الرفع (admin)
        if (botParticipant.admin !== "admin" && botParticipant.admin !== "superadmin") {
          return sock.sendMessage(from, { text: "❌ مش عندي صلاحية رفع المشرفين" }, { quoted: msg });
        }

        // التأكد إن المستخدم مش مشرف بالفعل
        const targetParticipant = groupMeta.participants.find(
          (p) => jidNormalizedUser(p.id) === sender
        );

        if (targetParticipant && (targetParticipant.admin === "admin" || targetParticipant.admin === "superadmin")) {
          return sock.sendMessage(from, { text: "✅ إنت مشرف بالفعل" }, { quoted: msg });
        }

        // رفع المستخدم مشرف
        await sock.groupParticipantsUpdate(from, [sender], "promote");

        await sock.sendMessage(from, {
          text: `✅ تم رفعك مشرف يا @${senderNumber}\n👑 البوت: ${BOT_NAME}`,
          mentions: [sender],
        }, { quoted: msg });

      } catch (e) {
        console.error(e);
        await sock.sendMessage(from, { text: `❌ حصل خطأ: ${e.message}` }, { quoted: msg });
      }
    }
  });
}

startBot();