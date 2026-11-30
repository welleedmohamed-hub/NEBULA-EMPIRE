// ملف: اضافه.js
// وظيفة: إضافة أرقام للجروب + بعت دعوة في الخاص لو الإضافة فشلت
// البراند: مملكة المجال 👑

let handler = async (m, { conn, text, usedPrefix, command }) => {

    // ═══════════════ 1) التحقق من الـ Reply ═══════════════
    if (!m.quoted) {
        return m.reply(
            `⚠️ *اعمل Reply (رد)* على رسالة الأرقام واكتب:\n` +
            `\`${usedPrefix}${command}\`\n\n` +
            `👑 ⌠ مملكة المجال ⌡`
        )
    }

    // ═══════════════ 2) استخراج نص الرسالة ═══════════════
    let quotedText =
        m.quoted.text ||
        m.quoted.body ||
        m.quoted.message?.conversation ||
        m.quoted.message?.extendedTextMessage?.text ||
        m.quoted.message?.imageMessage?.caption ||
        m.quoted.message?.videoMessage?.caption ||
        ''

    if (!quotedText) {
        return m.reply(`❌ مش قادر أقرأ محتوى الرسالة اللي عملت عليها ريبلاي يا ديابلو!`)
    }

    // ═══════════════ 3) استخراج الأرقام ═══════════════
    let numbers = quotedText.match(/\d{10,15}/g)

    if (!numbers || numbers.length === 0) {
        return m.reply(`❌ مش لاقي أرقام في الرسالة اللي عملت عليها ريبلاي يا ديابلو!`)
    }

    let uniqueNumbers = [...new Set(numbers)]

    // ═══════════════ 4) توحيد صيغة الأرقام + الاستبعاد ═══════════════
    const cleanNum = (n) => (n || '').replace(/[^0-9]/g, '')

    let botNumber = cleanNum((conn.user?.id || '').split(':')[0].split('@')[0])
    let senderNum = cleanNum((m.sender || m.participant || '').split('@')[0])
    let ownerNumbers = Array.isArray(global.owner)
        ? global.owner.map(o => cleanNum(typeof o === 'string' ? o : o?.[0] || ''))
        : []

    let excluded = [senderNum, botNumber, ...ownerNumbers].filter(Boolean)

    let targets = uniqueNumbers
        .map(n => cleanNum(n))
        .filter(n => n && !excluded.includes(n))

    if (targets.length === 0) {
        return m.reply(`❌ القائمة فيها أرقامك أو أرقام الإدارة فقط يا ديابلو!`)
    }

    // ═══════════════ 5) ليميت أقصى لحماية البوت ═══════════════
    const MAX_LIMIT = 50
    if (targets.length > MAX_LIMIT) {
        return m.reply(
            `⚠️ العدد كبير جداً (*${targets.length}*) يا ديابلو.\n` +
            `الحد الأقصى في المرة الواحدة: *${MAX_LIMIT}* رقم.`
        )
    }

    // ═══════════════ 6) جلب رابط دعوة الجروب ═══════════════
    let groupCode
    try {
        groupCode = await conn.groupInviteCode(m.chat)
    } catch (e) {
        return m.reply(`❌ البوت مش مشرف في الجروب ده يا ديابلو! لازم يترقى مشرف الأول.`)
    }
    let groupLink = `https://chat.whatsapp.com/${groupCode}`

    await m.reply(
        `⏳ جاري معالجة *${targets.length}* رقم...\n` +
        `⏱️ الوقت المتوقع: ~${Math.ceil(targets.length * 2)} ثانية\n\n` +
        `👑 ⌠ مملكة المجال ⌡`
    )

    // ═══════════════ 7) العدادات ═══════════════
    let addedCount = 0
    let pvCount = 0
    let failedCount = 0
    let failedNumbers = []

    // ═══════════════ 8) دالة إرسال الدعوة في الخاص ═══════════════
    const sendInvite = async (jid) => {
        try {
            await conn.sendMessage(jid, {
                text:
                    `👑 أهلاً بك في *مملكة المجال* 🔱\n\n` +
                    `تمت دعوتك للانضمام إلينا عبر الرابط:\n` +
                    `🔗 ${groupLink}\n\n` +
                    `⌠ مملكة المجال ⌡`
            })
            return true
        } catch {
            return false
        }
    }

    // ═══════════════ 9) اللف على الأرقام ═══════════════
    for (let cleanNumber of targets) {
        let targetJid = cleanNumber + '@s.whatsapp.net'

        try {
            // (أ) فحص وجود الرقم على واتساب
            let check = []
            try {
                check = await conn.onWhatsApp(targetJid) || []
            } catch {
                check = []
            }

            let info = check[0]
            if (!info || !info.exists) {
                failedCount++
                failedNumbers.push(cleanNumber)
                await new Promise(r => setTimeout(r, 1500))
                continue
            }

            let realJid = info.jid || targetJid

            // (ب) محاولة الإضافة
            let response
            try {
                response = await conn.groupParticipantsUpdate(m.chat, [realJid], 'add')
            } catch (err) {
                // فشل الإضافة → ابعت دعوة في الخاص
                let ok = await sendInvite(realJid)
                if (ok) pvCount++
                else {
                    failedCount++
                    failedNumbers.push(cleanNumber)
                }
                await new Promise(r => setTimeout(r, 2000))
                continue
            }

            // (ج) تحليل استجابة السيرفر
            let status =
                response?.[0]?.status ??
                response?.[realJid]?.status ??
                response?.[0]?.content?.status

            let ok =
                status == 200 || status === '200' ||
                (Array.isArray(response) && response[0]?.status == 200)

            if (ok) {
                addedCount++
            } else {
                // مش 200 → دعوة في الخاص
                let sent = await sendInvite(realJid)
                if (sent) pvCount++
                else {
                    failedCount++
                    failedNumbers.push(cleanNumber)
                }
            }

        } catch (err) {
            // أي كراش غير متوقع → دعوة في الخاص كـ fallback
            let sent = await sendInvite(targetJid)
            if (sent) pvCount++
            else {
                failedCount++
                failedNumbers.push(cleanNumber)
            }
        }

        // ═══════════════ فاصل زمني ضد الحظر ═══════════════
        await new Promise(r => setTimeout(r, 2000))
    }

    // ═══════════════ 10) التقرير النهائي ═══════════════
    let report =
        `📊 *تقرير عملية الإضافة يا ديابلو:*\n\n` +
        `✅ اتضافوا للجروب مباشرة: *${addedCount}*\n` +
        `📩 اتبعتلهم دعوة في الخاص: *${pvCount}*\n` +
        `❌ فشلوا (مش على واتساب أو خطأ): *${failedCount}*\n`

    if (failedNumbers.length > 0 && failedNumbers.length <= 10) {
        report += `\n🔻 *الأرقام الفاشلة:*\n`
        report += failedNumbers.map(n => `• ${n}`).join('\n')
        report += `\n`
    }

    report += `\n👑 ⌠ مملكة المجال ⌡`

    await m.reply(report)
}

// ═══════════════ إعدادات الأمر ═══════════════
handler.help = ['اضافة', 'دعوة']
handler.tags = ['admin', 'tools']
handler.command = /^(اضافة|دعوة|add)$/i
handler.group = true
handler.admin = true
handler.botAdmin = true

export default handler