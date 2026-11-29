'use strict';
const sendMenu = require('../lib/menuMedia');

const { errorBox } = require('../lib/styleBox');
async function adminMenu(sock, chatId, message) {
    try {
        const text =
`╭━━━━[ 👮 *admin commands* ]━━━━
┃ ⌬ .mute <minutes | hours:mins>
┃ ⌬ .unmute
┃ ⌬ .mutesch <time> (eg .mutesch 11:00pm)
┃ ⌬ .unmutesch <time> (eg .unmutesch 9:00am)
┃ ⌬ .promote @user
┃ ⌬ .demote @user
┃ ⌬ .kick @user
┃ ⌬ .ban @user
┃ ⌬ .unban @user
┃ ⌬ .warn @user
┃ ⌬ .warnings @user
┃ ⌬ .delete / .del
┃ ⌬ .antilink
┃ ⌬ .antitag <on/oғғ>
┃ ⌬ .antigstatus <on/oғғ>
┃ ⌬ .antighost <on/oғғ/status>
┃ ⌬ .antibadword
	┃ ⌬ .antibot <on/oғғ>
	┃ ⌬ .antigstag <on/oғғ>
		┃ ⌬ .welcome <on/oғғ>
		┃ ⌬ .goodbye <on/oғғ>
			┃ ⌬ .guard <on/oғғ>
			┃ ⌬ .guard set <code/poll/random>
			┃ ⌬ .guard test <code/poll>
			┃ ⌬ .chatbot
┃ ⌬ .hidetag <message>
┃ ⌬ .tag <message>
┃ ⌬ .tagall
┃ ⌬ .tagnotadmin
┃ ⌬ .setgdesc <description>
┃ ⌬ .setgname <new name>
┃ ⌬ .setgpp (reply img)
┃ ⌬ .resetlink
┃ ⌬ .clear
┃ ⌬ .muteuser @user
┃ ⌬ .unmuteuser @user
┃ ⌬ .rblock
┃ ⌬ .topmembers
┃ ⌬ .antighost pardon @user <3d>
┃ ⌬ .unpardon @user
┃ ⌬ .accept <number/all>
┃ ⌬ .decline <number/all>
╰━━━━[ _For group admins only 👮_ ]━━━━`;
        await sendMenu(sock, chatId, message, text);
    } catch (err) {
        console.error('Error in admin menu:', err);
        await sock.sendMessage(chatId, { text: errorBox('Failed to send admin menu.') }, { quoted: message });
    }
}

module.exports = adminMenu;
