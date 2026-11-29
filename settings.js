const settings = {
  packname: 'ultrax-major bot',
  author: '‎',
  botName: 'ultrax-major bot',
  botOwner: 'major', // Your name
  // The owner number is derived from the linked WhatsApp session at runtime.
  ownerNumber: process.env.BOT_OWNER_NUMBER || '',
  // Optional developer numbers, comma-separated in ULTRAX_DEV_NUMBERS.
  devNumbers: (process.env.ULTRAX_DEV_NUMBERS || '')
    .split(',')
    .map(value => value.trim())
    .filter(Boolean),
  giphyApiKey: process.env.GIPHY_API_KEY || '',
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || '',
  stickerBridgeUrl: process.env.STICKER_BRIDGE_URL || '',
  stickerBridgeApiKey: process.env.STICKER_BRIDGE_API_KEY || '',
  commandMode: 'private',
  maxStoreMessages: 20,
  verifiedBadge: true,
  storeWriteInterval: 30000,
  description: 'This is a bot for managing group commands and automating tasks.',
  version: '12.7',
  timezone: 'Africa/Lagos',
};

module.exports = settings;
