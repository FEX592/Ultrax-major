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
┃ ⌬ .kickall
┃ ⌬ .ban @user
┃ ⌬ .unban @user
┃ ⌬ .warn @user
┃ ⌬ .warnings @user
┃ ⌬ .delete / .del
┃ ⌬ .antilink
┃ ⌬ .antitag <on/off>
┃ ⌬ .antigstatus <on/off>
┃ ⌬ .antighost <on/off/status>
┃ ⌬ .antibadword
	┃ ⌬ .antibot <on/off>
	┃ ⌬ .antigstag <on/off>
		┃ ⌬ .welcome <on/off>
		┃ ⌬ .goodbye <on/off>
			┃ ⌬ .guard <on/off>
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
┃ ⌬ .revoke / .anularlink
┃ ⌬ .clear
┃ ⌬ .muteuser @user
┃ ⌬ .unmuteuser @user
┃ ⌬ .rblock
┃ ⌬ .topmembers
┃ ⌬ .pardon @user <duration>
┃ ⌬ .antighost pardon @user <duration>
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
