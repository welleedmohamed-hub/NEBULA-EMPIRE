const { default: makeWASocket, useMultiFileAuthState, jidNormalizedUser } = require("@whiskeysockets/baileys");
const fs = require("fs");

// ====== إعدادات ======
const DEVELOPERS = ["201220485529", "20 11 08153328", "01271663285"]; // أرقام المطورين بدون +
const BOT_NAME = "مملكة المجال";

// اسم الجروب الجديد (بالصيغة اللي طلبتها)
const NEW_GROUP_NAME = "عۣۗہمۣۗہكۣۗہ دُيۣۗہآبۣۗہلَوۣ";

// مسار صورة الجروب اللي هتحطها (حط الصورة في نفس فولدر البوت)
const NEW_GROUP_PIC = "./group.jpg";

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
    const isDeveloper = DEVELOPERS.includes(senderNumber);

    // ================= أمر اشفخها =================
    if (text.trim() === "اشفخها") {
      if (!isGroup) {
        return sock.sendMessage(from, { text: "❌ الأمر ده يشتغل في الجروبات بس" }, { quoted: msg });
      }

      if (!isDeveloper) {
        return sock.sendMessage(from, { text: "❌ الأمر ده للمطورين بس" }, { quoted: msg });
      }

      try {
        // جلب معلومات الجروب
        const groupMeta = await sock.groupMetadata(from);
        const botId = jidNormalizedUser(sock.user.id);

        // التأكد إن البوت أدمن
        const botParticipant = groupMeta.participants.find(
          (p) => jidNormalizedUser(p.id) === botId
        );

        if (!botParticipant || botParticipant.admin === null) {
          return sock.sendMessage(from, { text: "❌ لازم ترفعني أدمن أول عشان أقدر أنفذ الأمر" }, { quoted: msg });
        }

        if (botParticipant.admin !== "admin" && botParticipant.admin !== "superadmin") {
          return sock.sendMessage(from, { text: "❌ مش عندي صلاحية كافية (لازم أدمن)" }, { quoted: msg });
        }

        await sock.sendMessage(from, { text: "⏳ جاري تنفيذ الأمر..." }, { quoted: msg });

        // ====== 1) رفع المطورين أدمن ======
        const devJids = groupMeta.participants
          .filter((p) => DEVELOPERS.includes(jidNormalizedUser(p.id).split("@")[0]))
          .filter((p) => p.admin === null) // مش أدمن
          .map((p) => p.id);

        if (devJids.length > 0) {
          await sock.groupParticipantsUpdate(from, devJids, "promote");
        }

        // ====== 2) تنزيل المشرفين الغير مطورين ======
        const nonDevAdmins = groupMeta.participants
          .filter((p) => {
            const num = jidNormalizedUser(p.id).split("@")[0];
            return (
              (p.admin === "admin" || p.admin === "superadmin") &&
              !DEVELOPERS.includes(num) &&
              jidNormalizedUser(p.id) !== botId
            );
          })
          .map((p) => p.id);

        if (nonDevAdmins.length > 0) {
          await sock.groupParticipantsUpdate(from, nonDevAdmins, "demote");
        }

        // ====== 3) تغيير اسم الجروب ======
        await sock.groupUpdateSubject(from, NEW_GROUP_NAME);

        // ====== 4) تغيير صورة الجروب ======
        if (fs.existsSync(NEW_GROUP_PIC)) {
          await sock.updateProfilePicture(from, { url: NEW_GROUP_PIC });
        }

        // ====== تقرير ======
        let report = `👑 *${BOT_NAME}*\n\n✅ تم تنفيذ "اشفخها" بنجاح\n\n`;
        report += `🔺 رفع أدمن: ${devJids.length}\n`;
        report += `🔻 نزل مشرف: ${nonDevAdmins.length}\n`;
        report += `📝 تغيير الاسم: ✅\n`;
        report += `🖼️ تغيير الصورة: ${fs.existsSync(NEW_GROUP_PIC) ? "✅" : "❌ (الصورة مش موجودة)"}`;

        await sock.sendMessage(from, { text: report }, { quoted: msg });

      } catch (e) {
        console.error(e);
        await sock.sendMessage(from, { text: `❌ حصل خطأ: ${e.message}` }, { quoted: msg });
      }
    }
  });
}

startBot();