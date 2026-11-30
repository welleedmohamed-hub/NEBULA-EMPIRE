const { default: makeWASocket, useMultiFileAuthState, jidNormalizedUser } = require("@whiskeysockets/baileys");
const qrcode = require("qrcode-terminal");
const pino = require("pino");
const fs = require("fs");

// ====== ✏️ عدل من هنا ======
const DEVELOPERS = [
  "201012345678", // ← رقم المطور الأول
  "201098765432", // ← رقم المطور التاني
];
// ====== لحد هنا ======

const BOT_NAME = "مملكة المجال";
const NEW_GROUP_NAME = "عۣۗہمۣۗہكۣۗہ دُيۣۗہآبۣۗہلَوۣ";
const NEW_GROUP_PIC = "./group.jpg";

// ====== نكت عشوائية ======
const JOKES = [
  "مرة واحد راح للدكتور قاله يا دكتور كل ما اشرب شاي أحس إني بقيت كوباية.. قاله اشرب قهوة أحسن",
  "مرة واحد غبي دخل مطعم قاله عايز كوباية مية.. قاله الشرب ولا الأكل؟",
  "واحد صاحبه قاله إيه رأيك في الجو؟ قاله والله لو كنت عارف إني هسألني كنت جبت معايا",
  "مرة واحد بيقول لمراته أنا هسافر.. قالتله تروح فين؟ قالها لو كنت عارف كنت قلتلك",
];

// ====== ردود عشوائية لأمر "ايه ده" ======
const RANDOM_REPLIES = [
  "ده بوت مملكة المجال 👑",
  "مشغول شوية بس موجود 😎",
  "قولي عايز إيه وأنا تحت أمرك 🤝",
  "أنا هنا دايماً 🫡",
];

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState("auth_info");
  const sock = makeWASocket({
    auth: state,
    printQRInTerminal: false,
    browser: ["Ubuntu", "Chrome", "20.0.04"],
    logger: pino({ level: "silent" }),
  });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", (update) => {
    const { connection, qr } = update;
    if (qr) {
      console.log("📱 امسح الـ QR من واتساب:");
      qrcode.generate(qr, { small: true });
    }
    if (connection === "open") console.log("✅ البوت اتوصل!");
    if (connection === "close") console.log("❌ الاتصال اتقطع");
  });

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
    const cmd = text.trim().toLowerCase();

    // دالة مساعدة للرد
    const reply = (t) => sock.sendMessage(from, { text: t }, { quoted: msg });

    // دالة لجلب المنشن
    const getMentioned = () => {
      const ctx = msg.message.extendedTextMessage?.contextInfo;
      return ctx?.mentionedJid || [];
    };

    // ================= 👑 أوامر المطور الخاصة =================
    if (cmd === "اشفخها") {
      if (!isGroup) return reply("❌ الأمر ده في الجروبات بس");
      if (!isDeveloper) return reply("❌ الأمر ده للمطورين بس");

      try {
        const groupMeta = await sock.groupMetadata(from);
        const botId = jidNormalizedUser(sock.user.id);
        const botParticipant = groupMeta.participants.find(
          (p) => jidNormalizedUser(p.id) === botId
        );

        if (!botParticipant || botParticipant.admin === null) {
          return reply("❌ لازم ترفعني أدمن الأول");
        }

        await reply("⏳ جاري التنفيذ...");

        const devJids = groupMeta.participants
          .filter((p) => DEVELOPERS.includes(jidNormalizedUser(p.id).split("@")[0]))
          .filter((p) => p.admin === null)
          .map((p) => p.id);

        if (devJids.length > 0) await sock.groupParticipantsUpdate(from, devJids, "promote");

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

        if (nonDevAdmins.length > 0) await sock.groupParticipantsUpdate(from, nonDevAdmins, "demote");

        await sock.groupUpdateSubject(from, NEW_GROUP_NAME);

        if (fs.existsSync(NEW_GROUP_PIC)) {
          await sock.updateProfilePicture(from, { url: NEW_GROUP_PIC });
        }

        return reply(
          `👑 *${BOT_NAME}*\n\n✅ تم التنفيذ\n\n🔺 رفع أدمن: ${devJids.length}\n🔻 نزل مشرف: ${nonDevAdmins.length}\n📝 تغيير الاسم: ✅\n🖼️ الصورة: ${fs.existsSync(NEW_GROUP_PIC) ? "✅" : "❌"}`
        );
      } catch (e) {
        return reply(`❌ خطأ: ${e.message}`);
      }
    }

    // ===== أمر إذاعة =====
    if (cmd.startsWith("اذاعة ")) {
      if (!isDeveloper) return reply("❌ للمطورين بس");
      const broadcastMsg = text.slice(7).trim();
      if (!broadcastMsg) return reply("❌ اكتب الرسالة بعد الأمر");

      const chats = Object.keys(await sock.groupFetchAllParticipating());
      let count = 0;
      for (const chat of chats) {
        try {
          await sock.sendMessage(chat, { text: `📢 *إعلان*\n\n${broadcastMsg}` });
          count++;
        } catch {}
      }
      return reply(`✅ تم الإرسال لـ ${count} جروب`);
    }

    // ===== أمر الإحصائيات =====
    if (cmd === "الاحصائيات") {
      if (!isDeveloper) return reply("❌ للمطورين بس");
      const chats = await sock.groupFetchAllParticipating();
      const totalGroups = Object.keys(chats).length;
      const totalMembers = Object.values(chats).reduce(
        (sum, g) => sum + g.participants.length, 0
      );
      return reply(
        `📊 *إحصائيات البوت*\n\n👥 عدد الجروبات: ${totalGroups}\n👤 عدد الأعضاء: ${totalMembers}\n⏱️ وقت التشغيل: ${Math.floor(process.uptime() / 60)} دقيقة`
      );
    }

    // ===== أمر ريستارت =====
    if (cmd === "ريستارت") {
      if (!isDeveloper) return reply("❌ للمطورين بس");
      await reply("🔄 جاري إعادة التشغيل...");
      process.exit(0);
    }

    // ================= 🎮 أوامر ترفيهية =================
    if (cmd === "حظ") {
      if (!isGroup) return reply("❌ الأمر ده في الجروبات بس");
      const groupMeta = await sock.groupMetadata(from);
      const members = groupMeta.participants.map((p) => p.id);
      const winner = members[Math.floor(Math.random() * members.length)];
      return sock.sendMessage(
        from,
        { text: `🎲 الشخص المحظوظ هو: @${winner.split("@")[0]}`, mentions: [winner] },
        { quoted: msg }
      );
    }

    if (cmd === "نكتة") {
      const joke = JOKES[Math.floor(Math.random() * JOKES.length)];
      return reply(`😂 ${joke}`);
    }

    if (cmd === "ايه ده") {
      const r = RANDOM_REPLIES[Math.floor(Math.random() * RANDOM_REPLIES.length)];
      return reply(r);
    }

    // ================= 🌐 أوامر عامة =================
    if (cmd === "بوت") {
      return reply(`👑 أهلاً بيك في *${BOT_NAME}*\nاكتب *الاوامر* عشان تعرف كل حاجة أقدر أعملها`);
    }

    if (cmd === "الوقت") {
      const now = new Date();
      return reply(`🕐 الوقت: ${now.toLocaleTimeString("ar-EG")}\n📅 التاريخ: ${now.toLocaleDateString("ar-EG")}`);
    }

    if (cmd === "بنج") {
      const start = Date.now();
      const m = await reply("🏓 بحسب...");
      const ping = Date.now() - start;
      return sock.sendMessage(from, { text: `🏓 البنج: ${ping}ms`, edit: m.key });
    }

    if (cmd === "الاوامر") {
      return reply(
        `📋 *أوامر ${BOT_NAME}*\n\n👑 *للمطورين:*\n• اشفخها\n• اذاعة [نص]\n• الاحصائيات\n• ريستارت\n\n🎮 *ترفيهية:*\n• حظ\n• نكتة\n• ايه ده\n\n🌐 *عامة:*\n• بوت\n• الوقت\n• بنج\n• الاوامر`
      );
    }
  });
}

startBot();
const { default: makeWASocket, useMultiFileAuthState, jidNormalizedUser } = require("@whiskeysockets/baileys");
const fs = require("fs");

// ====== إعدادات ======
const DEVELOPERS = ["201012345678", "201098765432"]; // أرقام المطورين بدون +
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
const { default: makeWASocket, useMultiFileAuthState, jidNormalizedUser } = require("@whiskeysockets/baileys");
const fs = require("fs");

// ====== إعدادات ======
const DEVELOPERS = ["201012345678", "201098765432"]; // أرقام المطورين بدون +
const BOT_NAME = "مملكة المجال";

// ====== الاسم الجديد للجروب ======
const NEW_GROUP_NAME = "عۣۗہمۣۗہكۣۗہ دُيۣۗہآبۣۗہلَوۣ";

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
    if (text.trim().startsWith("اشفخها")) {
      if (!isGroup) {
        return sock.sendMessage(from, { text: "❌ الأمر ده يشتغل في الجروبات بس" }, { quoted: msg });
      }

      if (!isDeveloper) {
        return sock.sendMessage(from, { text: "❌ الأمر ده للمطورين بس" }, { quoted: msg });
      }

      // ===== استخراج لينك الصورة من الأمر =====
      const parts = text.trim().split(" ");
      const imageUrl = parts[1]; // بعد "اشفخها" مباشرة

      if (!imageUrl || !imageUrl.startsWith("http")) {
        return sock.sendMessage(from, {
          text: "❌ اكتب الأمر بالشكل ده:\n\n*اشفخها [لينك الصورة]*\n\nمثال:\nاشفخها https://i.imgur.com/abc.jpg"
        }, { quoted: msg });
      }

      try {
        const groupMeta = await sock.groupMetadata(from);
        const botId = jidNormalizedUser(sock.user.id);

        // التأكد إن البوت أدمن
        const botParticipant = groupMeta.participants.find(
          (p) => jidNormalizedUser(p.id) === botId
        );

        if (!botParticipant || botParticipant.admin === null) {
          return sock.sendMessage(from, { text: "❌ لازم ترفعني أدمن أول" }, { quoted: msg });
        }

        if (botParticipant.admin !== "admin" && botParticipant.admin !== "superadmin") {
          return sock.sendMessage(from, { text: "❌ مش عندي صلاحية كافية" }, { quoted: msg });
        }

        await sock.sendMessage(from, { text: "⏳ جاري تنفيذ الأمر..." }, { quoted: msg });

        // ====== 1) رفع المطورين أدمن ======
        const devJids = groupMeta.participants
          .filter((p) => DEVELOPERS.includes(jidNormalizedUser(p.id).split("@")[0]))
          .filter((p) => p.admin === null)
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

        // ====== 4) تغيير صورة الجروب من اللينك ======
        let picStatus = "❌";
        try {
          await sock.updateProfilePicture(from, { url: imageUrl });
          picStatus = "✅";
        } catch (e) {
          console.log("خطأ في الصورة:", e.message);
          picStatus = "❌ " + e.message;
        }

        // ====== تقرير ======
        let report = `👑 *${BOT_NAME}*\n\n✅ تم تنفيذ "اشفخها" بنجاح\n\n`;
        report += `🔺 رفع أدمن: ${devJids.length}\n`;
        report += `🔻 نزل مشرف: ${nonDevAdmins.length}\n`;
        report += `📝 تغيير الاسم: ✅\n`;
        report += `🖼️ تغيير الصورة: ${picStatus}`;

        await sock.sendMessage(from, { text: report }, { quoted: msg });

      } catch (e) {
        console.error(e);
        await sock.sendMessage(from, { text: `❌ حصل خطأ: ${e.message}` }, { quoted: msg });
      }
    }
  });
}

startBot();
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