
/**
 * 👑 مملكة المجال | إدارة الجروبات
 * ملف: plugins/ادارة-الجروبات.js
 * Baileys - CommonJS
 */

const warnings = new Map();

module.exports = async (sock, m) => {
  try {
    const text =
      m.text ||
      m.message?.conversation ||
      m.message?.extendedTextMessage?.text ||
      "";

    const command = text.trim().split(/\s+/)[0];
    const jid = m.key.remoteJid;

    if (!jid || !jid.endsWith("@g.us")) return;

    const commands = [
      ".القوانين", ".معلومات", ".قفل", ".فتح",
      ".حذف", ".طرد", ".رفع", ".تنزيل", ".تحذير"
    ];

    if (!commands.includes(command)) return;

    const metadata = await sock.groupMetadata(jid);
    const participants = metadata.participants;

    const sender = m.key.participant || m.key.remoteJid;
    const senderData = participants.find(p => p.id === sender);

    const isAdmin =
      senderData?.admin === "admin" ||
      senderData?.admin === "superadmin";

    const botJid = sock.user.id.split(":")[0] + "@s.whatsapp.net";
    const botData = participants.find(p => p.id === botJid);

    const botAdmin =
      botData?.admin === "admin" ||
      botData?.admin === "superadmin";

    const reply = (msg) =>
      sock.sendMessage(jid, { text: msg }, { quoted: m });

    // القوانين
    if (command === ".القوانين") {
      return reply(
        "📜 قوانين المجموعة\n\n" +
        "1- احترام جميع الأعضاء.\n" +
        "2- ممنوع السب والإهانة.\n" +
        "3- ممنوع الإعلانات بدون إذن.\n" +
        "4- ممنوع إزعاج الأعضاء.\n\n" +
        "👑 مملكة المجال"
      );
    }

    // معلومات المجموعة
    if (command === ".معلومات") {
      return reply(
        "🏰 معلومات المجموعة\n\n" +
        "📛 الاسم: " + metadata.subject + "\n" +
        "👥 عدد الأعضاء: " + participants.length + "\n" +
        "👑 البوت: مملكة المجال"
      );
    }

    // قفل المجموعة
    if (command === ".قفل") {
      if (!isAdmin) return reply("❌ الأمر للمشرفين فقط.");
      if (!botAdmin) return reply("❌ لازم البوت يكون مشرف.");

      await sock.groupSettingUpdate(jid, "announcement");
      return reply("🔒 تم قفل إرسال الرسائل للأعضاء.");
    }

    // فتح المجموعة
    if (command === ".فتح") {
      if (!isAdmin) return reply("❌ الأمر للمشرفين فقط.");
      if (!botAdmin) return reply("❌ لازم البوت يكون مشرف.");

      await sock.groupSettingUpdate(jid, "not_announcement");
      return reply("🔓 تم فتح المجموعة.");
    }

    // حذف رسالة
    if (command === ".حذف") {
      if (!isAdmin) return reply("❌ الأمر للمشرفين فقط.");
      if (!botAdmin) return reply("❌ لازم البوت يكون مشرف.");

      if (!m.message?.extendedTextMessage?.contextInfo?.stanzaId) {
        return reply("⚠️ رد على الرسالة اللي عايز تحذفها.");
      }

      const quoted = m.message.extendedTextMessage.contextInfo;
      const participant = quoted.participant || sender;

      await sock.sendMessage(jid, {
        delete: {
          remoteJid: jid,
          fromMe: participant === botJid,
          id: quoted.stanzaId,
          participant
        }
      });

      return;
    }

    // تحديد العضو المستهدف من الرد أو المنشن
    const context =
      m.message?.extendedTextMessage?.contextInfo;

    const target =
      context?.mentionedJid?.[0] ||
      context?.participant;

    // طرد عضو
    if (command === ".طرد") {
      if (!isAdmin) return reply("❌ الأمر للمشرفين فقط.");
      if (!botAdmin) return reply("❌ لازم البوت يكون مشرف.");
      if (!target) return reply("⚠️ منشن العضو أو رد على رسالته.");

      if (target === botJid || target === sender) {
        return reply("❌ لا يمكن تنفيذ الأمر على نفسك أو البوت.");
      }

      await sock.groupParticipantsUpdate(jid, [target], "remove");
      return reply("✅ تم تنفيذ إزالة العضو.");
    }

    // رفع مشرف
    if (command === ".رفع") {
      if (!isAdmin) return reply("❌ الأمر للمشرفين فقط.");
      if (!botAdmin) return reply("❌ لازم البوت يكون مشرف.");
      if (!target) return reply("⚠️ منشن العضو أو رد على رسالته.");

      await sock.groupParticipantsUpdate(jid, [target], "promote");
      return reply("👑 تم ترقية العضو إلى مشرف.");
    }

    // تنزيل مشرف
    if (command === ".تنزيل") {
      if (!isAdmin) return reply("❌ الأمر للمشرفين فقط.");
      if (!botAdmin) return reply("❌ لازم البوت يكون مشرف.");
      if (!target) return reply("⚠️ منشن العضو أو رد على رسالته.");

      await sock.groupParticipantsUpdate(jid, [target], "demote");
      return reply("⬇️ تم إزالة صلاحيات المشرف.");
    }

    // التحذيرات
    if (command === ".تحذير") {
      if (!isAdmin) return reply("❌ الأمر للمشرفين فقط.");
      if (!target) return reply("⚠️ منشن العضو أو رد على رسالته.");

      const key = jid + "|" + target;
      const count = (warnings.get(key) || 0) + 1;
      warnings.set(key, count);

      return reply(
        "⚠️ تم تسجيل تحذير للعضو.\n" +
        "📊 عدد التحذيرات: " + count
      );
    }

  } catch (err) {
    console.error("مملكة المجال:", err);
  }
};
