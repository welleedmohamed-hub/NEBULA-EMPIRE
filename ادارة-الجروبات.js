/* ═══════════════════════════════════════════════════════════
   👑 مملكة المجال — إدارة الجروبات المتكاملة
   ═══════════════════════════════════════════════════════════ */

let handler = async (m, { conn, text, args, command, isBotAdmin, isAdmin, isOwner }) => {
  // التأكد إن الأمر في جروب
  if (!m.isGroup) return m.reply('❌ هذا الأمر يخص الجروبات فقط.')
  
  const groupMetadata = await conn.groupMetadata(m.chat)
  const participants = groupMetadata.participants
  const groupName = groupMetadata.subject
  const botJid = conn.user.id.split(':')[0] + '@s.whatsapp.net'

  // دالة مساعدة لجلب العضو المطلوب (بالمنشن أو الرد)
  const getTarget = () => {
    if (m.mentionedJid && m.mentionedJid.length > 0) return m.mentionedJid[0]
    if (m.quoted && m.quoted.sender) return m.quoted.sender
    return null
  }

  const target = getTarget()

  // ─────── أوامر الترقية والتنزيل ───────
  if (command === 'ترقية' || command === 'رفع' || command === 'promote') {
    if (!isAdmin && !isOwner) return m.reply('❌ أنت لست مشرفاً لتستخدم هذا الأمر.')
    if (!isBotAdmin) return m.reply('❌ البوت ليس مشرفاً، لا يمكنني تنفيذ الأمر.')
    if (!target) return m.reply('❌ قم بعمل منشن للعضو أو قم بالرد على رسالته.')

    await conn.groupParticipantsUpdate(m.chat, [target], 'promote')
    return m.reply(`✅ تم ترقية العضو @${target.split('@')[0]} إلى مشرف.`, null, { mentions: [target] })
  }

  if (command === 'تنزيل' || command === 'خفض' || command === 'demote') {
    if (!isAdmin && !isOwner) return m.reply('❌ أنت لست مشرفاً لتستخدم هذا الأمر.')
    if (!isBotAdmin) return m.reply('❌ البوت ليس مشرفاً، لا يمكنني تنفيذ الأمر.')
    if (!target) return m.reply('❌ قم بعمل منشن للعضو أو قم بالرد على رسالته.')

    await conn.groupParticipantsUpdate(m.chat, [target], 'demote')
    return m.reply(`✅ تم تنزيل العضو @${target.split('@')[0]} من الإشراف.`, null, { mentions: [target] })
  }

  // ─────── أوامر الطرد ───────
  if (command === 'طرد' || command === 'kick') {
    if (!isAdmin && !isOwner) return m.reply('❌ أنت لست مشرفاً لتستخدم هذا الأمر.')
    if (!isBotAdmin) return m.reply('❌ البوت ليس مشرفاً، لا يمكنني تنفيذ الأمر.')
    if (!target) return m.reply('❌ قم بعمل منشن للعضو أو قم بالرد على رسالته.')
    if (target === botJid) return m.reply('❌ لا يمكنني طرد نفسي!')

    const isTargetAdmin = participants.find(p => p.id === target)?.admin

    // لو العضو المطلوب طرده مشرف، لازم البوت يكون مالك أو صاحب صلاحية أعلى (حسب واتساب)
    if (isTargetAdmin && !isOwner) return m.reply('❌ لا يمكنني طرد مشرف آخر.')

    await conn.groupParticipantsUpdate(m.chat, [target], 'remove')
    return m.reply(`✅ تم طرد العضو @${target.split('@')[0]} من الجروب.`, null, { mentions: [target] })
  }

  // ─────── قفل وفتح الجروب ───────
  if (command === 'قفل' || command === 'close') {
    if (!isAdmin && !isOwner) return m.reply('❌ أنت لست مشرفاً لتستخدم هذا الأمر.')
    if (!isBotAdmin) return m.reply('❌ البوت ليس مشرفاً، لا يمكنني تنفيذ الأمر.')

    await conn.groupSettingUpdate(m.chat, 'announcement')
    return m.reply('🔒 تم قفل الجروب (المشرفون فقط يمكنهم إرسال الرسائل).')
  }

  if (command === 'فتح' || command === 'open') {
    if (!isAdmin && !isOwner) return m.reply('❌ أنت لست مشرفاً لتستخدم هذا الأمر.')
    if (!isBotAdmin) return m.reply('❌ البوت ليس مشرفاً، لا يمكنني تنفيذ الأمر.')

    await conn.groupSettingUpdate(m.chat, 'not_announcement')
    return m.reply('🔓 تم فتح الجروب (الجميع يمكنهم إرسال الرسائل).')
  }

  // ─────── قفل وفتح التعديل (تغيير اسم/صورة الجروب) ───────
  if (command === 'قفل_التعديل') {
    if (!isAdmin && !isOwner) return m.reply('❌ أنت لست مشرفاً.')
    if (!isBotAdmin) return m.reply('❌ البوت ليس مشرفاً.')
    await conn.groupSettingUpdate(m.chat, 'locked')
    return m.reply('🔒 تم قفل إعدادات الجروب (لا يمكن للأعضاء تغيير الاسم أو الصورة).')
  }

  if (command === 'فتح_التعديل') {
    if (!isAdmin && !isOwner) return m.reply('❌ أنت لست مشرفاً.')
    if (!isBotAdmin) return m.reply('❌ البوت ليس مشرفاً.')
    await conn.groupSettingUpdate(m.chat, 'unlocked')
    return m.reply('🔓 تم فتح إعدادات الجروب (يمكن للأعضاء تغيير الاسم أو الصورة).')
  }

  // ─────── طرد الجميع (للمالك فقط) ───────
  if (command === 'طرد_الجميع' || command === 'kickall') {
    if (!isOwner) return m.reply('❌ هذا الأمر للمطور (المالك) فقط.')
    if (!isBotAdmin) return m.reply('❌ البوت ليس مشرفاً.')

    const notAdmins = participants.filter(p => !p.admin && p.id !== botJid && p.id !== conn.user.id).map(p => p.id)
    if (notAdmins.length === 0) return m.reply('❌ لا يوجد أعضاء عاديين لطردهم.')

    await conn.groupParticipantsUpdate(m.chat, notAdmins, 'remove')
    return m.reply(`✅ تم طرد ${notAdmins.length} عضواً من الجروب.`)
  }

  // ─────── رابط الجروب ───────
  if (command === 'لينك' || command === 'link') {
    if (!isAdmin && !isOwner) return m.reply('❌ أنت لست مشرفاً.')
    if (!isBotAdmin) return m.reply('❌ البوت ليس مشرفاً.')

    const code = await conn.groupInviteCode(m.chat)
    const link = `https://chat.whatsapp.com/${code}`
    return m.reply(`🔗 *رابط الجروب:*\n${link}\n\n📌 *الاسم:* ${groupName}`)
  }

  // ─────── المنشن ───────
  if (command === 'منشن' || command === 'tagall' || command === 'mention') {
    if (!isAdmin && !isOwner) return m.reply('❌ أنت لست مشرفاً.')
    const txt = args.join(' ') || 'انتبهوا يا أعضاء المملكة! 👑'

    let mentions = participants.map(p => p.id)
    let teks = `📢 *منشن عام:* ${txt}\n\n`
    mentions.forEach((id, i) => {
      teks += `${i + 1}. @${id.split('@')[0]}\n`
    })
    
    return conn.sendMessage(m.chat, { text: teks, mentions }, { quoted: m })
  }

  // ─────── معلومات الجروب ───────
  if (command === 'معلومات_الجروب' || command === 'الجروب') {
    let admins = participants.filter(p => p.admin).map(p => p.id)
    let textInfo = `*👥 معلومات الجروب:*\n\n`
    textInfo += `📌 *الاسم:* ${groupName}\n`
    textInfo += `🆔 *المعرف:* ${m.chat}\n`
    textInfo += `👤 *عدد الأعضاء:* ${participants.length}\n`
    textInfo += `👑 *عدد المشرفين:* ${admins.length}\n`
    textInfo += `📝 *الوصف:* ${groupMetadata.desc || 'لا يوجد'}\n\n`
    textInfo += `> 👑 مملكة المجال`

    return m.reply(textInfo)
  }
}

handler.help = ['ترقية', 'تنزيل', 'طرد', 'قفل', 'فتح', 'لينك', 'منشن', 'معلومات_الجروب']
handler.tags = ['group']
handler.command = ['ترقية', 'رفع', 'promote', 'تنزيل', 'خفض', 'demote', 'طرد', 'kick', 'قفل', 'close', 'فتح', 'open', 'قفل_التعديل', 'فتح_التعديل', 'طرد_الجميع', 'kickall', 'لينك', 'link', 'منشن', 'tagall', 'mention', 'معلومات_الجروب', 'الجروب']
handler.group = true
handler.admin = true

export default handler