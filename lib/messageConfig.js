// Was previously faking a forwarded-newsletter badge (forwardingScore +
// isForwarded + forwardedNewsletterMessageInfo) on every message that
// spread ...channelInfo — which is most of the bot's replies, including
// the first message a brand-new DM contact ever gets. That's exactly the
// pattern WhatsApp's anti-abuse system watches for and can act on with an
// account-level logout. Removed; contextInfo left as an empty object so
// every `...channelInfo` call site keeps working unchanged.
const channelInfo = {
    contextInfo: {}
};

module.exports = {
    channelInfo: channelInfo
};
