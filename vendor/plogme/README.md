<!-- Copyright (c) 2026 Crysnovax — @crysnovax/baileys -->

# Plogme ⚉

**Plogme** is a Node.js WhatsApp Web client built on the Baileys protocol implementation. It provides authentication, messaging, media uploads, groups, status updates, interactive messages, albums, rich responses, Meta AI-style envelopes, HTML screens, and selected WhatsApp Web protocol features.

> [!IMPORTANT]
> Plogme is a protocol library. WhatsApp server behavior and client rendering can change without notice. Rich responses, HTML primitives, native flows, reels, carousels, and experimental protocol fields may render differently across WhatsApp versions.

[![npm version](https://img.shields.io/npm/v/plogme?style=flat-square)](https://www.npmjs.com/package/plogme)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20-10b981?style=flat-square&logo=node.js)](https://nodejs.org/)
[![Tests](https://img.shields.io/badge/tests-386%20passing-10b981?style=flat-square)](https://github.com/crysnovax/baileys)

## Contents

- [Installation](#installation)
- [Quick start](#quick-start)
- [Authentication and pairing](#authentication-and-pairing)
- [Sending messages](#sending-messages)
- [Media and albums](#media-and-albums)
- [Interactive messages](#interactive-messages)
- [Rich messages](#rich-messages)
- [Rich menus, reels, and grids](#rich-menus-reels-and-grids)
- [HTML screens and built-in apps](#html-screens-and-built-in-apps)
- [Status updates](#status-updates)
- [Groups and group history](#groups-and-group-history)
- [Reports and moderation](#reports-and-moderation)
- [Experimental bot metadata](#experimental-bot-metadata)
- [WhatsApp flows and web views](#whatsapp-flows-and-web-views)
- [View-once utilities](#view-once-utilities)
- [Connection handling](#connection-handling)
- [Security and removed automatic behavior](#security-and-removed-automatic-behavior)
- [Complete public API examples](#complete-public-api-examples)
- [API reference by area](#api-reference-by-area)
  - [Welcome Flow](#welcome-flow)
  - [Payment Messages](#payment-messages)
  - [Message Options](#message-options)
  - [Status and Stories](#status--stories)
  - [Favorites](#favorites)
  - [Newsletter Management](#newsletter-management)
  - [Group Management](#group-management)
  - [Community Management](#community-management)
  - [Profile and Business](#profile--business)
  - [Privacy and Security](#privacy--security)
  - [Utility Methods](#utility-methods)
  - [Meta AI Features](#meta-ai-features)
  - [Events Reference](#events-reference)
  - [Image Processing](#image-processing)
- [Development](#development)
- [License and support](#license-and-support)
- [Credits and attribution](#credits-and-attribution)
- [References](#references)

## Installation

```bash
npm install plogme
```

The package currently requires **Node.js 20 or newer**.

The published package is available from npm:

```bash
npm install plogme
```

Plogme is an ES module package. Use `import` syntax in Node.js projects configured with `"type": "module"`.

> [!WARNING]
> Never commit authentication state, private keys, `.env` files, or downloaded session data. Add your session directory to `.gitignore`.

## Quick start

This is the smallest complete connection example. It saves credentials, reconnects after temporary disconnects, and stops reconnecting after logout.

```js
import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState
} from 'plogme'
import { Boom } from '@hapi/boom'
import pino from 'pino'

async function connect() {
  const { state, saveCreds } = await useMultiFileAuthState('./session')
  const sock = makeWASocket({
    auth: state,
    logger: pino({ level: 'silent' })
  })

  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('connection.update', ({ connection, lastDisconnect }) => {
    if (connection === 'open') {
      console.log('Connected to WhatsApp')
      return
    }

    if (connection !== 'close') return

    const statusCode = new Boom(lastDisconnect?.error)?.output?.statusCode
    if (statusCode === DisconnectReason.loggedOut) {
      console.error('Logged out. Remove the old session and pair again.')
      return
    }

    console.log('Connection closed; reconnecting')
    connect().catch(console.error)
  })

  return sock
}

await connect()
```

## Authentication and pairing

### Multi-file authentication

`useMultiFileAuthState` is the recommended development setup because credentials and keys are stored as separate files.

```js
const { state, saveCreds } = await useMultiFileAuthState('./session')
const sock = makeWASocket({ auth: state })
sock.ev.on('creds.update', saveCreds)
```

### Pairing code

Request a pairing code after creating the socket. Supply a phone number in international format without `+`, spaces, or punctuation.

```js
const code = await sock.requestPairingCode('15551234567')
console.log('Pairing code:', code)
```

Keep the pairing code private and use it only with the WhatsApp account you control.

## Sending messages

### Text, mentions, and reactions

```js
await sock.sendMessage(jid, { text: 'Hello from Plogme' })

await sock.sendMessage(jid, {
  text: 'Hello @15551234567',
  mentions: ['15551234567@s.whatsapp.net']
})

await sock.sendMessage(jid, {
  react: {
    text: '👍',
    key: message.key
  }
})
```

### WhatsApp Channels

Resolve a Channel invite code or a full WhatsApp Channel invite URL without
automatically following the Channel:

```js
const channel = await sock.newsletterGetInviteInfo(
  'https://whatsapp.com/channel/0029Vb6pe77K0IBn48HLKb38'
)

console.log(channel?.id, channel?.name, channel?.description)
```

React to a Channel post with its Channel JID and `serverId`. Pass `null`,
`undefined`, or an empty string to remove the reaction:

```js
await sock.newsletterReactMessage(
  '120363000000000000@newsletter',
  '12345',
  '👍'
)

await sock.newsletterReactMessage(
  '120363000000000000@newsletter',
  '12345',
  null
)
```

### Chat themes and animated wallpapers

Send a chat-theme protocol message with a color scheme and an animated
wallpaper. `chatThemeId` is normalized to the WhatsApp color-scheme form by
adding `@Tonal`; use `colorSchemeId` when you already have the complete value.
`settingTimestampMs` defaults to the current time. The `dimLevel` for animated
and stock wallpapers defaults to `0` and accepts a normalized value from `0` to `1`.

```js
await sock.sendMessage(jid, {
  chatTheme: {
    chatThemeId: 'Royal-Blue',
    animatedWallpaper: {
      id: 'wallpaper-1',
      dimLevel: 0.25
    }
  }
})

// Equivalent explicit color-scheme form:
await sock.sendMessage(jid, {
  chatTheme: {
    colorSchemeId: 'Royal-Blue@Tonal',
    animatedWallpaper: {
      animatedWallpaperId: 'wallpaper-1',
      opacity: 25
    }
  }
})

// Solid-color themes use ARGB values internally. Hex strings and numbers are accepted.
await sock.sendMessage(jid, {
  chatTheme: {
    solidColor: {
      colorLight: '#FFFFFFFF',
      colorDark: '#FF101010',
      doodleColorLight: '#FFCCE8FF',
      doodleColorDark: 0xFF202020,
      isDoodleEnabled: true
    }
  }
})

// The supported color-scheme IDs can also be sent directly:
// Default-Blue@Minimal, Default-Blue@Tonal@Minimal, Emerald@Minimal,
// Emerald@Tonal@Minimal, Pink@Minimal, Red@Minimal, Royal-Blue@Minimal,
// Tyrian-Purple@Minimal, and WhatsApp-Green@Minimal.
await sock.sendMessage(jid, {
  chatTheme: { colorSchemeId: 'Default-Blue@Minimal' }
})

// Upload and apply a custom group wallpaper from a local path, URL, or Buffer.
// The image is encrypted and uploaded with WhatsApp's chat-wallpaper media type.
import { resetGroupWallpaper, setGroupWallpaper } from 'plogme'
await setGroupWallpaper(sock, jid, './wallpaper.jpg')
await setGroupWallpaper(sock, jid, 'https://example.com/wallpaper.jpg', { dimLevel: 0 })
await setGroupWallpaper(sock, jid, buffer)
await resetGroupWallpaper(sock, jid) // Restore WhatsApp's default wallpaper for everyone.

// Request only the chat color-scheme field, without including a wallpaper field.
// Both options are required because WhatsApp's handling of omitted fields is not verified.
import { setGroupColorScheme } from 'plogme'
await setGroupColorScheme(sock, jid, 'Default-Blue@Tonal', {
  scope: 'everyone',
  allowUnverifiedPartialUpdate: true
})

// Equivalent socket convenience method:
await sock.setGroupWallpaper(jid, './wallpaper.jpg')
await sock.resetGroupWallpaper(jid)
// Passing null to setGroupWallpaper is also a reset:
await sock.setGroupWallpaper(jid, null)
```

These helpers send a group `CHAT_THEME_SETTING`; they do not implement WhatsApp's client-only “for me” appearance setting. Passing `scope: 'me'` is rejected before sending, with no fallback to a group-wide change. Baileys does not decide whether a sender is allowed to change a group's design; WhatsApp's server decides, and an awaited helper result does not prove acceptance or application. The result reports `submissionStatus: 'written'` and `serverOutcome: 'unconfirmed'`. A later negative message ACK is exposed through `sock.ev` as a `messages.update` with error status.

The protocol schema has separate color-scheme and wallpaper fields, so the helpers can send either field alone. However, public evidence does not establish whether WhatsApp preserves the omitted component on every supported client/server version. In particular, `setGroupColorScheme` requires explicit opt-in to this unverified partial update. For a custom wallpaper, the existing helper sends the wallpaper field without a color-scheme field; preservation of the current color scheme is likewise not guaranteed by this library.

### Editing and deleting

```js
await sock.sendMessage(jid, {
  text: 'Updated text',
  edit: message.key
})

await sock.sendMessage(jid, {
  caption: 'Updated media caption',
  edit: message.key
})

await sock.sendMessage(jid, {
  delete: message.key
})
```

### Forwarding

```js
await sock.sendMessage(jid, {
  forward: message,
  force: true
})
```

### Profile name and About status

These methods update the connected account's own profile.

```js
await sock.updateProfileName('Cody AI')
await sock.updateProfileStatus('Building helpful WhatsApp tools')
```

### Events and polls

```js
await sock.sendMessage(jid, {
  event: {
    name: 'Meet and Mingle',
    description: 'A scheduled community event.',
    call: 'audio',
    startDate: new Date(Date.now() + 3600000),
    endDate: new Date(Date.now() + 28800000),
    isCancelled: false,
    isScheduleCall: false,
    extraGuestsAllowed: false,
    location: { name: 'Lagos', degreesLatitude: 6.5244, degreesLongitude: 3.3792 }
  }
})

// EventInviteMessage supports call links, cover handles, locations, timestamps, and status.
await sock.sendMessage(jid, {
  eventInvite: {
    eventId: 'release-2026',
    title: 'Plogme release room',
    text: 'Join the release discussion',
    startTime: Math.floor(Date.now() / 1000) + 3600,
    endTime: Math.floor(Date.now() / 1000) + 7200,
    callLink: 'https://call.whatsapp.com/video/example',
    coverImageHandle: 'cover-handle-from-whatsapp',
    locationName: 'Lagos',
    lastUpdatedTsUsec: Date.now() * 1000,
    status: 'ACTIVE'
  }
})

// Plogme already supports sending a live location through the existing
// `location` builder by setting `isLive: true`.
const liveLocationMessage = await sock.sendMessage(jid, {
  location: {
    degreesLatitude: 6.5244,
    degreesLongitude: 3.3792,
    name: 'Lagos',
    isLive: true,
    accuracyInMeters: 10,
    speedInMps: 0
  }
})

// These newer fields are different: they ask the recipient to share a
// location, or update/cancel a request for an existing live location.
await sock.sendMessage(jid, { requestLocation: true })
await sock.sendMessage(jid, {
  requestLocationUpdate: {
    key: liveLocationMessage.key,
    cancel: false,
    senderTimestampMs: Date.now()
  }
})
await sock.sendMessage(jid, {
  requestLocationUpdate: { key: liveLocationMessage.key, cancel: true }
})

// The latest proto also exposes these lower-level fields for forward-compatible relays.
await sock.relayMessage(jid, {
  instantImageMessage: { caption: 'Instant image' }
}, {})
await sock.relayMessage(groupJid, {
  botGroupParticipantMessage: {}
}, {})

// Experimental native Instant media. WhatsApp only delivers these when the
// recipient supports the corresponding Instant Image/Video capability.
await sock.sendInstantImage(jid, imageSource, {
  caption: 'Instant image',
  mimetype: 'image/jpeg'
})
await sock.sendInstantVideo(groupJid, videoSource, {
  caption: 'Instant video',
  mimetype: 'video/mp4'
})

const pollMessage = await sock.sendMessage(jid, {
  poll: {
    name: 'Release preference',
    values: ['Stable', 'Beta'],
    selectableCount: 1,
    endDate: new Date(Date.now() + 28800000),
    hideVoter: false,
    canAddOption: true
  }
})

// Experimental: add an option to a poll that allows additions.
// Use the key from the original poll-creation message.
await sock.sendMessage(jid, {
  pollAddOption: { key: pollMessage.key, optionName: 'Maybe' }
})

// Photo polls: each image is uploaded and sent as a MEDIA_POLL-associated child.
// Values without an image can be mixed in with image options.
await sock.sendMessage(channelJid, {
  poll: {
    name: 'Choose a cover',
    values: [
      { name: 'Purple', image: { url: './purple-cover.jpg' } },
      { name: 'Blue', image: { url: './blue-cover.jpg' } },
      'Other'
    ],
    selectableCount: 1
  }
})
```

Photo polls use WhatsApp's experimental image-poll format: a V3 poll with `pollContentType: IMAGE`, option hashes, and separately associated `pollCreationOptionImageMessage` children. Forwarding a received poll with a generic one-message forward does not automatically collect and resend those associated image children.

#### Stateful poll tracking

`createPollManager()` remembers a poll's options and each voter's latest selection, avoiding double-counting when a voter changes their vote. It accepts decrypted option names, SHA-256 hex strings, or the raw option-hash buffers from WhatsApp:

```js
import { createPollManager } from 'plogme'

const polls = createPollManager()
const sent = await sock.sendMessage(jid, {
  poll: { name: 'Lunch?', values: ['Pizza', 'Sushi'], selectableCount: 1 }
})
polls.register(sent)

// Call after decrypting a poll update:
polls.applyVote(sent.key.id, voterJid, ['Pizza'])
polls.tally(sent.key.id)
polls.winner(sent.key.id) // tie-aware; null until votes exist
console.log(polls.render(sent.key.id))
```

The manager is in-memory; persist its vote state separately if it must survive a process restart.

### Latest WAProto additions

The WAProto generation is selectively updated to WhatsApp Web revision
`2.3000.1056332094` from [@wppconnect/wa-proto](https://github.com/wppconnect-team/wa-proto). The following fields are available through the
generated `proto` namespace and are preserved during encode/decode:

| Surface | What it represents |
| --- | --- |
| `requestLocationMessage` | Ask a chat to share its current location. |
| `requestLocationUpdateMessage` | Request a live-location update or cancel an existing request. |
| `instantImageMessage` | Image content using the newer instant-image message slot. |
| `botGroupParticipantMessage` | Bot participant content for group-addressed protocol messages. |
| `favoriteStickers` | Favorite sticker metadata in history sync. |
| `omittedConversations` | Conversations deliberately omitted from a history-sync batch. |
| `CommunityNestingStateAction` | Community nesting state changes from app-state sync. |
| ARGB wallpaper fields | Light, dark, and doodle wallpaper colors as fixed ARGB values. |
| Event-invite fields | Call link, cover handle, location, update timestamp, and status. |
| `musicMessage` | Native music card envelope with song/artwork URIs and embedded track metadata. |
| `MusicMessage.lyrics` and `MESSAGE_BUBBLE` / `LYRICS` styles | Experimental lyrics line and word-offset payloads; rendering is not verified. |
| `pollAddOptionMessage` | A keyed message that proposes an additional option for an existing poll. |
| Draft synchronization | Conversation drafts and protocol draft-sync payloads, with a validated `buildDraftMessageSync()` protobuf builder; no draft-specific sender or persistence event is exposed. |
| Group membership forms | Form, answer, submission, public-key, and encrypted-answer protobuf messages, with validated form and submission builders; no form transport helper is exposed. |
| Recent-conversations-on-demand sync | History/PDO enum values and a request helper using the existing peer-data operation transport. |
| Status-template attribution and paired-media enums | Additional status and dual-upload metadata values for protobuf serialization. |
| `vpcRequestMessage` | Experimental VPC capability/scope request envelope. |
| `paymentDetailsMessage` | Experimental payment-details metadata envelope; it does not initiate or settle a payment. |
| `groupRootKeyRequest` | Experimental group root-key request envelope addressed by key ID. |

Experimental send-content examples:

```js
import { proto } from 'plogme'

await sock.sendMessage(jid, {
  music: {
    songUri: 'https://example.com/song/42',
    artworkUri: 'https://example.com/artwork/42.jpg',
    embeddedMusic: { songId: '42', title: 'Example track', author: 'Example artist' },
    style: proto.Message.MusicMessage.MusicMessageStyle.VINYL
  }
})

await sock.sendMessage(jid, {
  pollAddOption: { key: originalPoll.key, optionName: 'Maybe' }
})
```

The new direct envelopes also have convenience socket methods. They use the
same encrypted relay path as `sendMessage()` and validate their required
identifiers before sending:

```js
await sock.sendVpcRequest(jid, {
  payloadSchemaVersion: 2,
  requestId: 'vpc-request-1',
  scopeHint: 1 // WA_ONLY; use the generated proto enum for other values
})

await sock.sendPaymentDetails(jid, {
  serviceType: 1, // UPI
  payeeName: 'Example Merchant',
  transactionId: 'transaction-1',
  status: 1 // SUCCESS
})

await sock.sendGroupRootKeyRequest(groupJid, {
  keyId: 'root-key-1'
})

await sock.requestRecentConversationsOnDemand({
  conversationCount: 20,
  messagesPerConversation: 10
})
```

The equivalent `sendMessage()` content aliases are `vpcRequest`,
`paymentDetails`, and `groupRootKeyRequest`; the root-key request is wrapped as
`protocolMessage.groupRootKeyRequest`, while the other generated message fields
are `vpcRequestMessage` and `paymentDetailsMessage`. VPC accepts the fork's
legacy `requestId` or the latest byte-valued `token` field (wire tag 4). The
recent-conversations helper sends PDO type 15 through the existing peer-data
transport. These are experimental protocol surfaces: WhatsApp may
accept, ignore, reject, or render them differently depending on account,
recipient capability, server rollout, and client version. In particular,
`sendPaymentDetails()` only serializes metadata and is not a payment API.

These helpers build protobuf payloads and pass local serialization tests;
that does not guarantee WhatsApp will accept, process, or render them. Draft
sync and membership-form helpers are protobuf builders only; no unverified
stanza, recipient routing, or key-management flow is implied. Music lyrics are
experimental metadata and may not render. Music metadata and URIs must be valid
for the target client. Poll option addition depends on the poll being eligible
for additions and remains subject to WhatsApp's client and server behavior.
Verify each operation from the target WhatsApp version before relying on it in
production.

#### Draft-sync and group membership-form builders

The exported builders validate local inputs and create protobuf values. They do
not send anything. Draft synchronization currently has no verified socket
transport, recipient/device routing, or persistence event in Plogme. Group
membership forms have no verified publish or submission stanza, and the
submission builder does not encrypt or sign answers.

```js
import { buildDraftMessageSync, buildGroupMembershipForm, buildGroupMembershipFormSubmission, proto } from 'plogme'

const draftSync = buildDraftMessageSync({
  chatJid: jid,
  action: proto.DraftMessageSync.Action.SET,
  editTimestampMs: Date.now(),
  draft: { conversation: 'Unsent text' }
})

const form = buildGroupMembershipForm({
  questions: [{ text: 'Why would you like to join?' }],
  memberTagPrompt: 'Your name',
  schemaVersion: 1
})

const submission = buildGroupMembershipFormSubmission({
  questionAnswers: [{
    question: { text: 'Why would you like to join?' },
    answer: 'I know the group'
  }],
  memberTagAnswer: { prompt: 'Your name', memberTag: 'Cody' },
  schemaVersion: 1
})
```

`buildDraftMessageSync()` returns a `Message` whose `protocolMessage` type is
`DRAFT_MESSAGE_SYNC`. Use `Action.SET` with a valid `Message` draft, or `Action.CLEAR`
with a non-zero `clearReason`. The form builders return the corresponding
`GroupMembershipForm` and `GroupMembershipFormSubmission` protobuf values.
These values are useful for local schema work and serialization; they are not
network operations.

The remaining schema containers are also available as validated builders:
`buildConversationDraft()` creates a conversation-draft value,
`buildMembershipFormPublicKeys()` creates the public-key container, and
`buildEncryptedJoinRequestPayload()` wraps bytes that have already been
encrypted by an application-controlled implementation. The latter does not
generate keys or perform encryption. For music metadata,
`buildMusicLyrics()` validates lyric timing and word offsets, while
`buildMusicMessage()` creates the experimental `MusicMessage` value. Lyrics
rendering remains unverified.

There is intentionally no `sendDraftMessageSync()` or membership-form sender
here. Public sources do not establish the required app-state/peer-device route,
join-request stanza, or encryption handshake. A local protobuf builder must not
be presented as a server-backed operation.

#### Status-template attribution

`sendStatusTemplate()` adds a `StatusAttribution` entry to
`contextInfo.statusAttributions` and delegates to the existing `sendStatus()`
path, including its normal recipient handling. This only supplies schema-backed
metadata. It does not create a WhatsApp template, guarantee acceptance, or
guarantee that a client renders the template attribution.

```js
await sock.sendStatusTemplate(
  { text: 'A status post' },
  {
    templateId: 'template-1',
    templateName: 'Example template',
    thumbnailUrl: 'https://example.com/template-preview.jpg'
  },
  { statusJidList: ['15551234567@s.whatsapp.net'] }
)
```

For serialization without sending, use `buildStatusTemplateAttribution()` or
`withStatusTemplateAttribution()`. Existing `contextInfo` values and existing
status attributions are preserved.

Favorite stickers and omitted conversations arrive through the normal history
event. `omittedConversationsProvided` tells consumers that the omission list
was explicitly supplied by WhatsApp, so an incomplete batch is not mistaken
for a complete history:

```javascript
sock.ev.on('messaging-history.set', ({ favoriteStickers, omittedConversations, omittedConversationsProvided }) => {
  if (favoriteStickers?.length) {
    console.log('favorite stickers:', favoriteStickers.length)
  }
  if (omittedConversationsProvided) {
    console.log('history intentionally omitted:', omittedConversations)
  }
})
```

Community nesting changes arrive through `groups.update`. The update contains
the raw proto enum and a convenient boolean:

```javascript
sock.ev.on('groups.update', updates => {
  for (const update of updates) {
    if (update.nestingState !== undefined) {
      console.log('community nested:', update.nested, update.nestingState)
    }
  }
})
```

### Forward and edit

```js
await sock.sendMessage(jid, { forward: message, force: true })
await sock.sendMessage(jid, { delete: message.key })
await sock.sendMessage(jid, { text: 'Updated text', edit: message.key })
await sock.sendMessage(jid, { caption: 'Updated caption', edit: message.key })
```

## Media and albums

### Images, video, audio, documents, and stickers

```js
await sock.sendMessage(jid, {
  image: { url: './image.jpg' },
  caption: 'Image caption'
})

await sock.sendMessage(jid, {
  video: { url: './video.mp4' },
  caption: 'Video caption',
  gifPlayback: false,
  ptv: false
})

await sock.sendMessage(jid, {
  audio: { url: './voice.ogg' },
  mimetype: 'audio/ogg; codecs=opus',
  ptt: true
})

await sock.sendMessage(jid, {
  document: { url: './report.pdf' },
  mimetype: 'application/pdf',
  fileName: 'report.pdf',
  caption: 'Monthly report'
})

await sock.sendMessage(jid, {
  sticker: { url: './sticker.webp' }
})

// AI and avatar-style protected sticker markers
await sock.sendMessage(jid, {
  sticker: { url: './sticker.webp' },
  meta: true, // native StickerMessage.isAiSticker
  lock: true  // native avatar-style marker; WhatsApp has no literal lock field
})
```

Remote URLs, local file paths, and buffers are supported where the selected media helper accepts them.

For reel and rich-image cards, Plogme keeps its native AIRich representation and can additionally emit the field shape used by `New compatibility`:

```js
await sock.sendNewRichMedia(jid, {
  reels: [{
    creator: 'Creator Name',
    avatar: 'https://example.com/avatar.jpg',
    verified: true,
    thumbnail: 'https://example.com/reel.jpg',
    url: 'https://example.com/reel.mp4',
    source: 'IG'
  }],
  images: [{
    url: 'https://example.com/post.jpg',
    thumbnail: 'https://example.com/post-thumb.jpg',
    post_type: 'IMAGE'
  }]
})
```

This compatibility path is additive; `sendRichMedia()` and the native Plogme serializers remain available unchanged.
To relay a prepared sticker as an annotation of an existing message, use
`sendStickerAnnotation()`. Pass the parent message key and the full
`StickerMessage` media payload (its URL/direct path, hashes, media key, and
length/timestamp must belong together). The helper sets association type 11
(`STICKER_ANNOTATION`) and defaults `isAnimated` to `true`:

```js
await sock.sendStickerAnnotation(jid, {
  parentMessageKey: parentMessage.key,
  stickerMessage: preparedStickerMessage,
  count: 3,       // 1–20 messages; defaults to 1
  intervalMs: 1000 // delay between sends; defaults to 1000
})
```

Each relay gets its own message ID. The count is capped at 20 to prevent an
accidental high-volume send; media URLs and encryption keys should be generated
for the sticker being sent rather than copied from an old capture.

> [!WARNING]
> A URL must point to a real, playable media file. A URL returning an HTML error page, an empty file, or an invalid video container can produce a WhatsApp media verification or download warning even when the library code is correct.

### GIF playback and video notes

```js
await sock.sendMessage(jid, {
  video: { url: './animation.mp4' },
  gifPlayback: true,
  caption: 'Animated clip'
})

await sock.sendMessage(jid, {
  video: { url: './video-note.mp4' },
  ptv: true
})
```

### Albums

Albums now use an AIRich vertical unified-response layout. Provide at least two image or video items; the client receives one forwarded rich message with one large media item per row, matching WhatsApp's full-width stacked album presentation. The old `albumMessage` parent/child collection and compact thumbnail grid are no longer generated by `sendAlbumMessage()`.

```js
await sock.sendAlbumMessage(jid, [
  { type: 'image', data: { url: 'https://example.com/one.jpg', width: 1200, height: 800 } },
  {
    image: {
      sourceUrl: 'https://example.com/two-preview.jpg',
      imageHighResUrl: 'https://example.com/two.jpg',
      width: 1200,
      height: 800,
      fullWidth: 2400,
      fullHeight: 1600
    }
  },
  {
    type: 'video',
    data: {
      url: 'https://example.com/three.mp4',
      mimeType: 'video/mp4',
      duration: 12,
      thumbnailUrl: 'https://example.com/three.jpg'
    }
  }
])
```

The general `sendMessage` album form delegates to the same full-width vertical album implementation:

```js
await sock.sendMessage(jid, {
  album: [
    { image: { url: 'https://example.com/one.jpg' } },
    { image: { url: 'https://example.com/two.jpg' } }
  ]
})
```

Use `sendPhotoLive()` when you want the API named for the paired still-image and motion-video behavior:

```js
await sock.sendPhotoLive(jid, {
  video: { url: './clip.mp4' },
  image: { url: './still.jpg' },
  caption: 'A moment in motion'
})
```

`sendAlbumMessage()` accepts fetchable image and video URLs. Local `Buffer`/file inputs are not uploaded by this rich album API. The lower-level `prepareGridImageMessage()` helper remains available when a compact `GRID_IMAGE` layout is specifically required; `sendAlbumMessage()` itself uses a full-width `GenAIVStackLayoutViewModel` presentation for both images and videos. Vertical image album items intentionally send only `full_image`—without preview or dark-mode slots—so WhatsApp does not render a broken preview placeholder before opening the original. When available, `imageHighResUrl`, `highResUrl`, or `fullUrl` is used as the full asset; provide `fullWidth` and `fullHeight` to preserve the source dimensions. Preview and dark-mode URL fields are not used by this vertical album path.

### Video grids

Video grids use the supported `GenAIVideoPrimitive` inside a unified-response `GenAIGridLayoutViewModel`. They are exposed separately from `sendAlbumMessage()` because WhatsApp's protobuf does not define a `GRID_VIDEO` submessage type. Provide at least two publicly fetchable video URLs:

```js
await sock.sendVideoGridMessage(jid, [
  {
    url: 'https://example.com/first.mp4',
    title: 'First clip',
    thumbnailUrl: 'https://example.com/first.jpg',
    progressiveUrls: ['https://cdn.example.com/first-720p.mp4']
  },
  {
    url: 'https://example.com/second.mp4',
    title: 'Second clip',
    thumbnailUrl: 'https://example.com/second.jpg',
    progressiveUrls: ['https://cdn.example.com/second-720p.mp4']
  }
])
```

The video-grid API is intentionally URL-based; it does not upload local buffers or files. `sendVideoGridMessage()` also uses the rich-message edit relay, so supported clients receive the unified response without an initial Download-only placeholder.

## Interactive messages

### Buttons and lists

```js
await sock.sendMessage(jid, {
  text: 'Choose an option',
  footer: 'Plogme',
  buttons: [
    { text: 'Confirm', id: 'confirm' },
    { text: 'Cancel', id: 'cancel' }
  ]
})

await sock.sendMessage(jid, {
  text: 'Choose a category',
  title: 'Categories',
  buttonText: 'Open list',
  sections: [
    {
      title: 'Available categories',
      rows: [
        { title: 'Support', description: 'Get help', rowId: 'support' },
        { title: 'News', description: 'Read updates', rowId: 'news' }
      ]
    }
  ]
})
```

Buttons can also carry media and a native-flow selector:

```js
await sock.sendMessage(jid, {
  image: { url: 'https://example.com/image.jpg' },
  caption: 'Interactive buttons',
  footer: 'CODY AI',
  buttons: [
    { text: 'Rating', id: '#Rating' },
    {
      text: 'Select',
      sections: [{
        title: 'Available options',
        rows: [
          { header: '', title: 'Secret Ingredient', description: '', id: '#SecretIngredient' },
          { header: '', title: 'Coupon', description: '', id: '#CouponCode' }
        ]
      }]
    }
  ]
})
```

### Native flow

```js
await sock.sendWhatsAppFlow(jid, {
  flowId: 'your-flow-id',
  flowToken: 'your-flow-token',
  cta: 'Open form',
  text: 'Complete this form'
})
```

### Interactive contact-style card

The experimental `sendInteractiveContactCard()` helper builds the observed
`inapp_signup` interactive-message shape. It sends a normal, non-forwarded
interactive message. The title is preserved as supplied; no badge or prefix
is added. The helper serializes `buttonParams` into `buttonParamsJson`.
WhatsApp clients may render the viewer's own avatar for this action, but the
avatar is not included in the message payload. Keep the default
`buttonName: 'inapp_signup'` to target that renderer; other names can change
how clients display or handle the message.

```js
await sock.sendInteractiveContactCard(jid, {
  title: 'ஃ𖠃 AI ⚉',
  body: 'CODY AI is online. Type !menu to get started.',
  image: { url: 'https://example.com/banner.jpg' }, // optional; choose one media field
  // video: { url: 'https://example.com/clip.mp4' },
  // gif: { url: 'https://example.com/animation.mp4' },
  // livePhoto: { image: { url: 'https://example.com/still.jpg' }, video: { url: 'https://example.com/motion.mp4' } },
  footer: 'Test environment',
  buttonParams: {
    signup_id: 'test-signup-001',
    subscription_timestamp: '1793181029',
    promo_code: 'TEST_ONLY'
  }
})
```

Choose at most one of `image`, `video`, `gif`, or `livePhoto`. Image, video, and
GIF media are placed in the interactive header; `gif` is sent as a video with
GIF playback enabled. A `livePhoto` sends the contact card first, followed by
the existing native still-image/motion-video pair as separate messages. When
that field is used, the helper returns `{ cardMessage, livePhotoMessage }`.
The old `verifiedByMe` property no longer adds forwarding metadata. Use
`sendInteractiveContactCard()` to send this card; the separate legacy
`verifiedMe` image/video behavior is unchanged.

Use only action values you control. The helper reproduces the observed
payload structure; it does not imply that WhatsApp will perform a signup or
that the undocumented action fields work identically across client versions.

### Request contact information

`sendRequestContactInfo()` sends the native `request_contact_info` interactive
message observed in WhatsApp clients. By default it preserves the minimal wire
shape: one button with that action name and an empty `messageParamsJson`.

```js
await sock.sendRequestContactInfo(jid, {
  text: 'Please share your contact information'
})
```

Optional action parameters can be supplied through `buttonParams`, but client
support and the returned contact-information event remain WhatsApp-version
dependent.

### Map-linked location-header button card (legacy)

`sendLocationButtonCard()` builds a legacy
`ButtonsMessage` with a `LocationMessage` header, optional JPEG thumbnail,
body text, and up to three reply buttons. The thumbnail is embedded as
`location.jpegThumbnail`; it is not uploaded as an image message. This variant
contains actual map coordinates, so compatible clients may open a map when the
location header is tapped. Coordinates default to `0, 0` for backwards
compatibility; set the intended coordinates when you want a real map target.
For a menu card that should not point to a map, use `sendMenuButtonCard()` below.

```js
import { readFile } from 'node:fs/promises'

await sock.sendLocationButtonCard(jid, {
  title: 'ZARI-MD • Online',
  subtitle: 'Type .menu <package> for more',
  text: '╭━ MENU ━╮\nChoose an option below.',
  thumbnail: await readFile('./assets/menu-header.jpg'),
  latitude: 6.5244,  // example coordinates for Lagos; replace with your target
  longitude: 3.3792,
  buttons: [
    { id: '.owner', text: '☺️ Dev' },
    { id: '.list', text: '📜 List' }
  ]
})
```

This helper wraps the existing location-plus-buttons serializer; it does not
turn the card into a native-flow message or guarantee identical rendering on
every WhatsApp client. `thumbnail` must be JPEG bytes in a `Buffer` or
`Uint8Array`; callers should verify a successful response, an `image/jpeg`
content type, non-empty bytes, and the `FF D8 FF` JPEG magic bytes before
sending fetched data. For example:

```js
const response = await fetch('https://example.com/menu-header.jpg')
if (!response.ok || !(response.headers.get('content-type') || '').toLowerCase().includes('image/jpeg')) {
  throw new Error('Expected a successful image/jpeg response')
}
const thumbnail = Buffer.from(await response.arrayBuffer())
if (!thumbnail.length || thumbnail[0] !== 0xff || thumbnail[1] !== 0xd8 || thumbnail[2] !== 0xff) {
  throw new Error('Expected non-empty JPEG bytes')
}
await sock.sendLocationButtonCard(jid, {
  title: 'New Cody • Online',
  subtitle: 'Type .menu <package> for more',
  text: 'Choose an option below.',
  thumbnail,
  latitude: 6.5244,  // example coordinates for Lagos; replace with your target
  longitude: 3.3792,
  buttons: [{ id: '.menu', text: 'Menu' }]
})
```

`sendLocationButtonCard()` normalizes the supplied thumbnail to a compact
baseline JPEG that fits within a 192×192 pixel bounding box while preserving
its aspect ratio. This avoids sending a large original photograph as a location
thumbnail; the location-card protobuf does not carry separate thumbnail
dimensions. If an optional image-processing package is unavailable, the
original bytes are retained for compatibility. The title, subtitle, body, and
buttons remain unchanged. If a normalized thumbnail still fails to render,
inspect the final `location.jpegThumbnail` bytes after relay preparation
before changing the card structure.

### Image-header menu button card (no map target)

`sendMenuButtonCard()` is the separate menu-only variant. It uploads the image
as a normal `ButtonsMessage` image header and places the title, subtitle, and
body text in the caption below it. It does not create a `LocationMessage` or
include coordinates, so tapping the card does not direct the recipient to a
map. WhatsApp may still let recipients tap the image to view the media; the
menu reply buttons remain interactive.

```js
await sock.sendMenuButtonCard(jid, {
  title: 'New Cody • Online',
  subtitle: 'Type .menu <package> for more',
  text: 'Choose an option below.',
  image: await readFile('./assets/menu-header.jpg'),
  buttons: [
    { id: '.owner', text: '☺️ Dev' },
    { id: '.list', text: '📜 List' }
  ]
})
```

Use `image` for Buffer or `Uint8Array` image bytes. Unlike
`sendLocationButtonCard()`, this method uploads the image as regular media and
has no map coordinates to set. Use `sendLocationButtonCard()` when the header
should represent a real place; use `sendMenuButtonCard()` when the image is
only menu artwork.

For a rich URL call-to-action:

```js
await sock.sendRichWebview(jid, {
  url: 'https://example.com/app',
  text: 'Open the app',
  buttonText: 'Open',
  useWebview: true
})
```

The lower-level `sendMessage` form also supports native-flow options, offer metadata, calls, copy actions, and webviews:

```js
await sock.sendMessage(jid, {
  image: { url: 'https://example.com/image.jpg' },
  caption: 'Interactive options',
  footer: 'CODY AI',
  optionText: 'Select options',
  optionTitle: 'Select options',
  offerText: 'New coupon',
  offerCode: 'SAVE20',
  offerUrl: 'https://example.com/coupon',
  offerExpiration: Date.now() + 3600000,
  nativeFlow: [
    { text: 'Greeting', id: '#Greeting', icon: 'review' },
    { text: 'Call', call: '2348000000000' },
    { text: 'Copy', copy: 'CODY AI' },
    { text: 'Source', url: 'https://example.com', useWebview: true },
    {
      text: 'Select',
      icon: 'default',
      sections: [{
        title: 'Available options',
        rows: [{ header: '', title: 'Coupon', description: '', id: '#CouponCode' }]
      }]
    }
  ],
  interactiveAsTemplate: false
})
```

Carousel cards and an audio footer are supported by the same `sendMessage` shape:

```js
await sock.sendMessage(jid, {
  text: 'Choose a service',
  footer: 'CODY AI',
  cards: [
    {
      image: { url: 'https://example.com/service-a.jpg' },
      caption: 'Service A',
      footer: 'CODY AI',
      nativeFlow: [{ text: 'Open source', url: 'https://example.com/a', useWebview: true }]
    },
    {
      image: { url: 'https://example.com/service-b.jpg' },
      caption: 'Service B',
      footer: 'CODY AI',
      offerText: 'New coupon',
      offerCode: 'SAVE20',
      offerUrl: 'https://example.com/coupon',
      offerExpiration: Date.now() + 3600000,
      nativeFlow: [{ text: 'Open source', url: 'https://example.com/b' }]
    }
  ]
})

await sock.sendMessage(jid, {
  text: 'Music in footer',
  audioFooter: { url: 'https://example.com/footer.mp3' },
  nativeFlow: [
    { text: 'Next', id: '#Next', icon: 'review' },
    { text: 'Skip', id: '#Skip', icon: 'default' }
  ]
})
```

### Native carousel details

The native carousel composer accepts both `sendMessage` and the convenient
`sendCarousel` socket method. A top-level `text` is optional: cards-only
messages are valid. Every card must include image, video, or product media;
text-only cards are rejected because WhatsApp may silently discard them. The
carousel uses the upstream-compatible `UNKNOWN` card type.

```js
await sock.sendCarousel(jid, [
  {
    title: 'Documentation',
    subtitle: 'Read the guide',
    body: { text: 'Open the latest API documentation.' },
    image: { url: 'https://cdn.example.com/docs.jpg' },
    buttons: [
      { text: 'Open docs', url: 'https://example.com/docs', useWebview: true }
    ],
    footer: 'Plogme'
  },
  {
    title: 'Release video',
    body: 'See what changed in this release.',
    video: { url: 'https://cdn.example.com/release.mp4' },
    nativeFlow: [{ text: 'Watch', id: 'watch-release' }]
  }
], {
  text: 'Choose an item',
  footer: 'Swipe to continue'
})
```

The equivalent lower-level form is:

```js
await sock.sendMessage(jid, {
  cards: [
    {
      title: 'First card',
      body: { text: 'Cards may be sent without a top-level message.' },
      image: { url: 'https://cdn.example.com/first.jpg' },
      nativeFlow: [{ text: 'Select', id: 'first-card' }]
    },
    {
      title: 'Second card',
      caption: 'Use `caption` as a shorthand for body text.',
      image: { url: 'https://cdn.example.com/second.jpg' }
    }
  ]
})
```

The fluent builder API is also available from the `plogme` package. It sends through the same native carousel path:

```js
import { Button, Carousel } from 'plogme'

const cardA = await new Button(sock)
  .setImage('https://example.com/a.jpg')
  .setTitle('Product A')
  .addUrl('View', 'https://example.com/a')
  .toCard()

await new Carousel(sock)
  .setBody('Choose a product')
  .addCard([cardA])
  .send(jid)

await new Carousel(sock)
  .addCard({
    title: 'Support',
    image: { url: 'https://example.com/support.jpg' },
    caption: 'Choose an action',
    nativeFlow: [{ id: 'faq', text: 'FAQ' }]
  })
  .send(jid)
```

Carousel media can use normal fetchable inputs supported by
`prepareWAMessageMedia` (for example public URLs or uploaded media objects).
Each card can contain an image or video header, `title`, `subtitle`, `text`,
`caption`, `footer`, `thumbnail`, and native-flow buttons. Media remains attached
whether or not the card also has body text. Button IDs are event values and must
be validated by the receiving application.

### Hydrated templates

```js
await sock.sendMessage(jid, {
  title: 'CODY AI',
  image: { url: 'https://example.com/image.jpg' },
  caption: 'Choose an action',
  footer: 'Plogme',
  templateButtons: [
    { text: 'Open menu', id: '#Menu' },
    { text: 'Open source', url: 'https://example.com' },
    { text: 'Call support', call: '2348000000000' }
  ]
})
```

### Convenience message helpers

`replyButton()` wraps the existing legacy button builder. Buttons accept `id` or
`command` actions, as well as URL, call, copy, and native-flow definitions. A
single image, video, document, or location can be used as the header.

```js
await sock.replyButton(jid, [
  { text: 'Open menu', command: '#menu' },
  { text: 'Visit docs', url: 'https://example.com/docs' }
], quotedMessage, {
  text: 'Choose an action',
  footer: 'Plogme'
})

await sock.replyButton(jid, [
  { text: 'I am coming', id: 'attend' }
], quotedMessage, {
  text: 'Meet here',
  footer: 'Plogme',
  location: {
    name: 'Lagos',
    address: 'Nigeria',
    degreesLatitude: 6.5244,
    degreesLongitude: 3.3792
  }
})
```

`sendProgress()` renders a text progress bar. Start a message, retain its key,
then pass that key back to edit the same message as progress changes.

```js
const progress = await sock.sendProgress(jid, 'Uploading', quotedMessage, {
  progress: 20
})
await sock.sendProgress(jid, 'Uploading', undefined, {
  progress: 75,
  messageKey: progress.key
})
```

`sendMessageModify()` and its `sendMessageModifyV2()` alias create a text
message with a custom external preview card. Thumbnails may be buffers, URLs,
or local paths. `largeThumb` controls the larger preview and `ads` controls the
ad-attribution marker. For remote JPEGs, the library embeds the resized bytes;
if optional image resizing is unavailable, it falls back to the original JPEG
when the file is no larger than 512 KiB. Client rendering still depends on the
recipient's WhatsApp app and version.

```js
await sock.sendMessageModify(jid, 'Open the documentation', quotedMessage, {
  title: 'Plogme docs',
  description: 'API reference and examples',
  url: 'https://example.com/docs',
  thumbnail: 'https://example.com/docs-card.jpg',
  largeThumb: true,
  ads: false
})
```

`sendFile()` accepts a path, URL, buffer, or `{ url }` media input. Set
`photo_live: true` for a motion photo: Plogme sends a still image followed by
the associated video child. Supply `thumbnail` or `image` for the still; if
omitted, the video thumbnail is used. Motion-photo rendering depends on the
recipient's WhatsApp client version.

```js
await sock.sendFile(
  jid,
  'https://example.com/clip.mp4',
  'clip.mp4',
  'A moment in motion',
  quotedMessage,
  { photo_live: true, thumbnail: 'https://example.com/still.jpg' }
)
```

The equivalent explicit helper is `sendPhotoLive()`. It accepts the video plus
an optional still image or thumbnail directly:

```js
await sock.sendPhotoLive(jid, {
  video: { url: './clip.mp4' },
  image: { url: './still.jpg' },
  caption: 'A moment in motion'
}, quotedMessage)
```

### Scheduled messages

`scheduleMessage()` uses WhatsApp's native conditional-reveal envelope. It accepts
text, images, and videos, which are prepared through the existing Baileys content
pipeline before encryption. WhatsApp accepts schedule times from 10 minutes to
14 days in the future in one-to-one chats and groups. Use `livePhoto` or
`pairedMedia` when the send consists of associated parent and child media; both
members of a pair are scheduled for the same timestamp.
`scheduledAt` can be a `Date`, an ISO-8601 string, or a Unix timestamp in seconds
or milliseconds. Numeric values below `1e11` are treated as seconds; larger
values are treated as milliseconds. Times are encoded to whole Unix seconds and
must be in the future.

```js
await sock.scheduleMessage(jid, { text: 'Happy birthday!' }, '2026-10-20T09:00:00Z')

await sock.scheduleMessage(
  jid,
  { image: { url: './birthday.jpg' }, caption: 'Have a great day!' },
  new Date('2026-10-20T09:00:00Z')
)

await sock.scheduleMessage(
  jid,
  { document: './report.pdf', fileName: 'report.pdf', mimetype: 'application/pdf', caption: 'The report' },
  '2026-10-20T09:00:00Z'
)

// Native Live Photo: schedules the still image and associated motion-video child.
await sock.scheduleMessage(jid, {
  livePhoto: {
    video: { url: 'https://your-cdn.example/live-photo.mp4' },
    image: { url: 'https://your-cdn.example/still-photo.jpg' }, // optional
    caption: 'A moment in motion',
    motionPhotoPresentationOffsetMs: 250
  }
}, new Date(Date.now() + 60 * 60 * 1000))

// Generic associated messages. The child is associated to the generated parent key.
await sock.scheduleMessage(jid, {
  pairedMedia: {
    parent: { image: { url: 'https://your-cdn.example/still.jpg' }, caption: 'Pair' },
    child: { video: { url: 'https://your-cdn.example/clip.mp4' } },
    associationType: 'MOTION_PHOTO'
  }
}, new Date(Date.now() + 60 * 60 * 1000))
```

WhatsApp may reject message types that its clients do not allow. Albums and image
polls are not supported; `livePhoto` and `pairedMedia` explicitly schedule two
related protobuf messages. Paired delivery order at the scheduled instant is
controlled by WhatsApp, and there is no atomicity or rollback if one member is
rejected. This method schedules the initial delivery only; editing or canceling
an already scheduled item is not exposed by this API.

### Interactive table

```js
await sock.sendInteractiveTable(jid, {
  title: 'Deployment status',
  headers: ['Service', 'State'],
  rows: [
    ['API', 'Online'],
    ['Worker', 'Online']
  ],
  buttons: [],
  footer: 'Updated now'
})
```

## Rich messages

Rich messages are forwarded GenAI-style envelopes. The sender now routes rich payloads through normal WhatsApp message generation before relay so clients receive the expected message metadata.

> [!NOTE]
> Rich rendering is client-dependent. A rich message can be structurally valid while a particular WhatsApp build chooses a fallback rendering.

### Rich text and quotes

```js
await sock.sendRichText(jid, {
  text: '**Deployment complete**\n\nThe service is online.'
})

await sock.sendMarkdownQuote(jid, {
  text: '> Use the production URL for verification.'
})
```

### Unified themed text card (no menu)

Use `sendUnifiedThemedMessage` for a standalone text card with the same client-rendered rich-response treatment used by the screenshot-style replies. It is an AIRich `unifiedResponse`, not an A2UI `interactiveMessage`: it adds no buttons or menu. The title is formatted as a Markdown heading; subtitle, body, and footer are separate text sections. WhatsApp controls the final visual rendering, so exact colors, spacing, and typography can vary by client version.

```js
await sock.sendUnifiedThemedMessage(jid, {
  title: 'Meta AI',
  subtitle: '28/10/2026, 19:19:08 Lagos',
  text: 'REPLY FORMAT UPDATED\n\nEvery bot reply now uses this format.',
  footer: 'META AI · PREMIUM · v3.0.0'
})
```

The helper also accepts the existing unified rich-media fields, so text and media can be sent in the same message rather than as separate replies:

```js
await sock.sendUnifiedThemedMessage(jid, {
  title: 'Release update',
  subtitle: 'Version 3.1',
  text: 'The update is ready.',
  inlineImage: 'https://example.com/release-cover.jpg',
  inlineVideo: {
    url: 'https://example.com/release-demo.mp4',
    thumbnail: 'https://example.com/release-demo.jpg',
    duration: 12
  },
  footer: 'CODY AI'
})
```

Other supported `sendPlogmeMessage` sections—including reels, tables, HTML, links, maps, and rich image/video primitives—can likewise be passed through. This composes them in one unified response; it does not turn them into A2UI widgets or add menu behavior.

### Copy-to-clipboard actions

```js
await sock.sendCopyButton(jid, {
  text: 'npm install plogme',
  label: 'Copy command'
})

await sock.sendRichTextCopy(jid, {
  text: 'Install the package first.',
  copyText: 'npm install plogme',
  copyLabel: 'Copy command'
})

await sock.sendQuoteCopy(jid, {
  text: '> Run the tests before publishing.',
  copyText: 'npm test',
  copyLabel: 'Copy test command'
})
```

### Rich image and inline links

```js
await sock.sendRichImage(jid, {
  url: 'https://example.com/image.jpg',
  mimeType: 'image/jpeg'
})

await sock.sendRichLink(jid, {
  text: 'Open the documentation',
  links: [
    {
      text: 'Documentation',
      url: 'https://example.com/docs',
      isTrusted: true
    }
  ]
})
```

### Instagram profile card with AI summary

`sendInstagramProfile` builds the complete unified-response structure: a compact profile entity, divider, and clickable social-profile summary. The summary is encoded as an inline `GenAISocialEntityItem`, not as ordinary plain text.

```js
await sock.sendInstagramProfile(jid, {
  username: 'crysnovax',
  title: 'CODY AI',
  subtitle: '⚉',
  imageUrl: 'https://cdn.example/profile.png',
  entityId: '123456',
  entityUrl: 'https://www.instagram.com/crysnovax',
  fullName: 'CRYSNOVAX',
  isVerified: true,
  resultText: 'See results'
})
```

The same complete card and clickable summary are available for other platforms:

```js
await sock.sendFacebookProfile(jid, {
  username: 'crysnovax',
  title: 'CODY AI',
  imageUrl: 'https://cdn.example/facebook.png',
  fullName: 'CRYSNOVAX',
  isVerified: true,
  resultText: 'Open Facebook profile'
})

await sock.sendTikTokProfile(jid, {
  username: 'crysnovax',
  title: 'CODY AI',
  imageUrl: 'https://cdn.example/tiktok.png',
  fullName: 'CRYSNOVAX',
  isVerified: true,
  resultText: 'Open TikTok profile'
})

await sock.sendYouTubeProfile(jid, {
  username: 'crysnovax',
  title: 'CODY AI',
  imageUrl: 'https://cdn.example/youtube.png',
  fullName: 'CRYSNOVAX',
  resultText: 'Open YouTube channel'
})

await sock.sendXProfile(jid, {
  username: 'crysnovax',
  title: 'CODY AI',
  imageUrl: 'https://cdn.example/x.png',
  fullName: 'CRYSNOVAX',
  resultText: 'Open X profile'
})
```

For a platform not covered by a named helper, use `sendSocialProfile` and supply the platform, entity type, and URL explicitly:

```js
await sock.sendSocialProfile(jid, {
  platform: 'linkedin',
  entityType: 'LINKEDIN_PROFILE',
  username: 'crysnovax',
  entityUrl: 'https://www.linkedin.com/in/crysnovax',
  title: 'CODY AI',
  resultText: 'Open LinkedIn profile'
})
```

### Complete custom unified responses

For newer WhatsApp primitives that do not yet have a dedicated helper, use `sendUnifiedResponse`. It preserves the complete `sections`, `view_model`, `primitives`, and inline entity objects you provide.

```js
await sock.sendUnifiedResponse(jid, {
  sections: [
    {
      view_model: {
        primitives: [
          {
            __typename: 'GenAIQueryPlanPrimitive',
            title: 'Query plan',
            steps: [
              { title: 'Search', status: 'PLANNED' },
              { title: 'Summarize', status: 'PLANNED' }
            ]
          }
        ],
        __typename: 'GenAIActionRowLayoutViewModel'
      }
    }
  ]
})
```

This path is useful for protocol structures that are already present in `WAProto` but are not yet normalized by a named convenience builder. It sends the payload through normal WhatsApp message generation before relay.

### Rich tables, lists, code, and LaTeX

```js
await sock.sendTable(
  jid,
  'Build status',
  ['Service', 'State'],
  [
    { items: ['API', 'Online'] },
    { items: ['Worker', 'Online'] }
  ]
)

await sock.sendList(jid, 'Next steps', [
  { title: 'Test', description: 'Run the test suite' },
  { title: 'Deploy', description: 'Publish the verified build' }
])

await sock.sendCodeBlock(jid, 'console.log("hello")', undefined, {
  language: 'javascript'
})

await sock.sendRichAIResponse(jid, {
  sections: [
    {
      type: 'table',
      title: 'Status',
      headers: ['Name', 'Value'],
      rows: [['version', '2.0.1']]
    },
    { type: 'codeBlock', language: 'javascript', code: 'console.log("ready")' },
    { type: 'latex', text: 'x^2 + y^2 = z^2' },
    { type: 'list', title: 'Next steps', items: ['Test', 'Deploy'] }
  ]
})
```

`sections` can contain any combination of `table`, `list`, `codeBlock`, and `latex`; the array order is the order rendered in the single rich-response message. The previous top-level `{ table }`, `{ list }`, `{ codeBlock }`, and `{ latex }` forms remain supported, and multiple top-level forms are composed in table/list/codeBlock/latex order. For a pre-existing Meta AI response, `captureAndResendUnifiedResponse(jid, message, quoted)` captures and resends its unified response.

`sock.sendPlogme()` uses the same rich-AI composer and send/relay path, while also accepting the newer PLOGME/AIRich fields such as `contentText`, `richLabel`, `richImage`, `reels`, and `richResponse`. The AI sections and those additional fields are composed into one response:

```js
await sock.sendPlogme(jid, {
  contentText: 'Build report',
  sections: [
    { type: 'table', title: 'Status', headers: ['Name', 'Value'], rows: [['API', 'Online']] },
    { type: 'codeBlock', language: 'javascript', code: 'console.log("ready")' },
    { type: 'latex', text: 'x^2 = 4' },
    { type: 'list', title: 'Next steps', items: ['Test', 'Deploy'] }
  ],
  richLabel: { text: 'READY', variant: 'POSITIVE' }
})
```

### AIRich progressive text

`AIRich.streamText()` sends one rich-response message and then updates that same bubble with `MESSAGE_EDIT` frames. Existing heading and table blocks remain in the response while the text grows:

```js
import { AIRich } from 'plogme'

await new AIRich(sock)
  .addHeading('Lunch results')
  .addTable([
    ['Option', 'Votes'],
    ['Pizza', '0'],
    ['Sushi', '0']
  ])
  .streamText(jid, longAnswer, {
    chunkSize: 120,
    intervalMs: 900,
    cursor: ' ▍'
  })
```

`streamText` also accepts a pre-split array of chunks. The interval is clamped to at least 300 ms; pass `cursor: ''` to disable the interim cursor. The returned object contains the original message key, completed text, and number of edits.

### One unified Plogme response

Use `sendPlogmeMessage` when a response may contain several optional sections. It combines every section that is present into one AIRich `unifiedResponse`; omitted sections are ignored, so callers do not need to construct a different payload for every result shape.

```js
const result = await sock.sendPlogmeMessage(jid, {
  headerText: 'CODY AI result',
  contentText: 'The deployment completed successfully.',

  // Optional highlighted code section.
  code: 'const status = "online"',
  language: 'javascript',

  // Optional table section. The first row is treated as the heading by default.
  title: 'Service status',
  table: [
    ['Service', 'State'],
    ['API', 'Online'],
    ['Worker', 'Online']
  ],
  noHeading: false,

  // Optional carousel/content items or reels.
  items: [
    { title: 'API documentation', url: 'https://example.com/docs' }
  ],
  reels: [
    {
      title: 'Release notes',
      url: 'https://example.com/release.mp4',
      thumbnail_url: 'https://example.com/release.jpg'
    }
  ],

  // Optional inline media and LaTeX sections.
  inlineImage: 'https://example.com/status.jpg',
  imageText: 'Deployment status',
  alignment: 2,
  latex: [
    { latexExpression: 'E = mc^2', url: 'https://example.com/equation.png' }
  ],

  // Optional citation links.
  links: [
    {
      text: 'Open the deployment logs',
      url: 'https://example.com/logs',
      title: 'Deployment logs',
      displayName: 'Logs'
    }
  ],

  // Optional AIRich product card (object = Single layout; array = HScroll).
  products: {
    title: 'CODY AI hosting',
    brand: 'Plogme',
    price: '$10',
    sale_price: '$7',
    url: 'https://example.com/product',
    image: 'https://example.com/product.jpg'
  },

  // Optional social-post cards (always HScroll).
  posts: [{
    title: 'Release announcement',
    username: 'codyai',
    profile: 'https://example.com/profile.jpg',
    thumbnail: 'https://example.com/post.jpg',
    caption: 'Deployment completed.',
    url: 'https://example.com/post',
    source: 'INSTAGRAM',
    verified: true
  }],

  // Optional raw HTML section, composed into this same unified response.
  html: '<section><h2>Deployment</h2><p>Ready</p></section>',
  trustedSources: ['crysnovax.com'],

  // Optional tabbed HTML screen, using the same format as sendRichHtmlMessage.
  richHtml: {
    title: 'Service dashboard',
    url: 'https://crysnovax.com/dashboard',
    tabs: [
      { tab_header: 'Overview', html: '<h1>Overview</h1>' },
      { tab_header: 'Logs', html: '<h1>Logs</h1>' }
    ]
  },

  // Optional source cards: [favicon URL, source URL, display text].
  sources: [[
    'https://example.com/favicon.jpg',
    'https://example.com/docs',
    'Documentation'
  ]],

  // Optional playable video card. Metadata may be supplied manually.
  inlineVideo: {
    url: 'https://example.com/clip.mp4',
    mimeType: 'video/mp4',
    duration: 12,
    fileLength: 123456
  },
  suggested: true,
  footerText: 'Generated by CODY AI'
}, undefined, {
  // The compatibility relay is enabled by default. It sends the rich
  // envelope normally, then uses WhatsApp's type-14 edit protocol so
  // compatible clients render it immediately instead of showing Download.
  renderRichResponse: true
})

console.log('Sent message:', result.key.id)
```

`sendPlogmeMessage` accepts both HTML formats: `html` uses the same `FOAHtmlPrimitiveDemoDONOTUSE` primitive as `sendHtmlMessage`, while `richHtml` uses the tabbed `GenAIaeacdsnwHtmlPrimitive` format from `sendRichHtmlMessage`. They can be included together in one response. Alternatively, pass the tabbed config as `html: { title, url, tabs, trustedSources }`.
It also composes the compatible standalone AIRich helpers in the same response: `copyButton`/`copyToClipboard`, `richText`, `quote`, `richImage`, `richLinks`, `richMap`/`map`, `dynamicMedia`/`richDynamicMedia`, `socialEntity`, `socialProfile`, `richMenu`, `airichCommandMenu`, `calendarWidget`, `embeddedScreen`/`embeddedScreens`, `gridImages`, `verticalAlbum`, `videoGrid`, `richGeneration`, `richLabel`, `suggestedPrompt`, `botSources`, and `botPttTranscript`. Use `sections` or `richSections` for newly discovered unified-response primitives, or `unifiedResponse: { sections, embedded_screens }` when passing an already serialized section set. For a single-call API, pass an exclusive `{ a2ui: ... }` payload; `sendPlogmeMessage` dispatches it to `sendA2UIMessage`. A2UI still uses its own `interactiveMessage` envelope and cannot be combined with AIRich sections in the same WhatsApp message.

### Generic embedded screens

`richHtml` is the convenience API for HTML tabs. For other embedded-screen content, pass complete unified-response sections into `embeddedScreen.tabs`; the helper wraps those tabs in the known `FOAIDNixelButtonSheets` screen container and preserves the section primitives you supply:

```js
await sock.sendPlogmeMessage(m.chat, {
  contentText: 'Open the service dashboard below.',
  embeddedScreen: {
    title: 'Service dashboard',
    tabs: [{
      id: 'overview',
      tab_header: 'Overview',
      sections: [{
        __typename: 'GenAIUnifiedResponseSection',
        view_model: {
          __typename: 'GenAISingleLayoutViewModel',
          primitive: {
            __typename: 'GenAIMarkdownTextUXPrimitive',
            text: 'All services are online.'
          }
        }
      }]
    }]
  }
})
```

For native image or video media inside a tab, pass `media` alongside the tab's existing `sections`. This uses the same tested media primitive builder as `sendRichMediaMessage`; for video, set `type: 'video'` and provide the direct MP4 URL. Include a poster `thumbnailUrl` and `duration` when available.

```js
const videoUrl = 'https://example.com/demo.mp4';
const thumbnailUrl = 'https://example.com/demo.jpg';
const textSection = {
  __typename: 'GenAIUnifiedResponseSection',
  view_model: {
    __typename: 'GenAISingleLayoutViewModel',
    primitive: {
      __typename: 'GenAIMarkdownTextUXPrimitive',
      text: 'All services are online.'
    }
  }
};

await sock.sendPlogmeMessage(m.chat, {
  contentText: 'Open the service dashboard below.',
  embeddedScreen: {
    title: 'Service dashboard',
    tabs: [{
      id: 'overview',
      tab_header: 'Overview',
      sections: [textSection],
      media: [{
        type: 'video',
        url: videoUrl,
        mimeType: 'video/mp4',
        thumbnailUrl,
        duration: 2
      }]
    }]
  }
})
```

Use `embeddedScreens: [screenA, screenB]` for multiple screens, or pass a complete prebuilt screen object with a `content` array. The singular and plural forms can be composed with text, media, and other AIRich sections. `unifiedResponse: { embedded_screens: [...] }` also works without a `sections` field. The library normalizes `tabs[].media` into native image/video primitives; raw `sections` and prebuilt `content` are still passed through, so test custom primitive rendering on the target WhatsApp client.

### Experimental reminder actions and metadata

The fluent `Button` builder can emit the native-flow action names `cta_reminder` and `cta_cancel_reminder`. Reminder actions are relayed as a `viewOnceMessage` containing an `interactiveMessage`, matching the working WhatsApp client envelope. A non-empty body is required; reminder cards can also include ordinary quick-reply buttons:

```js
import { Button } from 'plogme'

const reminderCard = new Button(sock)
  .setTitle('Daily routine')
  .setBody('Would you like a reminder?')
  .setFooter('Daily routine • plogme')
  .addReply('Yes, remind me', 'yes_remind')
  .addReminder('Remind me', 'reminder_daily')
  .addReply('Not now', 'not_now')

await reminderCard.send(m.chat)
```

To send a cancel reminder CTA, add it to a card with a non-empty body:

```js
const cancelCard = new Button(sock)
  .setTitle('Daily routine')
  .setBody('Cancel the existing reminder?')
  .addCancelReminder('Cancel reminder', 'daily-routine')

await cancelCard.send(m.chat)
```

These helpers serialize `{ ...options, display_text, id }` into `buttonParamsJson`; the builder keeps the supplied display text and ID authoritative even if `options` contains fields with the same names. The target Android screenshots verified a reminder CTA rendered alongside two `quick_reply` buttons. Standalone rendering with the updated helper has not been verified; use the mixed-button pattern above for the tested layout. Provider-specific `options` fields remain unverified; pass them only when you have a known working payload.

AIRich messages can also include the Proto-backed `BotReminderMetadata` object:

```js
await sock.sendPlogmeMessage(m.chat, {
  contentText: 'Reminder created.',
  reminderMetadata: {
    requestMessageKey: m.key,
    action: 'CREATE',
    name: 'Water the plants',
    frequency: 'DAILY',
    // Optional raw uint64. Supply the unit/value expected by the target client;
    // the library does not infer seconds versus milliseconds.
    nextTriggerTimestamp: String(nextTriggerTimestamp)
  }
})
```

`action` accepts `NOTIFY`, `CREATE`, `DELETE`, or `UPDATE`; `frequency` accepts `ONCE`, `DAILY`, `WEEKLY`, `BIWEEKLY`, or `MONTHLY` (numeric Proto enum values are also accepted). The metadata is attached to `messageContextInfo.botMetadata.reminderMetadata`. Serialization is covered by tests, but reminder creation, scheduling, and rendering still require live WhatsApp client testing.

### Experimental calendar event-list widget

`calendarWidget` composes a `GenAI3PExtWidgetPrimitive` with a `GenAI3PExtCalendarEventList` body inside the same AIRich response as text, media, or other sections:

```js
await sock.sendPlogmeMessage(m.chat, {
  contentText: 'Here are your upcoming events.',
  calendarWidget: {
    title: 'Upcoming events',
    // Event section objects are passed through unchanged. Supply objects
    // captured from a compatible WhatsApp event-list response; their internal
    // schema is not documented by WAProto.
    sections: [],
    actions: [{
      label: 'Open calendar',
      id: 'open-calendar',
      kind: 'OTHER',
      state: 'PENDING',
      toast: 'Opening calendar'
    }]
  }
})
```

This is an experimental rendering primitive, not a verified calendar API: it does not create events, add them to a user's calendar, or validate/translate event objects. The helper preserves each event section as supplied and only builds the documented widget/header/CTA wrapper. Test rendering and action behavior on the target WhatsApp client before relying on it.
An empty `sections` array creates the widget shell without event rows; supplying event rows requires provider-shaped section objects from a compatible response.

For example, the standalone label can be composed with ordinary unified text and media using `richLabel`; `sendRichLabelMessage()` remains the convenience method for a label-only bubble:

```js
await sock.sendPlogmeMessage(jid, {
  contentText: 'The update is ready.',
  richLabel: {
    text: 'Hello goys',
    responseId: 'test123',
    variant: 'POSITIVE',
    backgroundColor: '#FF0000FF',
    textColor: '#000000FF'
  },
  inlineImage: 'https://example.com/update.jpg'
})
```

Tables can use either renderer. A simple two-dimensional array such as `table: [['Name', 'Value'], ...]` becomes an inline `GenATableUXPrimitive`. A rich object such as `table: { title, headers, rows }` or `richTable: { title, headers, rows }` stays a legacy table-preview submessage and is not flattened into the inline primitive. Use `sendUnifiedTable` when you want to explicitly send an object-shaped table through the inline renderer. To include both renderers in one message, pass a mixed `tables` array; its order is preserved, with `headerText` and `footerText` bracketing the table content:

```js
await sock.sendPlogmeMessage(jid, {
  headerText: 'Testing rich rendering',
  footerText: 'CODY AI',
  tables: [
    {
      title: 'CODY Rich Table Test',
      headers: ['Feature', 'Result'],
      rows: [['Instagram profile card', 'Rich edit works'], ['Table message', 'Testing']]
    },
    [['Service', 'State'], ['API', 'Online'], ['Worker', 'Online']]
  ]
}, undefined, { renderRichResponse: true })
```

The first entry above stays a preview card; the second renders inline. To request the inline renderer for an object-shaped table directly, use the dedicated socket method:

```js
await sock.sendUnifiedTable(
  jid,
  'Service Status',
  ['Service', 'State'],
  [['API', 'Online'], ['Worker', 'Online']],
  m,
  { renderRichResponse: true }
)
```

Every field in the example is optional. A minimal response is valid as well:

```js
await sock.sendPlogmeMessage(jid, {
  contentText: 'Only the text section is available right now.'
})
```

The compatibility edit can be disabled for a specific send with `{ renderRichResponse: false }`. This sends the generated rich envelope once without the follow-up edit.

### Rich response arrays

For mixed rich content, `richResponse` accepts text, code, and table items in one generated response:

```js
await sock.sendMessage(jid, {
  disclaimerText: 'CODY AI result',
  richResponse: [
    { text: 'Build result' },
    { language: 'javascript', code: [{ highlightType: 0, codeContent: 'console.log("online")' }] },
    { text: 'Runtime comparison:' },
    {
      title: 'Runtime',
      table: [
        { isHeading: true, items: ['', 'Node.js', 'Bun'] },
        { isHeading: false, items: ['State', 'Online', 'Online'] }
      ]
    }
  ]
})
```

### Ordered RichAI response sections

`sendRichAIResponse` accepts ordered `sections` and keeps every section as its own RichAI submessage inside one forwarded response bubble. This preserves the existing behavior: a table, list preview, and code block appear as separate rich cards in the same bubble, rather than being merged into one table preview. `list` is a convenience type encoded using the protocol's table submessage. The supported section types are `plain` (or `text`), `table`, `list`, `codeBlock`, `latex`, `gridImage`, `inlineImage`, `dynamic`, `map`, and `contentItems`. The reserved `UNKNOWN` protocol value is not a sendable content type.

```js
await sock.sendRichAIResponse(m.chat, {
  sections: [
    { type: 'plain', text: 'Daily routine' },
    { type: 'table', title: 'Schedule', headers: ['Task', 'Time'], rows: [['Water plants', '9am']] },
    { type: 'list', title: 'Checklist', items: ['Water plants', 'Rotate pots'] },
    { type: 'codeBlock', language: 'javascript', code: 'console.log("done")' },
    { type: 'latex', text: 'x^2 + y^2 = z^2' },
    { type: 'gridImage', imageUrls: ['https://example.com/one.png', 'https://example.com/two.png'] },
    { type: 'inlineImage', url: 'https://example.com/photo.png', imageText: 'Photo' },
    { type: 'dynamic', url: 'https://example.com/loop.gif', mediaType: 'GIF' },
    { type: 'map', centerLatitude: 37.7749, centerLongitude: -122.4194 },
    { type: 'contentItems', items: [{ title: 'Clip', videoUrl: 'https://example.com/clip.mp4' }] }
  ]
})
```

`sendPlogme` accepts the same `sections` types and composes their RichAI submessages into its broader unified AIRich response.

### Rich URL previews and verified media

```js
await sock.sendMessage(jid, {
  text: 'https://example.com/docs',
  richPreview: true
})

await sock.sendMessage(jid, {
  text: 'https://example.com/docs',
  richPreview: true,
  previewTitle: 'CODY AI documentation',
  previewDescription: 'Open the verified documentation'
})

await sock.sendMessage(jid, {
  image: { url: 'https://example.com/verified-image.jpg' },
  caption: 'Verified image',
  verifiedMe: true
})
```

`verifiedMe` applies to image and video messages. Rich previews require a `text` field containing the URL; preview rendering remains client-dependent.
For ordinary messages, URL scraping is opt-in: `richPreview: true` uses the built-in metadata and thumbnail fetcher. Without that flag, a URL is sent as plain text unless explicit `linkPreview` metadata is supplied.

The same rich-preview path can be used for a group-status link. Omit `private` for a normal group status, or provide a name and/or emoji for a named audience. The preview thumbnail is uploaded with the `thumbnail-link` media type so it uses the sharp preview asset rather than the default image upload path:

```js
await sock.sendGroupStatus(groupJid, {
  richPreview: true,
  text: 'https://crysnovax.com',
  previewTitle: 'PLOGME · CRYSNOVA AI Community',
  previewDescription: 'Build with intention. Ship with PLOGME.',
  // Optional override; omit to use the page's own preview image.
  previewImage: 'https://crysnovax.com/og-image.jpg',
  private: { name: 'Cody AI', emoji: '🔥' }
})
```

For an ordinary group status, remove the `private` field. The link preview branch keeps the group-status marker in both cases.

Group-status link previews use WhatsApp's native `StatusLinkPreviewMetadata` and
default to the `FULL` presentation style. This keeps channel, map, and ordinary
URL previews as full cards in clients that support them instead of reducing them
to plain text. Use `statusLinkPreviewStyle: 'AUTO' | 'COMPACT' | 'FULL' |
'IMMERSIVE'` to override the default, or set it to `false` to omit the marker
for compatibility testing.

### Secured Meta service label

To request the supported secured Meta service label on an outgoing message:

```js
await sock.sendMessage(jid, {
  text: 'CODY AI secured response',
  secureMetaServiceLabel: true
})
```

## Rich menus, reels, and grids

### Original Gen4 rich menu

Use `sock.richMenu` for the original Gen4-style menu. This is the primary rich-menu API.

```js
await sock.richMenu(jid, {
  header: {
    title: 'Deployment tools',
    image: {
      url: 'https://example.com/cover.jpg',
      mimeType: 'image/jpeg',
      width: 1200,
      height: 800
    }
  },
  body: {
    title: 'Choose an action',
    buttons: [
      { id: 'deploy', text: 'Deploy', toast: 'Deploy selected' },
      { id: 'logs', text: 'View logs', toast: 'Logs selected' }
    ]
  },
  footer: {
    text: 'Open documentation',
    url: 'https://example.com/docs'
  }
})
```

### Universal A2UI message

`sendA2UIMessage` is the generic sender. It accepts arbitrary A2UI components, Bloks widget data, native-flow buttons, and optional media; it is not restricted to the command-table template. It also uses the immediate relay/edit compatibility path.

Call it directly, or pass the same content under `a2ui` to `sendPlogmeMessage` when you want one application-level sender for both rich AIRich messages and A2UI messages. The `a2ui` field is exclusive; do not mix it with AIRich section fields such as `contentText` or `richLabel`.

For a native-flow button named `form_message`, the relay adds the corresponding business/native-flow stanza metadata. A2UI still cannot be flattened into the same AIRich response as `sendPlogmeMessage`; use the `a2ui` mode when the reply is an interactive A2UI form or card.

```js
await sock.sendPlogmeMessage(jid, {
  a2ui: {
    bloksWidget: {
      type: 'im_a2ui',
      data: {
        version: 'v0.9',
        createSurface: {
          surfaceId: 'custom-card',
          catalogId: 'https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json',
          components: [
            { id: 'root', component: 'Column', children: ['title'] },
            { id: 'title', component: 'Text', text: 'My custom A2UI card', variant: 'h2' }
          ]
        }
      },
      fallback: 'My custom A2UI card'
    }
  }
})
```

### A2UI widget builder

`A2UI` is a small component builder for WhatsApp's `im_a2ui`/Bloks widget format. It is designed for both **standalone surfaces** (one image, one card, or one header-image component) and **custom compositions** made from independent components. Build a widget with `A2UI`, then send it with `sendA2UIWidget`:

```js
import { A2UI, sendA2UIWidget } from 'plogme'

const ui = new A2UI()
const heading = ui.text('Hello from A2UI', { variant: 'h1' })
const details = ui.text('This card was built from reusable components')
const card = ui.card(ui.column([heading, details]))
ui.root([card])

await sendA2UIWidget(sock, jid, {
  a2ui: ui,
  bodyText: 'Fallback text for clients that do not render the widget',
  footer: 'Plogme',
  singleScreen: false
})
```

Each component method returns its component ID. Pass those IDs to a container (`column`, `row`, or `card`) and then provide the top-level IDs to `root([...])`. You can call `build()` to inspect or serialize the widget without sending it. Calling `build()` on a regular surface requires `root([...])` first.

#### Standalone image, header image, and card

The helper methods below set a one-component (or one-card) root for convenience. They return the same builder, so you can call `build()` or send the resulting instance as usual.

```js
const imageUi = new A2UI().imageOnly('https://example.com/photo.jpg')
await sendA2UIWidget(sock, jid, { a2ui: imageUi, singleScreen: true })

const videoUi = new A2UI().videoOnly('https://example.com/demo.mp4')
await sendA2UIWidget(sock, jid, { a2ui: videoUi, singleScreen: true })

const headerUi = new A2UI().headerOnly('https://example.com/banner.jpg')
await sendA2UIWidget(sock, jid, { a2ui: headerUi, singleScreen: true })

const cardUi = new A2UI()
const text = cardUi.text('A standalone card')
cardUi.cardOnly(text)
await sendA2UIWidget(sock, jid, { a2ui: cardUi, singleScreen: true })
```

`header(url)` creates an A2UI `Image` component with `variant: 'header'`; `headerOnly(url)` makes that the complete surface. `imageOnly(url)` also defaults to `variant: 'header'` to use the same image rendering path as the working combined example; pass `{ variant: 'largeFeature' }` or another catalog variant to override it. `videoOnly(url)` roots a catalog `Video` component. These are **not** WhatsApp native media headers. A2UI image and video components put their URLs in the widget data, so use media URLs that are publicly reachable by the recipient client. The builder does not read local files or upload component URLs.

To attach a real uploaded WhatsApp image to an A2UI widget, use the socket's `sendA2UIMessage` sender. It accepts an `image` input, uploads it, and puts the resulting media in the interactive message header:

```js
const ui = new A2UI()
const title = ui.text('Widget with a native image header', { variant: 'h1' })
ui.root([ui.card(ui.column([title]))])

await sock.sendA2UIMessage(jid, {
  image: 'https://example.com/banner.jpg', // image media to upload as the real message header
  bloksWidget: ui.build(),
  nativeFlowMessage: {
    buttons: [{
      name: 'quick_reply',
      buttonParamsJson: JSON.stringify({ display_text: 'Open', id: 'open' })
    }]
  }
})
```

The difference is important: `ui.header(url)` adds an A2UI component *inside the widget surface*; `sendA2UIMessage({ image })` uploads media for WhatsApp's actual interactive-message header. `sendA2UIWidget` sends the T3rri-style raw A2UI payload and does not itself upload media. `sendA2UICommandMenu` is another higher-level preset for an uploaded image header, command table, URL buttons, and native-flow selector.

#### Components and composition

The builder exposes these primitives:

| Method | Purpose |
| --- | --- |
| `text(text, options?)` | Text with an optional catalog variant such as `h1`, `h2`, `caption`, or `body`. |
| `image(url, options?)` | A2UI image component; supports `variant` and `fit`. |
| `header(url, options?)` | Image component whose default variant is `header`. |
| `video(url, options?)` | A2UI video component. |
| `checkbox(label, options?)` | Checkbox component with an optional initial value. |
| `textField(label, options?)` | Text input component. |
| `choicePicker(label, options, settings?)` | Choice picker with options, selection mode, display style, and filterability. |
| `button(childId, options?)` | Button wrapping a child component; optionally specify a catalog action. |
| `card(childId, options?)` | Card container around one child component. |
| `column(children, options?)` | Vertical layout for one or more component IDs. |
| `row(children, options?)` | Horizontal layout for one or more component IDs. |
| `divider(options?)` | Divider component. |
| `root(children)` | Selects the top-level component IDs and returns the builder. |
| `only(componentId)` | Sets one previously created component as the whole surface. |
| `imageOnly(url, options?)` | Creates and roots a single image component. |
| `videoOnly(url, options?)` | Creates and roots a single video component. |
| `headerOnly(url, options?)` | Creates and roots a single header-variant image component. |
| `cardOnly(childId, options?)` | Creates and roots a card around an existing child. |

Use the primitive methods for layouts that are not one of the convenience cases. For example, a header, two cards, and a divider can all be placed in one widget:

```js
const ui = new A2UI()
const banner = ui.header('https://example.com/banner.jpg')
const statusTitle = ui.text('Status', { variant: 'h2' })
const status = ui.card(ui.column([
  statusTitle,
  ui.text('Connected'),
  ui.text('Last heartbeat: 2 seconds ago', { variant: 'caption' })
]))
const separator = ui.divider()
const actionsTitle = ui.text('Actions', { variant: 'h2' })
const actions = ui.card(ui.column([
  actionsTitle,
  ui.text('Use the controls below to continue')
]))

ui.root([banner, status, separator, actions])
await sendA2UIWidget(sock, jid, { a2ui: ui, singleScreen: true })
```

`root()` accepts IDs of components already created by that builder. Component IDs are generated automatically unless you provide `id`; duplicate IDs throw an error. `column()` and `row()` require at least one child ID.

#### List cards

`listCard()` builds the dedicated A2UI `list_card` payload and returns the builder. It is a specialized payload rather than a regular `createSurface` component tree:

```js
const products = new A2UI().listCard({
  title: 'Recommended products',
  fallbackText: 'Here are a few options',
  items: [
    { title: 'Wireless headset', price: '$49.00' },
    { title: 'USB-C charger', trailingLabel: '$19.00', emphasis: 'strong' }
  ]
})

await sendA2UIWidget(sock, jid, { a2ui: products, singleScreen: true })
```

Each item can set `assetId`, `assetType`, `title`, `price` or `trailingLabel`, and `emphasis`. Missing asset IDs are generated. The list-card builder does not need a `root()` call.

#### Sending options

`sendA2UIWidget(sock, jid, options)` accepts:

| Option | Default | Behavior |
| --- | --- | --- |
| `a2ui` | required | An `A2UI` instance. |
| `singleScreen` | `false` | When true, sends the widget with native-flow/context fields without regular body/footer/header fields. |
| `bodyText` | `''` | Body text in regular-screen mode; it is not copied into the widget fallback. |
| `fallback` | omitted | Optional text stored in `BloksWidget.fallback`; it is not sent as a separate message body. |
| `footer` | `''` | Footer text in the regular-screen mode. |
| `buttons` | `[]` | Native-flow buttons shaped as `{ name, params }`; object `params` are JSON-serialized. |
| `contextInfo` | `{}` | Additional interactive-message context fields. |
| `expiration` | omitted | Adds the expiration value to `contextInfo`. |
| `quoted` | omitted | Message to quote when generating the outgoing message. |
| `type` | `'im_a2ui'` | Bloks widget type. |
| `wrapped` | `true` | Uses the v0.9 `createSurface` wrapper; set false only for a compatible raw component payload. |

Example with a native-flow action:

```js
const ui = new A2UI()
const label = ui.text('Open documentation')
ui.root([ui.button(label, {
  action: { call: 'openUrl', args: { url: 'https://example.com/docs' } }
})])

await sendA2UIWidget(sock, jid, {
  a2ui: ui,
  singleScreen: true,
  buttons: [{ name: 'cta_url', params: { display_text: 'Docs', url: 'https://example.com/docs' } }],
  contextInfo: {},
  quoted: message
})
```

The widget's A2UI `Button` component/action and a native-flow button are related but separate payload fields. Use native-flow buttons when you need WhatsApp's native interactive-button behavior; the component action belongs to the A2UI catalog/widget.

#### Build and compatibility notes

- `new A2UI({ catalogId, version })` defaults to the public basic catalog URL and version `v0.9`.
- `build({ uuid, surfaceId, type, wrapped })` returns `{ uuid, data, type }`; `data` is JSON text. Generated surface IDs default to `starcore-widget=<uuid>`.
- `build()` on a normal surface requires a non-empty `root([...])`. `listCard()` stores its dedicated payload and bypasses that requirement.
- `sendA2UIWidget` does not infer fallback text from component text or add it to the visible body. It includes `BloksWidget.fallback` only when `fallback` is explicitly supplied or the A2UI builder already carries one (for example, `listCard({ fallbackText })`). The A2UI widget payload is sent normally; client rendering behavior remains client-controlled.
- `sendA2UIWidget` relays through the supplied Baileys-compatible socket and includes the business/native-flow stanza metadata used by T3rri's implementation. It returns the generated message.
- `sendA2UIWidget` and `sendA2UIMessage` both send an A2UI `interactiveMessage`; A2UI is not an AIRich `unifiedResponse`. Do not combine an A2UI payload with AIRich sections inside one `sendPlogmeMessage` call. Choose one envelope for that WhatsApp message.
- WhatsApp protocol behavior is experimental and client-controlled. Passing unit tests confirms serialization and relay construction, not successful rendering on every WhatsApp build. Test against the account and client versions you intend to support.

### Large A2UI command card

Use `sendA2UICommandMenu` for the full-size card layout with an uploaded image header, a command/function table, URL buttons, and a native-flow command selector. This is an `interactiveMessage`/A2UI payload, not an AIRich `unifiedResponse`, so it is intentionally separate from `sendPlogmeMessage` and `richMenu`.

```js
await sock.sendA2UICommandMenu(jid, {
  image: 'https://example.com/cover.jpg',
  title: 'CODY AI',
  rows: [
    ['.meid', 'Check ID'],
    ['.fromid', 'Check Source'],
    ['.ping', 'Check Speed']
  ],
  buttons: [
    { text: '1st-Channel', url: 'https://example.com/first' },
    { text: '2nd-Channel', url: 'https://example.com/second' }
  ]
})
```

The image URL is uploaded as the interactive header media. Rows are also available through the native-flow `single_select` menu, and button URLs are represented as A2UI `openUrl` actions.

### Screenshot-style raw AIRich command card

Use `sendAIRichCommandMenu` when you want the manually serialized AIRich variant: an image primitive, widget CTAs, Markdown text with optional LaTeX inline metadata, a command table, and footer URL actions. Unlike A2UI, this path is an AIRich unified response and therefore uses the normal relay plus type-14 immediate-render edit.

```js
await sock.sendAIRichCommandMenu(jid, {
  image: 'https://example.com/cover.jpg',
  title: 'CODY AI',
  subtitle: 'Command List',
  code: 'CODY AI',
  rows: [
    ['.meid', 'Check ID'],
    ['.fromid', 'Check Source'],
    ['.ping', 'Check Speed']
  ],
  latexImage: 'https://example.com/logo.png',
  latexExpression: 'CODY',
  buttons: [
    { text: '1st-Channel', url: 'https://example.com/first' },
    { text: '2nd-Channel', url: 'https://example.com/second' }
  ],
  footer: 'Developed by - CODY AI'
})
```

Cards and carousel layout are supported:

```js
await sock.richMenu(jid, {
  body: {
    carousel: true,
    cards: [
      {
        title: 'Production',
        toast: 'Production selected',
        buttons: [{ id: 'production', text: 'Open' }]
      },
      {
        title: 'Staging',
        toast: 'Staging selected',
        buttons: [{ id: 'staging', text: 'Open' }]
      }
    ]
  }
})
```

Validate button IDs on the server. A button ID is an event value, not an authorization grant.

### Universal social/entity cards

The leaked profile-result format is exposed through a provider-neutral API. It supports Instagram and other providers without hard-coding the Instagram wire format. Every send uses the same immediate AIRich relay/edit path as the other rich messages.

```js
await sock.sendSocialEntity(jid, {
  platform: 'YOUTUBE',
  username: 'crysnovax',
  title: 'CODY AI',
  imageUrl: 'https://example.com/avatar.png',
  entityUrl: 'https://www.youtube.com/@crysnovax',
  fullName: 'CRYSNOVAX',
  isVerified: true,
  resultText: 'See results'
})
```

### Instagram profile card

Instagram is the primary dedicated convenience API. It emits the `IG_PROFILE` social entity metadata while sharing the universal implementation.

```js
await sock.sendInstagramProfile(jid, {
  username: 'crysnovax',
  title: 'CODY AI',
  subtitle: '⚉',
  imageUrl: 'https://example.com/avatar.png',
  entityId: '123456',
  entityUrl: 'https://www.instagram.com/crysnovax',
  fullName: 'CRYSNOVAX',
  isVerified: true,
  resultText: 'See results'
})
```

### Reels and rich media

`sendReels` accepts an array of reel records. The main rich-media path is used for reels, sources, links, tables, and future rich payloads.

```js
await sock.sendReels(jid, [
  {
    title: 'Example reel',
    creator: 'Example creator',
    videoUrl: 'https://cdn.example.com/reel.mp4',
    thumbnailUrl: 'https://cdn.example.com/reel.jpg',
    profileIconUrl: 'https://cdn.example.com/avatar.jpg',
    likesCount: 120,
    sharesCount: 8,
    viewCount: 2400,
    reelSource: 'IG',
    isVerified: true
  }
], undefined, {
  text: 'Featured reels'
})
```

Use a valid MP4 or another supported playable video. Test the URL with a media probe before sending it.

For a general rich response:

```js
await sock.sendRichMedia(jid, {
  contentText: 'A rich response',
  reels: [
    {
      title: 'Short clip',
      url: 'https://cdn.example.com/clip.mp4'
    }
  ]
})
```

### Rich button grid

`sendRichButtonGrid` sends ordinary message cards with native-flow buttons. It is distinct from the original Gen4 `richMenu` envelope.

```js
await sock.sendRichButtonGrid(jid, {
  text: 'Choose a service',
  footer: 'Select one',
  cards: [
    {
      title: 'Status',
      image: { url: './status.jpg' },
      buttons: [{ text: 'View status', id: 'status' }]
    },
    {
      title: 'Logs',
      image: { url: './logs.jpg' },
      buttons: [{ text: 'View logs', id: 'logs' }]
    }
  ]
})
```

## HTML screens and built-in apps

### Ordinary HTML message

```js
await sock.sendHtmlMessage(jid, {
  html: '<h1>Hello</h1><p>Rendered HTML content.</p>',
  trustedSources: []
})
```

### Tabbed rich HTML screen

```js
await sock.sendRichHtmlMessage(jid, {
  title: 'Example app',
  url: 'https://your-domain.example',
  trustedSources: ['your-domain.example'],
  tabs: [
    {
      tab_header: 'Home',
      html: '<h1>Home</h1><p>Welcome.</p>'
    },
    {
      tab_header: 'Help',
      html: '<h2>Help</h2><p>Tap the buttons to continue.</p>'
    }
  ]
})
```

`trustedSources` and `url` are application-specific. Sanitize user-controlled HTML before sending it.

### Tabbed rich media mini-app

`sendRichMediaMessage()` creates the same tabbed mini-app envelope as
`sendRichHtmlMessage()`, but uses native AIRich image and video primitives.
Media URLs must be publicly fetchable by WhatsApp. A single media item is
rendered as a single native media section; it does not require an array.

#### One video

Send one video by passing a single object through `media`:

```js
await sock.sendRichMediaMessage(jid, {
  title: 'Release preview',
  media: {
    type: 'video',
    url: 'https://example.com/release-preview.mp4',
    thumbnailUrl: 'https://example.com/release-preview.jpg',
    mimeType: 'video/mp4',
    duration: 18
  }
})
```

`videoUrl` and `reelsUrl` are also accepted as URL aliases. `thumbnailUrl`,
`progressiveUrls`, and `dashManifests` are optional delivery metadata fields.
When `progressiveUrls` is omitted or empty, the direct video `url` is used as
the default progressive playback stream.

#### Multiple videos with swipe navigation

Pass multiple items in a tab's `media` array. The library combines them into a
`GenAIHScrollLayoutViewModel`, which is the horizontal/swipe layout supported by
compatible WhatsApp clients:

```js
await sock.sendRichMediaMessage(jid, {
  title: 'Video collection',
  tabs: [{
    id: 'videos',
    tab_header: 'Videos',
    media: [
      {
        type: 'video',
        url: 'https://example.com/intro.mp4',
        thumbnailUrl: 'https://example.com/intro.jpg'
      },
      {
        type: 'video',
        url: 'https://example.com/demo.mp4',
        thumbnailUrl: 'https://example.com/demo.jpg',
        progressiveUrls: ['https://cdn.example.com/demo-720p.mp4']
      },
      {
        type: 'video',
        url: 'https://example.com/closing.mp4',
        thumbnailUrl: 'https://example.com/closing.jpg'
      }
    ]
  }]
})
```

#### Multiple images or mixed images and videos

The same carousel behavior works for multiple images and mixed media. The
order in the `media` array is preserved:

```js
await sock.sendRichMediaMessage(jid, {
  title: 'Product showcase',
  tabs: [{
    id: 'gallery',
    tab_header: 'Gallery',
    media: [
      { type: 'image', url: 'https://example.com/product-front.jpg' },
      { type: 'image', url: 'https://example.com/product-side.jpg' },
      {
        type: 'video',
        url: 'https://example.com/product-demo.mp4',
        thumbnailUrl: 'https://example.com/product-demo.jpg'
      }
    ]
  }]
})
```

With one item, the tab uses `GenAISingleLayoutViewModel`; with two or more
media items, it uses `GenAIHScrollLayoutViewModel`. HTML can be included in a
media tab as well:

```js
await sock.sendRichMediaMessage(jid, {
  title: 'Service dashboard',
  tabs: [{
    id: 'overview',
    tab_header: 'Overview',
    media: [{ type: 'video', url: 'https://example.com/status.mp4' }],
    html: '<h1>All services are online.</h1>',
    trustedSources: ['example.com']
  }]
})
```

Use `tabs` when you need separate media categories, such as `Images`,
`Videos`, and `Overview`. Use top-level `media` for a single default tab.
Rendering of experimental AIRich primitives depends on the WhatsApp client
version, so test the result on the target client.

### Built-in screens

```js
await sock.sendSlotMachine(jid)
await sock.sendMiniApp(jid, { title: 'Pairing mini-app' })
await sock.sendWebsitePreview(jid, 'https://example.com')
await sock.sendLinkPreview(jid, 'https://example.com')
```

The built-in mini-app uses its configured first-party source. Generic rich HTML remains configurable.

## Status updates

`sendStatus` sends a status update and resolves recipients from `statusJidList`.

```js
await sock.sendStatus({
  text: 'Service online',
  backgroundColor: 0xff102a43,
  font: 2
}, {
  statusJidList: ['15551234567@s.whatsapp.net']
})
```

For status mentions:

```js
await sock.sendStatusMention(
  { text: 'Welcome to the team' },
  ['15551234567@s.whatsapp.net']
)
```

## Groups and group history

```js
const metadata = await sock.groupMetadata(groupJid)

await sock.groupParticipantsUpdate(groupJid, [userJid], 'add')
await sock.groupParticipantsUpdate(groupJid, [userJid], 'remove')
await sock.groupSettingUpdate(groupJid, 'announcement')
```

### Member labels

`updateMemberLabel` sets the connected account's own label in a group.

```js
await sock.updateMemberLabel(groupJid, 'Developer')
await sock.updateMemberLabel(groupJid, '') // remove the label
```

### Group history sharing

```js
await sock.toggleGroupHistory(groupJid, true)  // all members
await sock.toggleGroupHistory(groupJid, false) // admins only
```

### Send selected group history
`CFC` builds a local protobuf history bundle and uses Baileys' authenticated media uploader and group-encryption methods to share it with a selected group member. Timestamps are Unix seconds. This protocol is experimental and WhatsApp may restrict history sharing to supported group/member states.

```js
import { CFC } from 'plogme'

const history = new CFC(sock).builder()
const earlier = history.addText('Earlier group message', {
  participant: senderJid,
  timestamp: 1763500000
})
history.addReaction(earlier, '👍', {
  participant: reactorJid,
  timestamp: 1763500060
})
await history.send(groupJid, newMemberJid)
```

`addImage(source, options)` and `addRaw(options)` are also available for image and protobuf message content. Send only messages you are authorized to share; a group-history share is distinct from an ordinary forwarded message.

For advanced integrations that already construct an encrypted history bundle, the lower-level socket methods are also exposed: `uploadGroupHistory(encryptedBytes, fileEncSha256, timeoutMs?)` uploads encrypted bytes and returns media metadata, then `sendGroupHistory(groupJid, targetJid, { media, metadata })` sends that bundle to the selected member. Most callers should use `CFC.send()` instead of assembling or encrypting a bundle themselves.

## Reports and moderation

The reporting APIs have different wire operations. Use the method that matches the action you intend to perform.

```js
await sock.reportSpam(
  groupJid,
  [{ id: messageId, from: userJid, t: Math.floor(Date.now() / 1000) }],
  'group_info_report',
  'Example group'
)

const userAccepted = await sock.reportUser(userJid, 'spam')
const messageAccepted = await sock.reportMessage(
  userJid,
  messageId,
  'harassment',
  participantJid
)
await sock.reportAndBlockUser(userJid, 'scam')
```

`reportUser` and `reportMessage` return whether WhatsApp acknowledged the request. An acknowledgement is not a guarantee of a particular moderation outcome.

## Experimental bot metadata

These methods attach experimental fields under `messageContextInfo.botMetadata`.

```js
await sock.sendBotDiagnostics(jid, {
  text: 'Diagnostics test',
  botBackend: 1,
  toolsUsed: ['web_search'],
  isThinking: false
})

await sock.sendBotCommand(jid, {
  text: 'Command test',
  commandName: 'summarize',
  commandDescription: 'Summarize the conversation',
  commandPrompt: 'Summarize the conversation in five bullets'
})

await sock.sendBotToolResult(jid, {
  text: 'Tool completed',
  toolCallId: 'tool-123',
  resolutionData: { status: 'success', value: 42 }
})
```
### Proto-backed map, prompts, sources, dynamic media, and transcripts
These helpers expose fields explicitly present in the generated `WAProto` schema. They are useful for testing rich clients, but renderer support can vary by WhatsApp client version.

#### Map cards
```js
await sock.sendRichMap(jid, {
  centerLatitude: 6.5244,
  centerLongitude: 3.3792,
  latitudeDelta: 0.12,
  longitudeDelta: 0.1,
  showInfoList: true,
  annotations: [
    {
      latitude: 6.53,
      longitude: 3.38,
      title: 'Lagos',
      body: 'Nigeria'
    }
  ]
})
```

#### Suggested prompts
```js
await sock.sendBotPromptSuggestions(jid, {
  text: 'Choose a follow-up',
  suggestions: ['Summarize this', 'Translate this', 'Explain further'],
  selectedPromptIndex: 1,
  selectedPromptId: 'translate'
})
```

#### Search/source metadata
Provider values follow `WAProto.BotSourcesMetadata.BotSourceItem.SourceProvider`:
`0 = UNKNOWN`, `1 = BING`, `2 = GOOGLE`, `3 = SUPPORT`, `4 = OTHER`.
```js
await sock.sendBotSources(jid, {
  text: 'Here are the relevant sources:',
  sources: [{
    provider: 2,
    url: 'https://example.com/docs',
    query: 'baileys proto',
    title: 'Documentation',
    citationNumber: 1,
    faviconUrl: 'https://example.com/favicon.ico'
  }]
})
```

#### Dynamic image/GIF metadata
This sends the Proto `AIRichResponseDynamicMetadata` submessage. `type` may be `IMAGE` or `GIF`.
```js
await sock.sendRichDynamicMedia(jid, {
  type: 'GIF',
  url: 'https://example.com/animation.gif',
  version: 2,
  loopCount: 3
})

await sock.sendRichDynamicMedia(jid, {
  type: 'IMAGE',
  url: 'https://example.com/image.jpg',
  version: 1
})
```

#### PTT transcript metadata
Use this for a caller-provided push-to-talk/voice transcript. The helper does not transcribe audio itself.
```js
await sock.sendBotPttTranscript(jid, {
  text: 'Voice transcript',
  transcript: 'Hello, this text came from a voice message.'
})
```

All of these methods return the generated message object. For client-side testing, inspect `botForwardedMessage.message.richResponseMessage` and `messageContextInfo.botMetadata` before checking how the WhatsApp app renders the message.
### Planning metadata and tool results
`sendBotPlan` serializes the generated `BotProgressIndicatorMetadata` structure and advertises the `AGENTIC_PLANNING` and `QUERY_PLAN` capabilities defined in `WAProto`. The steps are controlled by your application; the helper does not invoke Meta's private planning backend.

```js
await sock.sendBotPlan(jid, {
  title: 'Deployment plan',
  text: 'I will check, deploy, and verify the service.',
  steps: [
    { title: 'Health check', description: 'Check the API and database', status: 'planned' },
    { title: 'Deploy', description: 'Publish the verified build', status: 'executing' },
    { title: 'Verify', description: 'Confirm the public endpoint', status: 'finished' }
  ]
})
```

`sendBotToolResult` carries the resolved tool-call metadata and advertises `QUERY_PLAN` so a tool result can be associated with a planning flow. It does not execute the tool. Your application must validate the tool name, arguments, permissions, and result before calling it.
These methods do not provide Meta's private verification credentials and must not be used to impersonate a first-party Meta AI message.

## WhatsApp flows and web views

The Flow screens and questions are configured in WhatsApp Flows for your business account. Publish the Flow through Meta's tools, then pass its valid `flowId` and a send-time `flowToken` to Baileys. A response dump may contain a `flow_id` and submitted answers, but it is not a reusable Flow definition or permission to launch a Meta-owned CSAT Flow. Keep per-request tokens and ticket data out of hard-coded production settings.

### Launch a published Flow

```js
import { randomUUID } from 'node:crypto'

await sock.sendWhatsAppFlow(jid, {
  flowId: process.env.WHATSAPP_FLOW_ID,
  flowToken: `form-${randomUUID()}`,
  cta: 'Open form',
  text: 'Please complete this short form.'
})
```

### Launch a feedback Flow

`sendWhatsAppFeedbackFlow()` is a convenience wrapper that defaults to the **Rate experience** CTA and the prompt **Please rate your experience.** The Flow's actual screens still come from your published Flow configuration.

```js
import { randomUUID } from 'node:crypto'

await sock.sendWhatsAppFeedbackFlow(jid, {
  flowId: process.env.WHATSAPP_FEEDBACK_FLOW_ID,
  flowToken: `support-csat-${randomUUID()}`,
  text: 'How was your support experience?'
})
```

Override `cta` and `text` when needed:

```js
await sock.sendWhatsAppFeedbackFlow(jid, {
  flowId: process.env.WHATSAPP_FEEDBACK_FLOW_ID,
  flowToken: `support-csat-${randomUUID()}`,
  cta: 'Share feedback',
  text: 'Tell us how we did.'
})
```

### Parse submitted feedback

`parseWhatsAppFeedbackResponse()` returns `null` for non-Flow messages and for Flow responses without the common CSAT fields. For a recognized response, `feedback` contains normalized keys; `formData` retains the component values. Choice fields use the submitted `componentValue` when present (e.g. `Very_satisfied`).

```js
import { parseWhatsAppFeedbackResponse } from 'plogme'

sock.ev.on('messages.upsert', ({ messages }) => {
  for (const message of messages) {
    const result = parseWhatsAppFeedbackResponse(message)
    if (!result) continue

    const { satisfactionLevel, questionAnswered, improvementSuggestion } = result.feedback
    console.log({ flowId: result.flowId, flowName: result.flowName,
      satisfactionLevel, questionAnswered, improvementSuggestion })
  }
})
```

For the submitted support-survey format, these map to `satisfaction_level`, `question_answered`, and `improvement_suggestion`. Nested `wa_flow_response_params.response_message` results are unwrapped automatically. The full parsed `flowResponse` and `params` are also available; treat responses and tokens as user data and avoid logging them indiscriminately.

### Parse other Flow submissions

Use `parseWhatsAppFlowResponse()` for non-CSAT forms, including appointment-selection Flows. The result includes `flowId`, `flowName`, `flowToken`, `screens`, and `formData` when present.

```js
import { parseWhatsAppFlowResponse } from 'plogme'

sock.ev.on('messages.upsert', ({ messages }) => {
  for (const message of messages) {
    const result = parseWhatsAppFlowResponse(message)
    if (!result) continue

    const { selected_service, selected_date, selected_time } = result.formData
    console.log({ selected_service, selected_date, selected_time })
  }
})
```

### Send an appointment booking-confirmation card

`sendBookingConfirmation()` builds WhatsApp's native `booking_confirmation` action. Supply ISO-8601 datetimes with explicit timezone offsets; the end must be later than the start. This sends a booking card and does not create or publish a Flow. `email` is optional.

```js
await sock.sendBookingConfirmation(jid, {
  title: 'Appointment confirmed',
  body: 'See you soon! Contact us if you need to make changes.',
  location: 'We will text you with the location',
  startDatetime: '2027-01-15T09:00:00+01:00',
  endDatetime: '2027-01-15T09:30:00+01:00',
  email: 'customer@example.com'
})
```

### Open a web view

```js
await sock.sendRichWebview(jid, {
  url: 'https://example.com/app',
  text: 'Open the app',
  buttonText: 'Open'
})
```

Native booking cards and other interactive UI can render differently across WhatsApp clients and versions. Validate with a test account on the client versions you support.

## View-once utilities

Text view-once messages use the client-compatible inner `ExtendedTextMessage.viewOnce` flag:

```js
await sock.sendMessage(jid, {
  text: 'viewOnceMessage',
  viewOnce: true
})
```

Media view-once messages continue to use WhatsApp's standard outer `viewOnceMessage` envelope:

```js
await sock.sendMessage(jid, {
  image: { url: 'https://example.com/secret.jpg' },
  caption: 'Open once',
  viewOnce: true
})
```

```js
const info = sock.getViewOnceInfo(message)
console.log(info)

if (sock.isViewOnce(message)) {
  await sock.autoVV(message)
}
```

`autoVV` and `antiVV` are utilities for view-once handling. Their behavior depends on the message shape and client version; use them only for messages you are authorized to process.

## Connection handling

A connection can close because of logout, network interruption, protocol changes, or session invalidation. Avoid starting multiple reconnect loops for the same socket.

```js
sock.ev.on('connection.update', ({ connection, lastDisconnect }) => {
  if (connection !== 'close') return

  const statusCode = new Boom(lastDisconnect?.error)?.output?.statusCode
  if (statusCode === DisconnectReason.loggedOut) {
    console.error('Logged out; pair again with a new session')
    return
  }

  setTimeout(() => {
    connect().catch(console.error)
  }, 3000)
})
```

## Security and removed automatic behavior

Plogme does not automatically follow WhatsApp channels, fingerprint the host machine, contact a remote attestation service, or enforce rebranding through runtime code.

> [!NOTE]
> Official update channels are optional. Users who want updates must join them manually:
>
> - [CODY AI WhatsApp channel](https://whatsapp.com/channel/0029Vb8296789inZCpWLuS3T)
> - [CRYSNOVA AI WhatsApp channel](https://whatsapp.com/channel/0029Vb6pe77K0IBn48HLKb38)

The project license still applies. Removing runtime enforcement does not change the license terms.

## Complete public API examples

The examples below provide a call shape for every public method in `lib/index.d.ts`. Replace the placeholder values with data from your application and review the method's TypeScript signature before using account, privacy, interop, or security operations. Methods that change account state, permissions, group membership, or credentials should only be called after your application has obtained the appropriate user authorization.

### Rich, status, and diagnostics

```js
const jid = '1234567890@s.whatsapp.net'
const groupJid = '120363000000000000@g.us'
const userJid = '15551234567@s.whatsapp.net'

// relayMessage: send the raw forwarded GenAI label envelope.
const labelPayload = {
  __typename: 'GenAIUnifiedResponse',
  response_id: 'test123',
  sections: [{
    __typename: 'GenAIUnifiedResponseSection',
    view_model: {
      __typename: 'GenAISingleLayoutViewModel',
      primitive: {
        __typename: 'GenAILabelPrimitive',
        text: 'Hello goys',
        variant: 'POSITIVE',
        background_color_override: '#FF0000FF',
        text_color_override: '#000000FF'
      }
    }
  }]
}
await sock.relayMessage(jid, {
  botForwardedMessage: {
    message: {
      richResponseMessage: {
        messageType: 1,
        unifiedResponse: {
          data: Buffer.from(JSON.stringify(labelPayload)).toString('base64')
        },
        contextInfo: { isForwarded: true, forwardOrigin: 4 }
      }
    }
  }
}, {})
// sendStatusMentions
await sock.sendStatusMentions({ text: 'Hello from my status' }, [userJid])
// sendBotPlanning
await sock.sendBotPlanning(jid, { text: 'Working through the plan', steps: ['Fetch data', 'Send result'] })
// sendRichLabelMessage
await sock.sendRichLabelMessage(jid, {
  text: 'Hello goys',
  responseId: 'test123',
  variant: 'POSITIVE',
  backgroundColor: '#FF0000FF',
  textColor: '#000000FF'
})
// sendRichGeneration
await sock.sendRichGeneration(jid, {}, undefined, undefined)
// getStatusPrivacy
await sock.getStatusPrivacy()
// setStatusPrivacy
await sock.setStatusPrivacy('contacts', [userJid])
// fetchBroadcastListQuota
await sock.fetchBroadcastListQuota()
// getChatBlockingStatus
await sock.getChatBlockingStatus()
// updateChatBlockingStatus
await sock.updateChatBlockingStatus('block')
// getUserDisclosures
await sock.getUserDisclosures(0)
// acceptTosNotice
await sock.acceptTosNotice(0, {})
// getOptOutList
await sock.getOptOutList()
// sendKeyIndexList
await sock.sendKeyIndexList()
```

### Account, privacy, and security

```js
const jid = '1234567890@s.whatsapp.net'
const groupJid = '120363000000000000@g.us'
const userJid = '15551234567@s.whatsapp.net'

// signPrivateCredential
await sock.signPrivateCredential(Buffer.from('payload'))
// getPushConfig
await sock.getPushConfig()
// setPushConfig
await sock.setPushConfig({})
// toggleCallLinkWaitingRoom
await sock.toggleCallLinkWaitingRoom('example', true, 0)
// storePrivacyTokens
await sock.storePrivacyTokens([userJid])
// updateBioPrivacy
await sock.updateBioPrivacy('example')
// blockBot
await sock.blockBot(jid)
// unblockBot
await sock.unblockBot(jid)
// getBotProfile
await sock.getBotProfile(jid)
// fetchABProps
await sock.fetchABProps('example', 'example', 'example', 'example')
// removeCompanionDevice
await sock.removeCompanionDevice(jid, 0)
// updateKeyIndexList
await sock.updateKeyIndexList(0, Buffer.from('payload'))
// fetchMediaConn
await sock.fetchMediaConn('example')
// deleteBroadcastList
await sock.deleteBroadcastList(0)
// fetchQRCode
await sock.fetchQRCode('example', 'example')
// confirmDeviceLogout
await sock.confirmDeviceLogout(0, true)
// checkUsername
await sock.checkUsername('example')
// checkUsernameMulti
await sock.checkUsernameMulti([userJid])
// setUsername
await sock.setUsername('example', undefined)
// deleteUsername
await sock.deleteUsername()
// getMyUsername
await sock.getMyUsername()
// getUsernameRecommendations
await sock.getUsernameRecommendations()
// setUsernamePin
await sock.setUsernamePin('example')
// findUserByUsername
await sock.findUserByUsername('example')
// fetchContactUsernames
await sock.fetchContactUsernames(jid)
// getPrivacySettings
await sock.getPrivacySettings()
// updateRestrictedChat (experimental ACP2 protocol request)
await sock.updateRestrictedChat(jid, true)  // enable
await sock.updateRestrictedChat(jid, false) // disable
// setPrivacySetting
await sock.setPrivacySetting(undefined, 'example')
// updatePrivacyContactList
await sock.updatePrivacyContactList(undefined, 'example', jid)
// getPrivacyContactList
await sock.getPrivacyContactList(undefined)
// updateTextStatus
await sock.updateTextStatus(undefined)
// getTextStatusList
await sock.getTextStatusList()
// updateUserStatus
await sock.updateUserStatus(undefined)
// fetchUserPictureInfo
await sock.fetchUserPictureInfo(jid)
// setProfilePictureMex
await sock.setProfilePictureMex(jid, Buffer.from('payload'))
// hasPassword
await sock.hasPassword()
// setPassword
await sock.setPassword('example')
// checkPassword
await sock.checkPassword('example')
// deletePassword
await sock.deletePassword()
// passkeyExists
await sock.passkeyExists()
// getRegistrationUpsells
await sock.getRegistrationUpsells()
// contactsUpload
await sock.contactsUpload([userJid])
// submitAge
await sock.submitAge(0)
// managedAccountInitiateLinking
await sock.managedAccountInitiateLinking()
// managedAccountValidateLinking
await sock.managedAccountValidateLinking('example')
// managedAccountAcceptLinking
await sock.managedAccountAcceptLinking('example')
// managedAccountCompleteLinking
await sock.managedAccountCompleteLinking('example')
// managedAccountRevokeLinking
await sock.managedAccountRevokeLinking()
// managedAccountSyncActivities
await sock.managedAccountSyncActivities()
// managedAccountUpdatePin
await sock.managedAccountUpdatePin('example')
// setAccessToken
await sock.setAccessToken('example')
// setWamoAuth
await sock.setWamoAuth('example')
// acquireAccessToken
await sock.acquireAccessToken()
// executeWWWGraphQL
await sock.executeWWWGraphQL('example', undefined)
// executeFacebookGraphQL
await sock.executeFacebookGraphQL('example', undefined)
// executeWamoGraphQL
await sock.executeWamoGraphQL('example', undefined)
```

`updateRestrictedChat(jid, enabled)` requests WhatsApp's per-chat Restricted chat setting using the ACP2 protocol message. It is experimental and requires live WhatsApp verification. WhatsApp only accepts this setting change from the official primary phone because Restricted chat blocks linked-device access; this method therefore rejects calls made by a linked device instead of reporting a misleading successful send. In groups, only an admin can enable the setting. Test first in a non-sensitive conversation.

### Groups, AI groups, and calls

```js
const jid = '1234567890@s.whatsapp.net'
const groupJid = '120363000000000000@g.us'
const userJid = '15551234567@s.whatsapp.net'

// groupCall
await sock.groupCall(jid, [userJid], true)
// cancelGroupCall
await sock.cancelGroupCall(jid, 'example')
// aiGroupMetadata
await sock.aiGroupMetadata(jid)
// aiGroupCreate
await sock.aiGroupCreate('example', [userJid], undefined)
// aiGroupAddBot
await sock.aiGroupAddBot(jid, undefined)
// aiGroupLeave
await sock.aiGroupLeave('example')
// aiGroupParticipantsUpdate
await sock.aiGroupParticipantsUpdate(jid, [userJid], 'example')
// aiGroupUpdateSubject
await sock.aiGroupUpdateSubject(jid, 'example')
// aiGroupInviteCode
await sock.aiGroupInviteCode(jid)
// aiGroupRevokeInvite
await sock.aiGroupRevokeInvite(jid)
// aiGroupAcceptInvite
await sock.aiGroupAcceptInvite('example')
// aiGroupSettingUpdate
await sock.aiGroupSettingUpdate(jid, 'example')
// aiGroupToggleEphemeral
await sock.aiGroupToggleEphemeral(jid, 0)
// groupAcknowledge
await sock.groupAcknowledge(jid)
// groupGetLinkedParticipants
await sock.groupGetLinkedParticipants(jid)
// groupJoinLinked
await sock.groupJoinLinked(jid, jid, 'example')
// groupCreateSubGroupSuggestion
await sock.groupCreateSubGroupSuggestion(jid, {})
// groupSubGroupSuggestionsAction
await sock.groupSubGroupSuggestionsAction(jid, 'example', {})
```

### Interop

```js
const jid = '1234567890@s.whatsapp.net'
const groupJid = '120363000000000000@g.us'
const userJid = '15551234567@s.whatsapp.net'

// initInterop
await sock.initInterop()
// resetInteropSession
await sock.resetInteropSession()
// acceptInteropTOS
await sock.acceptInteropTOS()
// resolveInteropUser
await sock.resolveInteropUser(jid)
// resolveInteropUsers
await sock.resolveInteropUsers(jid)
// blockInteropUser
await sock.blockInteropUser(jid)
// unblockInteropUser
await sock.unblockInteropUser(jid)
// reportInteropSpam
await sock.reportInteropSpam(jid)
// trustInteropContact
await sock.trustInteropContact(jid)
// createInteropGroup
await sock.createInteropGroup('example', [userJid])
// leaveInteropGroup
await sock.leaveInteropGroup(jid)
// addParticipantsToInteropGroup
await sock.addParticipantsToInteropGroup(jid, [userJid])
// queryInteropGroupInfo
await sock.queryInteropGroupInfo(jid)
// queryInteropPrivacySettings
await sock.queryInteropPrivacySettings()
// updateInteropPrivacySetting
await sock.updateInteropPrivacySetting('example', 'example')
// updateInteropPrivacySettingWithContactList
await sock.updateInteropPrivacySettingWithContactList('example', 'example', [userJid])
// getInteropGroupAddPrivacy
await sock.getInteropGroupAddPrivacy()
```

### Generic helpers

```js
const jid = '1234567890@s.whatsapp.net'
const groupJid = '120363000000000000@g.us'
const userJid = '15551234567@s.whatsapp.net'

// updateRichGeneration
await sock.updateRichGeneration(jid, 'example', {}, undefined)
// aiPrompt
await sock.aiPrompt(jid, 'example', undefined)
// getGroupProfilePictures
await sock.getGroupProfilePictures(jid, 'example')
// fetchIntegrators
await sock.fetchIntegrators()
// optInIntegrators
await sock.optInIntegrators()
// optOutIntegrators
await sock.optOutIntegrators()
// getReachabilitySettings
await sock.getReachabilitySettings()
// setReachabilitySettings
await sock.setReachabilitySettings('example')
// get
await sock.get(undefined)
// set
await sock.set(undefined, 'example', 0)
// delete
await sock.delete(undefined)
// keys
await sock.keys(undefined)
```

## API reference by area

The following guides group additional socket and helper APIs by feature area. They supplement the task-focused examples above; the exported TypeScript declarations remain the authoritative signature reference. The compatibility notes are retained where a feature applies to the Bailey2 surface.

### Welcome Flow

Auto-greet new contacts with an interactive FAQ menu. Fires once per contact, never repeats.

#### Basic Setup

```javascript
import { createWelcomeFlow } from 'plogme'

const welcome = createWelcomeFlow(sock, {
  greeting: 'Welcome! How can I help you today?',
  footer: 'Powered by MyBot',
  buttonText: 'Choose an option',
  sectionTitle: 'How can we help?',
  faqs: [
    { id: 'order', title: 'Track my order', description: 'Check order status' },
    { id: 'billing', title: 'Billing & payments', description: 'Payment issues' },
    { id: 'support', title: 'Technical support', description: 'Get help' },
    { id: 'human', title: 'Talk to a human', description: 'Connect with staff' }
  ]
})

welcome.listen() // start
```

#### With Callbacks

```javascript
const welcome = createWelcomeFlow(sock, {
  greeting: 'Hi there! What brings you here today?',
  faqs: [
    { id: 'pricing', title: 'Pricing', description: 'Plans and costs' },
    { id: 'demo', title: 'Request demo', description: 'See it in action' },
    { id: 'support', title: 'Support', description: 'Get help' }
  ],

  onGreet: async (jid, message) => {
    console.log(`Greeted new contact: ${jid}`)
  },

  onFaqReply: async (jid, faqId, message) => {
    switch (faqId) {
      case 'pricing':
        await sock.sendMessage(jid, { text: 'Our plans start at $9/month…' })
        break
      case 'demo':
        await sock.sendMessage(jid, { text: 'Book a demo here: https://…' })
        break
      case 'support':
        await sock.sendMessage(jid, { text: 'Describe your issue and we will help!' })
        break
    }
  }
})

welcome.listen()
```

#### Persist Across Restarts

```javascript
const welcome = createWelcomeFlow(sock, {
  greeting: 'Welcome!',
  faqs: [...],
  persistPath: './data/greeted-contacts.json'
})
```

#### Control Methods

```javascript
welcome.listen()         // start listening
welcome.stop()           // stop listening
welcome.reset(jid)       // force re-greet one contact
welcome.resetAll()       // clear all seen contacts
welcome.hasGreeted(jid)  // check if greeted → boolean
```

#### Config Reference

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| greeting | string | 'Welcome!…' | Body text of welcome message |
| footer | string | 'Powered by plogme' | Footer text |
| buttonText | string | 'Choose an option' | List button label |
| sectionTitle | string | 'How can we help?' | Section header |
| faqs | Array | 4 defaults | { id, title, description } |
| typingDelayMs | number | 1200 | Typing indicator duration |
| persistPath | string\|null | null | JSON file to persist JIDs |
| ignoreGroups | boolean | true | Skip group chats |
| ignoreNewsletter | boolean | true | Skip newsletters |
| ignoreBroadcast | boolean | true | Skip broadcasts |
| onGreet | async fn | null | Called after greeting sent |
| onFaqReply | async fn | null | Called on FAQ selection |

---

### Payment Messages

```javascript
// Payment invite
sock.sendMessage(jid, {
  paymentInviteServiceType: 3 // 1, 2, or 3
})

// Invoice (not supported yet)
sock.sendMessage(jid, {
  image: { url: './image.jpg' },
  invoiceNote: 'Invoice'
})

// Order
sock.sendMessage(jid, {
  orderText: 'Order',
  thumbnail: fs.readFileSync('./image.jpg')
})

// Request payment
sock.sendMessage(jid, {
  text: 'Request Payment',
  requestPaymentFrom: '0@s.whatsapp.net'
})
```

---

### Message Options

The experimental `sock.C2582(jid, target)` protocol helper targets a message by ID (or an object containing `id`/`stanzaId`). It relays temporary protocol messages and attempts to clean them up; use only in a chat you control and only after reviewing the behavior for your client version.

```js
await sock.C2582(jid, message.key.id)
```

```javascript
// AI icon (private chat only)
sock.sendMessage(jid, {
  image: { url: './image.jpg' },
  caption: 'With AI icon!',
  ai: true
})

// Ephemeral
sock.sendMessage(jid, {
  image: { url: './image.jpg' },
  caption: 'Ephemeral',
  ephemeral: true
})

// External ad reply
sock.sendMessage(jid, {
  text: 'External Ad Reply',
  externalAdReply: {
    title: 'Did you know?',
    body: 'I dont know',
    thumbnail: fs.readFileSync('./image.jpg'),
    largeThumbnail: false,
    url: 'https://example.com'
  }
})
```

When an external ad reply includes a web URL and no explicit `linkPreview` is supplied, the message generator also keeps that URL visible in the text and adds standard link-preview metadata. This gives clients that ignore the custom `externalAdReply` card a regular URL to show or open. WhatsApp may still omit a preview when the linked page does not meet its preview requirements.

```javascript
// Group status (a valid group JID is required)
const groupStatus = await sock.sendMessage(groupJid, {
  image: { url: './image.jpg' },
  caption: 'Group Status!',
  groupStatus: true
})

// Text, video, audio, stickers, mentions, and rich previews use the same flag.
await sock.sendMessage(groupJid, {
  text: 'Group update',
  mentions: ['628123456789@s.whatsapp.net'],
  groupStatus: true
})
// Compatibility test for the older groupStatusMessage envelope.
await sock.sendMessage(groupJid, {
  text: 'Legacy group-status test',
  groupStatus: true,
  groupStatusVersion: 'legacy'
})
// Delete using the key returned by the original group-status send.
// The group JID must match key.remoteJid when that field is present.
await sock.deleteGroupStatus(groupJid, groupStatus.key)

// Report APIs submit the report first, then apply the requested safety action.
// Contacts are blocked and groups are left only after WhatsApp accepts the report.
await sock.reportContact('628123456789@s.whatsapp.net', [message.key])
await sock.reportGroup(groupJid, [message.key])

// Lottie sticker
sock.sendMessage(jid, {
  sticker: { url: './sticker.webp' },
  isLottie: true
})

// likeThis — relay message exactly as-is, zero processing
// Bypasses generateWAMessage entirely — no re-encoding, no normalization.
// Useful for: forwarding with original quality, relaying captured messages verbatim,
// re-sending albums/carousels without re-uploading, testing raw proto constructions.
sock.sendMessage(jid, {
  likeThis: true,
  ...capturedMessage.message   // spread any received message directly
})

// Or with a manually built proto
sock.sendMessage(jid, {
  likeThis: true,
  imageMessage: { ...rawProtoFields }
})

// Or forwarding with original quality intact
sock.sendMessage(jid, {
  likeThis: true,
  extendedTextMessage: {
    text: 'Built manually',
    contextInfo: {
      externalAdReply: {
        title: 'plogme',
        thumbnail: fs.readFileSync('./image.jpg'),
        sourceApp: 'whatsapp',
        showAdAttribution: true,
        mediaType: 1
      }
    }
  }
})

// Secure Meta service label: adds actual_actors, host_storage, and
// privacy_mode_ts to the outbound business node. The control flag itself
// is consumed locally and is not encoded into the WhatsApp message.
sock.sendMessage(jid, {
  text: 'Just a label!',
  secureMetaServiceLabel: true
})

// Spoiler (compatible context flag; no unsupported future-proof wrapper)
sock.sendMessage(jid, {
  image: { url: './image.jpg' },
  caption: 'Spoiler',
  spoiler: true
})

// View once
sock.sendMessage(jid, {
  image: { url: './image.jpg' },
  caption: 'View Once',
  viewOnce: true
})

// View once v2
sock.sendMessage(jid, {
  image: { url: './image.jpg' },
  caption: 'View Once V2',
  viewOnceV2: true
})

// View once v2 extension
sock.sendMessage(jid, {
  image: { url: './image.jpg' },
  caption: 'View Once V2 Extension',
  viewOnceV2Extension: true
})
```

---

### Status & Stories

Statuses are sent to `status@broadcast` and require at least one viewer JID. Invalid or empty viewer lists are rejected instead of creating an invisible story.

```javascript
const viewers = [
  '628123456789@s.whatsapp.net',
  '628987654321@s.whatsapp.net'
]

// Standard API: styled text status. Fonts 0-9 are supported.
await sock.sendMessage('status@broadcast', {
  text: 'Hello world!',
  backgroundColor: '#FF1FA15A',
  font: 0
}, { statusJidList: viewers })

// Convenience API (equivalent to the standard form)
await sock.sendMessage('status@broadcast', {
  status: true,
  text: 'Exclusive status!',
  statusJidList: viewers,
  backgroundColor: 'teal',
  font: 2
})

// Image and video statuses support captions
await sock.sendMessage('status@broadcast', {
  status: true,
  image: { url: './image.jpg' },
  caption: 'My status!',
  statusJidList: viewers
})
await sock.sendMessage('status@broadcast', {
  status: true,
  video: { url: './video.mp4' },
  caption: 'Watch this!',
  statusJidList: viewers
})

// Audio or voice-note status, including waveform/background metadata
await sock.sendMessage('status@broadcast', {
  status: true,
  audio: { url: './audio.ogg' },
  mimetype: 'audio/ogg; codecs=opus',
  ptt: true,
  waveform: new Uint8Array([0, 20, 45, 80, 45, 20, 0]),
  backgroundColor: '#FF0057FF',
  statusJidList: viewers
})
```

Named, hex, and ARGB colors are accepted. Viewer JIDs are normalized and deduplicated.

#### Named custom audiences

A normal status can be restricted to a named status audience. This is different from a group status: it is still sent through `status@broadcast`, while the audience is configured through status privacy lists. The list name and emoji are rendered by the WhatsApp client when supported.

```javascript
const audienceMembers = [
  '15551234567@s.whatsapp.net',
  '15557654321@s.whatsapp.net'
]

await sock.setStatusPrivacy('whitelist', audienceMembers, [
  {
    id: 'cody-test-audience',
    listname: 'Cody AI Testers',
    emoji: '🧸',
    selected: true,
    members: audienceMembers
  }
])

await sock.sendStatus(
  { text: 'Only the selected custom audience can see this status.' },
  { statusJidList: audienceMembers }
)

console.log(await sock.getStatusPrivacy())
```

Supported status privacy distribution types are `contacts`, `whitelist`, `blacklist`, and `null`. Named lists use the `customlist` status-privacy entry. A custom list does not turn the status into a group status, and the group JID itself must not be used as a status viewer; expand a group to its participant JIDs first.

#### Group status versus custom-audience status

These are separate WhatsApp features:

| Feature | Destination | Content flag/envelope | Result |
| --- | --- | --- | --- |
| Normal status | `status@broadcast` | `status: true` or `sendStatus()` | Personal status with selected viewers or privacy audience |
| Custom-audience status | `status@broadcast` | Normal status plus status privacy/custom-list configuration | Native “custom audience” experience where supported by the client |
| Group status | A group JID | `groupStatus: true` | Status attached to the group with “Added by …” and “Reply to group” UI |
| Status mention | Array of user/group JIDs | `sendStatusMention()` or array destination | Status plus mention notification |

Plogme's default group-status wire envelope is `groupStatusMessageV2`. For compatibility testing, the older envelope can be selected explicitly with `groupStatusVersion: 'legacy'` (or `'v1'`). This selector applies only to group status and does not configure a custom audience.

For example, this tests the older group-status envelope in the supplied group without adding Cody or changing group membership:

```javascript
const testGroupJid = '120363406852054490@g.us'

await sock.sendMessage(testGroupJid, {
  text: 'Legacy group-status test',
  groupStatus: true,
  groupStatusVersion: 'legacy'
})
```

The default V2 test is:

```javascript
await sock.sendMessage(testGroupJid, {
  text: 'V2 group-status test',
  groupStatus: true
})
```

`groupStatusMessage` and `groupStatusMessageV2` are the two group-status protocol wrappers. They are not the same as `statusMentionMessage`, `groupStatusMentionMessage`, or the normal status/custom-audience path. `aiGroupAddBot()` is unrelated to all of these status APIs and is not required to send either group-status variant.

#### Receiving and acting on statuses

`onStatusMessage()` filters the existing `messages.upsert` stream for personal status broadcasts and native group-status messages. Use `from: 'all'` or a JID/LID allowlist; when the connection has learned the PN/LID mapping, either form matches the same contact. The callback receives `{ message, authorJid, kind, type }`, where `kind` is `status` or `group`.

```javascript
const stopStatusListener = sock.onStatusMessage(async ({ message, authorJid, kind }) => {
  if (kind === 'status') {
    await sock.viewStatus(message)
    await sock.likeStatus(message, '🫶🏽')

    // Media statuses only; text-only statuses are not downloadable media.
    // const bytes = await sock.downloadStatus(message, 'buffer')
    // await sock.commentStatus(message, 'Nice update!')
  } else {
    // Group reactions/read receipts use the ordinary group-message paths.
    await sock.viewGroupStatus(message)
    await sock.likeGroupStatus(message, '🔥')
  }

  console.log('Status author:', authorJid)
}, {
  from: ['15551234567@s.whatsapp.net', '15559876543@lid'],
  includeGroupStatus: true
})

// Later, detach the listener:
// stopStatusListener()
```

`likeStatus()` sends a Unicode emoji reaction to the original status key and targets the status author. `viewStatus()` routes the original key through Baileys' read-receipt path, preserving alternate author JIDs where available; WhatsApp's read-receipt privacy settings still apply. `downloadStatus()` delegates to `downloadMediaMessage()` and therefore works only when the received status contains downloadable media. `commentStatus()` constructs the native `CommentMessage` envelope and accepts either text or normal generated message content; it is experimental, and the exact reply presentation must be verified in a live WhatsApp client. `likeGroupStatus()` and `viewGroupStatus()` are also experimental wrappers around ordinary group reactions/read receipts. `deleteGroupStatus(groupJid, message.key)` is already available for revoking a group status sent by the connected account.

Status actions resolve the author's PN/LID against the connected account before acting. If a status from another author arrives with a contradictory `fromMe` flag, the helper normalizes the action key; the connected account's own statuses remain rejected. A key marked `fromMe` is rejected when the connected account identity cannot be verified.

These methods do not manufacture inbound updates: if WhatsApp does not deliver a status through `messages.upsert`, the listener cannot see it. A live “no status detected” incident still requires checking the deployed Baileys version, socket lifecycle, and whether the device actually receives the status event.

There is no verified Baileys operation for muting another account's status from the Updates feed or hiding a received group status. We intentionally do not expose `hideStatus()` or `hideGroupStatus()` as fake server actions. `setStatusPrivacy('blacklist', jids)` has a different meaning: it limits who can see statuses published by the connected account.

#### Status Mentions
Passing an array as the destination posts a status and sends mention notifications to those contacts or groups. This is intentionally separate from `statusJidList`, which controls viewers without mentioning them.

```javascript
await sock.sendMessage([jidA, groupJid], { text: 'Hey, check my status!' })
```

---

### Favorites

Manage your WhatsApp Favorites list — add, remove, and sync across devices.

#### Add to Favorites

```javascript
// Add a single JID
await sock.addToFavorites(['628123456789@s.whatsapp.net'])

// Add multiple JIDs (replaces entire list — merge handled by caller)
await sock.addToFavorites([
  '628123456789@s.whatsapp.net',
  '628987654321@s.whatsapp.net',
  '1234@g.us'
])
```

#### Remove from Favorites

```javascript
// Remove specific JIDs (pass remaining list after filter)
await sock.removeFromFavorites([
  '628123456789@s.whatsapp.net'  // only this one remains
])
```

#### Full Example with Local Persistence

```javascript
import fs from 'fs'
import path from 'path'

const FAV_FILE = path.join(process.cwd(), 'database', 'favorites.json')

const loadFavs = () => {
  try { return JSON.parse(fs.readFileSync(FAV_FILE, 'utf8')) }
  catch { return [] }
}

const saveFavs = (favs) => {
  fs.mkdirSync(path.dirname(FAV_FILE), { recursive: true })
  fs.writeFileSync(FAV_FILE, JSON.stringify(favs, null, 2))
}

// Add
const existing = loadFavs()
const target = '628123456789@s.whatsapp.net'
if (!existing.includes(target)) {
  const merged = [...existing, target]
  await sock.addToFavorites(merged)
  saveFavs(merged)
}

// Remove
const toRemove = '628123456789@s.whatsapp.net'
const remaining = existing.filter(jid => jid !== toRemove)
await sock.addToFavorites(remaining)
saveFavs(remaining)
```

**Note:** WhatsApp favorites use a single app state record. Each SET replaces the entire list. Always pass the complete desired array.

---

### Newsletter Management

Read the Channel's moderation capabilities as an array of capability strings. The related `newsletterCanPostStatus()` convenience method returns both the boolean and the raw capability list.

```js
const capabilities = await sock.newsletterAdminCapabilities(newsletterJid)
const statusPermission = await sock.newsletterCanPostStatus(newsletterJid)
console.log(capabilities, statusPermission.canPost)
```

```javascript
// Create
sock.newsletterCreate('plogme', 'Fresh updates weekly')

// Metadata
const metadata = await sock.newsletterMetadata('1231111111111@newsletter')

// Subscribers count
const subscribers = await sock.newsletterSubscribers('1231111111111@newsletter')

// Follow / Unfollow
sock.newsletterFollow('1231111111111@newsletter')
sock.newsletterUnfollow('1231111111111@newsletter')

// Mute / Unmute
sock.newsletterMute('1231111111111@newsletter')
sock.newsletterUnmute('1231111111111@newsletter')

// Admin management
sock.newsletterDemote('1231111111111@newsletter', '6281111111111@s.whatsapp.net')
sock.newsletterChangeOwner('1231111111111@newsletter', '6281111111111@s.whatsapp.net')

// Update
sock.newsletterUpdate('1231111111111@newsletter', { name: 'plogme' })
sock.newsletterUpdateName('1231111111111@newsletter', 'plogme')
sock.newsletterUpdateDescription('1231111111111@newsletter', 'Fresh updates weekly')
sock.newsletterUpdatePicture('1231111111111@newsletter', { url: 'path/to/image.jpg' })
sock.newsletterRemovePicture('1231111111111@newsletter')

// React to message
sock.newsletterReactMessage('1231111111111@newsletter', '100', '💛')

// Admin count
const count = await sock.newsletterAdminCount('1231111111111@newsletter')

// Get all subscribed
const newsletters = await sock.newsletterSubscribed()

// Fetch messages
const messages = sock.newsletterFetchMessages('jid', '1231111111111@newsletter', 50, 0, 0)

// Delete
sock.newsletterDelete('1231111111111@newsletter')
```

#### Experimental Channel Status

`sendNewsletterStatus()` publishes a **Channel Status/story** to a channel. It is distinct from a regular channel update sent with `sendMessage(channelJid, ...)` and from a personal Status sent with `sendStatus()`. It supports text, image, video, and push-to-talk voice-note content and uses a dedicated `status` stanza rather than the normal newsletter-message relay. Ordinary non-PTT audio is not supported as a channel status.

Before generating or uploading the status, `sendNewsletterStatus()` queries `newsletterCanPostStatus()` for the authenticated account and target channel. It fails closed unless the server reports `CHANNEL_STATUS_PRODUCER` (the admin/owner publishing capability). You can call `newsletterCanPostStatus()` separately to inspect eligibility, but its result is a snapshot; WhatsApp's status ACK remains the final authorization decision if permissions change between check and send:

```javascript
const channelJid = '1231111111111@newsletter'

// Text status
const textStatus = await sock.sendNewsletterStatus(channelJid, {
  text: 'The new update is live.'
})

// Image or video status (media uses the newsletter upload route)
const imageStatus = await sock.sendNewsletterStatus(channelJid, {
  image: { url: './campaign.jpg' },
  caption: 'A quick look at what is new.'
})

// PTT voice-note status; ordinary audio is not accepted for Channel Status
const voiceStatus = await sock.sendNewsletterStatus(channelJid, {
  audio: { url: './voice-note.ogg' },
  ptt: true,
  backgroundArgb: 0xff1e88e5
})

console.log(textStatus.key.id, imageStatus.newsletterStatusServerId, voiceStatus.newsletterStatusServerId)
```

WhatsApp may deliver the usable channel status ID in a separate status echo rather than the ACK. By default the sender waits up to 8 seconds for that echo and returns `newsletterStatusServerId` when it arrives; use `{ resolveServerId: false }` to return on ACK without waiting, or set `serverIdTimeoutMs` to change the wait.

This is an experimental, unofficial WhatsApp Web protocol feature, not a Meta Cloud API. The capability is a necessary gate, but availability can also depend on WhatsApp's staged rollout; a transport ACK should not be treated as proof that every client can already see the story. Verify it in the channel after testing. The wire format was cross-checked against [community protocol research](https://github.com/rexxzyid/elaina-baileys/blob/main/EXPERIMENTAL.md).

---

### Group Management

```javascript
// Create
const group = await sock.groupCreate('plogme', ['628123456789@s.whatsapp.net'])

// Metadata
const metadata = await sock.groupMetadata(jid)

// Invite
const inviteCode = await sock.groupInviteCode(jid)
sock.groupRevokeInvite(jid)
sock.groupAcceptInvite(inviteCode)

// Leave
sock.groupLeave(jid)

// Participants
sock.groupParticipantsUpdate(jid, ['628123456789@s.whatsapp.net'], 'add')
sock.groupParticipantsUpdate(jid, ['628123456789@s.whatsapp.net'], 'remove')
sock.groupParticipantsUpdate(jid, ['628123456789@s.whatsapp.net'], 'promote')
sock.groupParticipantsUpdate(jid, ['628123456789@s.whatsapp.net'], 'demote')

// Join requests
sock.groupRequestParticipantsUpdate(jid, ['628123456789@s.whatsapp.net'], 'approve')

// Info updates
sock.groupUpdateSubject(jid, 'plogme')
sock.groupUpdateDescription(jid, 'Updated description')
sock.updateProfilePicture(jid, { url: 'path/to/image.jpg' })
sock.removeProfilePicture(jid)

// Settings
sock.groupSettingUpdate(jid, 'announcement')      // admin only chat
sock.groupSettingUpdate(jid, 'not_announcement')  // open chat
sock.groupSettingUpdate(jid, 'locked')              // admin only edit info
sock.groupSettingUpdate(jid, 'unlocked')            // all edit info

// Add mode
sock.groupMemberAddMode(jid, 'admin_add')
sock.groupMemberAddMode(jid, 'all_member_add')

// Ephemeral
sock.groupToggleEphemeral(jid, 86400)  // enable
sock.groupToggleEphemeral(jid, 0)        // disable

// Approval mode
sock.groupJoinApprovalMode(jid, 'on')
sock.groupJoinApprovalMode(jid, 'off')

// Fetch all
const groups = await sock.groupFetchAllParticipating()

// Pending requests
const requests = await sock.groupRequestParticipantsList(jid)

// Invite info
const group = await sock.groupGetInviteInfo('ABC123456789')

// Member label
sock.updateMemberLabel(jid, 'plogme')
```

---

### Community Management

```javascript
// Create
const community = await sock.communityCreate('plogme', 'Fresh updates weekly')

// Create subgroup
const group = await sock.communityCreateGroup(
  'Announcements',
  ['628123456789@s.whatsapp.net'],
  communityJid
)

// Link / Unlink
sock.communityLinkGroup(groupJid, communityJid)
sock.communityUnlinkGroup(groupJid, communityJid)

// Metadata
const metadata = await sock.communityMetadata(jid)

// Invite
const inviteCode = await sock.communityInviteCode(jid)
sock.communityRevokeInvite(jid)
sock.communityAcceptInvite(inviteCode)

// Leave
sock.communityLeave(jid)

// Join requests
sock.communityRequestParticipantsUpdate(jid, ['628123456789@s.whatsapp.net'], 'approve')

// Updates
sock.communityUpdateSubject(jid, 'plogme')
sock.communityUpdateDescription(jid, 'Updated description')

// Settings
sock.communitySettingUpdate(jid, 'announcement')
sock.communitySettingUpdate(jid, 'not_announcement')
sock.communitySettingUpdate(jid, 'locked')
sock.communitySettingUpdate(jid, 'unlocked')

// Add mode
sock.communityMemberAddMode(jid, 'admin_add')
sock.communityMemberAddMode(jid, 'all_member_add')

// Ephemeral
sock.communityToggleEphemeral(jid, 86400)
sock.communityToggleEphemeral(jid, 0)

// Approval mode
sock.communityJoinApprovalMode(jid, 'on')
sock.communityJoinApprovalMode(jid, 'off')

// Fetch all
const communities = await sock.communityFetchAllParticipating()

// Linked groups
const linked = await sock.communityFetchLinkedGroups(jid)

// Pending requests
const requests = await sock.communityRequestParticipantsList(jid)

// Invite info
const community = await sock.communityGetInviteInfo('ABC123456789')
```

---

### Profile & Business

```javascript
// Profile picture
const url = await sock.profilePictureUrl(jid, 'image')

// Standard — auto crop + resize to 720×720
sock.updateProfilePicture(jid, buffer)
sock.updateProfilePicture(jid, { url })

// Standard with custom dimensions
sock.updateProfilePicture(jid, { url }, { width: 640, height: 640 })

// HD — preserves original aspect ratio, no crop, no padding
// Images under 720px pass through unchanged.
// Larger images are scaled down proportionally to fit within 720px.
sock.updateProfilePicture(jid, buffer, { hd: true })
sock.updateProfilePicture(jid, { url }, { hd: true })

sock.removeProfilePicture(jid)

// Profile info (name and personal About/bio)
await sock.updateProfileName('My Name')
await sock.updateProfileStatus('Available')
// Business descriptions are separate: updateBusinessProfile({ description })

// Presence
sock.sendPresenceUpdate('available', jid)
sock.presenceSubscribe(jid)

// Read receipts
sock.readMessages([message.key])
sock.sendReceipt(jid, participant, [messageId], 'read')

// Block / Unblock
sock.updateBlockStatus(jid, 'block')
sock.updateBlockStatus(jid, 'unblock')

// Blocklist
const blocked = await sock.fetchBlocklist()

// Chat modify
sock.chatModify({
  archive: true,
  lastMessageOrig: message,
  lastMessage: message
}, jid)

// Star
sock.star(jid, [{ id: messageId, fromMe: true }], true)

// Contact
sock.addOrEditContact(jid, { displayName: 'Name' })
sock.removeContact(jid)

// Labels
sock.addChatLabel(jid, labelId)
sock.removeChatLabel(jid, labelId)
sock.addMessageLabel(jid, messageId, labelId)

// App state sync
sock.resyncAppState(['regular', 'critical_block'], true)

// Business profile
const profile = await sock.getBusinessProfile(jid)

// Product create
const product = await sock.productCreate({
  name: 'Product',
  description: 'Description',
  price: 100000,
  currency: 'IDR',
  originCountryCode: 'ID',
  images: [buffer, { url: './image.jpg' }]
})

// Product update
await sock.productUpdate(productId, {
  name: 'Product',
  description: 'Updated',
  price: 75000,
  currency: 'IDR',
  images: [{ url: './image.jpg' }]
})

// Product delete
sock.productDelete([productId])

// Catalog
const { products, nextPageCursor } = await sock.getCatalog({
  jid: '628123456789@s.whatsapp.net',
  limit: 10
})

// Collections
const collections = await sock.getCollections('628123456789@s.whatsapp.net', 10)

// Order details
const order = await sock.getOrderDetails(orderId, tokenBase64)

// Business profile update
await sock.updateBusinessProfile({
  address: 'Jakarta, Indonesia',
  description: 'Official Store',
  websites: ['https://example.com'],
  email: 'email@example.com',
  hours: {
    timezone: 'Asia/Jakarta',
    days: [{ day: 'mon', mode: 'open_24h' }]
  }
})

// Use empty strings or an empty websites array to clear profile fields.
await sock.updateBusinessProfile({ description: '', websites: [] })

// Cover photo: updateCoverPhoto returns the uploaded cover ID and always
// removes its local temporary upload file, including after failures.
const coverId = await sock.updateCoverPhoto({ url: './image.jpg' })
await sock.removeCoverPhoto(coverId)

// Quick replies
sock.addOrEditQuickReply({
  shortcut: 'hello',
  message: 'Hello from business account'
})
sock.removeQuickReply(timestamp)
```

---

### Privacy & Security

```javascript
// Last seen
sock.updateLastSeenPrivacy('all')
sock.updateLastSeenPrivacy('contacts')
sock.updateLastSeenPrivacy('contact_blacklist')
sock.updateLastSeenPrivacy('nobody')

// Online
sock.updateOnlinePrivacy('all')
sock.updateOnlinePrivacy('match_last_seen')

// Profile picture
sock.updateProfilePicturePrivacy('contacts')

// Status
sock.updateStatusPrivacy('contacts')

// Read receipts
sock.updateReadReceiptsPrivacy('all')
sock.updateReadReceiptsPrivacy('none')

// Groups add
sock.updateGroupsAddPrivacy('all')
sock.updateGroupsAddPrivacy('contacts')

// Messages
sock.updateMessagesPrivacy('all')
sock.updateMessagesPrivacy('contacts')
sock.updateMessagesPrivacy('nobody')

// Call
sock.updateCallPrivacy('everyone')

// Default disappearing mode
sock.updateDefaultDisappearingMode(86400)

// Link previews
sock.updateDisableLinkPreviewsPrivacy(true)
```

---

### Utility Methods

#### LID / Phone Number Resolution

```javascript
// Resolve LID ↔ PN cross-mappings
const userId = await sock.findUserId('628123456789@s.whatsapp.net')
console.log(userId)
// { lid: '1234567890@lid', phoneNumber: '628123456789@s.whatsapp.net' }

const userId2 = await sock.findUserId('1234567890@lid')
console.log(userId2)
// { lid: '1234567890@lid', phoneNumber: '628123456789@s.whatsapp.net' }
```

LID-to-phone resolution uses mappings learned from trusted WhatsApp envelopes, history, or PN-to-LID USync. WhatsApp does not expose a general reverse lookup endpoint, so an unknown LID returns `phoneNumber: undefined` rather than guessing. Primary devices resolve to canonical `number@s.whatsapp.net` JIDs; linked-device suffixes and hosted domains are preserved.

#### Fetch User Status

```javascript
// Fetch status metadata for one or more users
const statusList = await sock.fetchStatus('628123456789@s.whatsapp.net', '628987654321@s.whatsapp.net')
```

#### Fetch Disappearing Duration

```javascript
// Get disappearing message duration for contacts
const durations = await sock.fetchDisappearingDuration('628123456789@s.whatsapp.net')
```

#### Bot List

```javascript
// Fetch official bot list (v2)
const bots = await sock.getBotListV2()
// [{ jid: '...', personaId: '...' }]
```

#### Call Links

```javascript
// Create voice/video call link
const token = await sock.createCallLink('audio')        // voice call
const token2 = await sock.createCallLink('video')        // video call
const token3 = await sock.createCallLink('video', {       // with scheduled event
  startTime: Date.now() + 3600000
})
```

#### Experimental direct voice media

This fork includes an opt-in **1:1 audio/video media client** backed by WhatsApp Web's VoIP WASM runtime and a WebRTC relay. This is separate from call links and from the existing signaling-only `sock.offerCall()` / group-call helpers. It is experimental: WhatsApp's internal runtime and non-public protocol can change without notice. Use only with accounts you control and review WhatsApp's terms. It supports audio calls, initial video calls, and requesting a video upgrade during an active audio call.

The JavaScript call-media modules are adapted from the MIT-licensed [baileys-caller project](https://github.com/SheIITear/baileys-caller); see [`lib/Call/THIRD_PARTY_LICENSE.txt`](lib/Call/THIRD_PARTY_LICENSE.txt) for its license notice.

Install the optional native WebRTC peer and make FFmpeg available on `PATH` (`PLOGME_FFMPEG_PATH` can override the FFmpeg executable):

```sh
npm install @roamhq/wrtc@^0.10.0
```

The WhatsApp Web WASM files are not bundled or redistributed. The resource bootstrapper supports three acquisition strategies:

1. **Session/provider capability:** pass `autoFetchResources: true` with a `resourceProvider`, or use a socket that explicitly exposes `fetchVoipResources()` / `voipResources`. The ordinary Baileys pair-code socket currently does not expose browser runtime resources; authentication state is not a substitute for `whatsapp.wasm`.
2. **Trusted local/runtime package:** provide `runtimePackage` for a trusted package exporting a `voipResources` manifest, or point `resourcesPath` at a cache containing `assets/wasm/whatsapp.wasm` and `assets/wasm/worker-modules.js`.
3. **Existing WhatsApp Web browser:** start Chrome with remote debugging bound to loopback (for example, `--remote-debugging-address=127.0.0.1 --remote-debugging-port=9222`), open WhatsApp Web in that Chrome profile, then run:

```sh
node ./lib/Call/fetch-wasm-resources.mjs
```

The script saves the current `whatsapp.wasm` and `worker-modules.js` beneath `./call-resources/assets/wasm`. Keep Chrome's debugging port local and do not commit or redistribute those runtime files. The reusable API is also available as `ensureVoipResources({ resourcesPath, debuggerUrl })`. Browser mode connects to an already-open WhatsApp Web tab only; it does not create a second Baileys session or pairing flow. If no provider or browser resource is available, bootstrap fails closed with a clear error. You can set `PLOGME_VOIP_RESOURCES` or pass the directory explicitly as `resourcesPath`.

For development, you may explicitly use a remote snapshot such as the MIT-licensed [`SheIITear/baileys-caller`](https://github.com/SheIITear/baileys-caller) assets. This is opt-in and downloads at runtime; the files are not bundled by Plogme:

```javascript
const resourceUrls = {
  wasmUrl: 'https://raw.githubusercontent.com/SheIITear/baileys-caller/main/assets/wasm/whatsapp.wasm',
  workerUrl: 'https://raw.githubusercontent.com/SheIITear/baileys-caller/main/assets/wasm/worker-modules.js',
  loaderUrl: 'https://raw.githubusercontent.com/SheIITear/baileys-caller/main/assets/wasm/loader.js'
}

const voice = new VoipClient({ sock, resourcesPath: './call-resources', autoFetchResources: true, resourceUrls })
```

Those URLs are third-party snapshots of WhatsApp Web's internal runtime. Pin or mirror a reviewed version for production, verify hashes in your deployment, and expect compatibility to change as WhatsApp Web changes.

Attach the media client to an already-connected Baileys socket so it reuses the current linked-device session and `disconnect()` will not close that socket:

```javascript
import { VoipClient } from 'plogme'

const voice = new VoipClient({
  sock,
  resourcesPath: './call-resources',
  // Optional automatic resolution through provider/session/package/browser.
  // It is disabled by default so existing callers keep explicit-resource behavior.
  autoFetchResources: true,
  // Optional: when set, every call is recorded to separate inbound/outbound WAV files.
  // Omit this property to keep recording disabled.
  recording: { directory: './call-recordings' }
})
await voice.connect()

voice.on('incomingCall', async incoming => {
  try {
    const call = await voice.answerIncomingCall(incoming.callId, {
      audioSource: microphonePcmStream, // optional Readable of little-endian Float32 PCM
      // To send local video, also supply videoSource (async iterable of NV12 frames).
    })
    call.on('audio', pcm => playPcm(pcm))
    call.on('videoFrame', frame => renderRemoteFrame(frame))
    call.on('ended', reason => console.log('Incoming call ended:', reason))
  } catch (error) {
    console.error('Could not answer incoming call:', error)
  }
})

// A string path uses FFmpeg to decode a file. A Readable may instead supply
// little-endian Float32 PCM frames at the negotiated sample rate/channel count.
const call = await voice.call('15551234567', {
  audioSource: './greeting.wav',
  durationMs: 60_000
})
call.on('ringing', () => console.log('Ringing'))
call.on('connected', () => console.log('Connected'))
call.on('audio', pcm => {
  // Route remote Float32 PCM to your playback device/audio pipeline.
  playPcm(pcm)
})
call.on('videoFrame', frame => renderRemoteFrame(frame))
call.on('ended', reason => console.log('Call ended:', reason))
call.on('recordingComplete', result => console.log('WAV tracks:', result.files))
call.on('recordingError', details => console.error('Recording issue:', details))

// `call.end()` hangs up; `call.mute(true)` mutes the local outbound stream.
await call.waitForEnd()
await call.waitForRecording() // resolves after the WAV headers and files are finalized
await voice.disconnect() // retains the supplied `sock`
```

Subscribe to `incomingCall` before connecting. It supplies `callId`, `peerJid`, `callerJid`, and `isVideo`; answer explicitly with `answerIncomingCall(callId, options)` or decline with `rejectIncomingCall(callId)`. For local video, provide `videoSource` as an async iterable of `{ data, width, height, fps?, format?, orientation?, timestamp? }` objects and yield them at the desired real-time cadence. `data` must be tightly packed NV12 bytes (Y plane followed by interleaved UV), exactly `width * height * 1.5` bytes, with even dimensions. Outgoing video is enabled by `videoSource` (or `isVideo: true` plus `videoSource`). An incoming video offer can be answered without a local source to receive remote frames only; supply a source to send local camera frames too. The `videoFrame` event gives the raw frame buffer and WASM metadata; applications must decode/render it themselves. For a standalone media client, omit `sock` and supply an `authDir`; it will create its own linked-device socket. The `audio` event contains remote Float32 PCM, and stream inputs must provide the format expected by the negotiated audio capture configuration.

To add video to an answered audio call, pass an app-provided async iterable of NV12 camera frames to `requestVideoUpgrade()` on that call. It uses WhatsApp Web's WASM upgrade signaling path and does not start local video-frame transmission before acceptance. It resolves within about five seconds with `accepted`, `rejected`, `rejected_by_timeout`, `timeout`, `cancelled`, or `failed`. It rejects with an error if the call is not active, the source is invalid, or the loaded WASM runtime does not provide the upgrade method. This protocol is experimental and has not been live-verified with a two-account wire capture.

```js
// `call` is the ActiveCall returned by answerIncomingCall() above.
// cameraNv12Frames() is your camera adapter, yielding tightly packed NV12 frames.
async function turnCameraOn(call) {
  const result = await call.requestVideoUpgrade(cameraNv12Frames())
  if (result !== 'accepted') console.log('Video upgrade:', result)
  return result
}
```

Automatic recording is **off by default**. Supplying `recording: { directory }` opts in to recording both local outbound and remote inbound audio for calls; each direction is written to its own PCM16 WAV file. `recording: false` in an individual call's options skips recording for that call. Await `call.waitForRecording()` (or `call.recordingDone`) after `ended` to ensure files are finalized. Record only with all participants' knowledge and consent, and in accordance with applicable law; a configured recording destination may contain sensitive audio.

`voice.call()` places a real WhatsApp call—only invoke it when you intend to call that number and have the recipient's consent. Answering is also a real call action; subscribe to and answer incoming calls only when appropriate.

#### Server Properties

```javascript
// Access server-assigned AB props
console.log(sock.serverProps)
// {
//   privacyTokenOn1to1: true,      // tctoken on 1:1 messages
//   profilePicPrivacyToken: true,  // tctoken on profile pic IQs
//   lidTrustedTokenIssueToLid: false  // issue tctokens to LID
// }
```

#### App State Sync

```javascript
// Force resync specific collections
await sock.resyncAppState(['regular_high', 'regular_low'], false)

// Apply custom app patch
await sock.appPatch({
  syncAction: { ... },
  index: ['...'],
  type: 'regular_low',
  apiVersion: 5,
  operation: proto.SyncdMutation.SyncdOperation.SET
})
```

#### Clean Dirty Bits

```javascript
// Clear dirty bits for specific sync types
await sock.cleanDirtyBits('account_sync', timestamp)
```

---

### Meta AI Features

Meta AI-style thinking indicators and live reasoning feeds. Works on all WhatsApp clients — no "Update WhatsApp" messages.

#### Verified Meta AI prompts and streaming `MESSAGE_EDIT` replies

The Hatch-compatible Meta AI sender routes prompts to the bot endpoint and
returns the outgoing message ID:

```javascript
const messageId = await sock.sendMetaAI('Summarize this conversation', {
  // Defaults to 867051314767696@bot
  jid: '867051314767696@bot'
})
```

Meta AI responses can arrive as a sequence rather than one final message. The
first message is often a placeholder or partial response. WhatsApp then sends
`MESSAGE_EDIT` protocol messages whose `protocolMessage.editedMessage` contains
the newest version of the bot response. Each edit replaces the previous text;
it is not a separate conversation message.

Plogme's `extractMetaAiText()` checks the edited body first and also handles
plain text, rich-response submessages, and base64 unified responses:

```javascript
import { extractMetaAiText } from 'plogme'

sock.ev.on('messages.upsert', ({ messages }) => {
  for (const message of messages) {
    const text = extractMetaAiText(message.message)
    if (text) console.log('latest Meta AI text:', text)
  }
})
```

An incoming edit has the conceptual shape below:

```javascript
{
  protocolMessage: {
    type: 'MESSAGE_EDIT',
    key: { remoteJid: '867051314767696@bot', id: 'ORIGINAL_ID' },
    editedMessage: {
      extendedTextMessage: { text: 'latest streamed response' }
    }
  }
}
```

For unified responses, the raw payload remains available in
`unifiedResponse.data`; the decoder adds `decodedData` and flattened `text` in
place. This makes it possible to render partial edits immediately while still
retaining the original wire representation.

**Note:** These use plain text placeholders with typing indicators by default, avoiding unsupported-message bubbles. Final code blocks, tables, links, and rich responses are unchanged. Native Meta typing/thinking is force-only: set both `forceMetaRendering: true` in the socket config and `useNativeMeta: true` in the `metaTyping` or `sendMetaComposited` options.

#### Meta Typing Indicator

Show a live thinking indicator that you control. It is a real message, so you
can edit it in place or delete it manually when finished.

```javascript
import { metaTyping, editMetaMessage, buildSteps } from 'plogme'

const placeholder = await metaTyping(sock, jid, {
  description: 'Thinking…',
  steps: buildSteps(['Reading your message…', 'Writing response…'])
})

// Do your work here…

// Keep the same message key while streaming progress
await editMetaMessage(sock, jid, placeholder.key, { text: 'Thinking… I found something.' })
await editMetaMessage(sock, jid, placeholder.key, { text: 'Here is your answer!' })
```

What users see:

```
[typing… indicator]

_Thinking…_
○ Reading your message…
○ Writing response…

_Thinking… I found something._

Here is your answer!  // same message, updated through MESSAGE_EDIT
```

#### Meta Compositing

Full flow: initial message → optional `MESSAGE_EDIT` stream frames → final
`MESSAGE_EDIT` on the same message key. Works with every rich content type.

```javascript
import { sendMetaComposited, PlanningStepStatus } from 'plogme'

// With code block
await sendMetaComposited(
  sock, jid,
  { code: 'const x = 1 + 1', language: 'javascript' },
  {
    thinkingMs: 3000,
    description: 'Analyzing…',
    streamUpdates: [
      'Thinking…',
      'Thinking… I found the relevant code.'
    ],
    streamUpdateDelayMs: 700,
    steps: [
      { title: 'Reading context…', status: PlanningStepStatus.DONE },
      { title: 'Writing code…', status: PlanningStepStatus.IN_PROGRESS }
    ]
  }
)

// With table
await sendMetaComposited(
  sock, jid,
  {
    title: 'Comparison',
    table: [
      ['Feature', 'Baileys', 'Crysnovax'],
      ['Rich Messages', '❌', '✅'],
      ['Meta Compositing', '❌', '✅']
    ]
  },
  { thinkingMs: 2500, description: 'Building table…' }
)

// With rich response array
await sendMetaComposited(
  sock, jid,
  {
    richResponse: [
      { text: 'Here is your result:' },
      { code: 'console.log("hello")', language: 'javascript' },
      { text: 'Run it with `node index.js`' }
    ]
  },
  { thinkingMs: 2000 }
)
```

#### Replay Planning

Live Meta AI-style reasoning feed — each step visibly completes in real time,
then the final rich message is written with `MESSAGE_EDIT` on the same key.

```javascript
import { replayPlanning, mixedSteps } from 'plogme'

await replayPlanning(
  sock, jid,

  // Steps — status managed automatically
  mixedSteps([
    { title: 'Understanding your question…', type: 'reasoning' },
    { title: 'Searching for data…', type: 'search' },
    { title: 'Writing the answer…' }
  ]),

  // Final rich message
  { code: 'const answer = 42', language: 'javascript' },

  // Options
  {
    description: 'Thinking…',
    stepDelayMs: 900,
    finalPauseMs: 600
  }
)
```

What users see:

```
_Thinking…_
○ Understanding your question…
○ Searching for data…
○ Writing the answer…

[step 1 completes]
_Thinking…_
✓ Understanding your question…
○ Searching for data…
○ Writing the answer…

[step 2 completes]
_Thinking…_
✓ Understanding your question…
✓ Searching for data…
○ Writing the answer…

[all done, deletes, then:]

const answer = 42
```

Step type helpers:

```javascript
import {
  buildReasoningSteps,  // isReasoning: true
  buildSearchSteps,     // isEnhancedSearch: true
  mixedSteps,           // mix any combination
  buildSteps            // plain steps
} from 'plogme'

// All reasoning
buildReasoningSteps(['Analyzing the problem…', 'Checking edge cases…'])

// All search
buildSearchSteps(['Searching the web…', 'Reading top results…'])

// Mixed — most realistic Meta AI look
mixedSteps([
  { title: 'Reading your message…', type: 'reasoning' },
  { title: 'Searching sources…', type: 'search' },
  { title: 'Composing response…' }
])
```

Replay planning only (no final message):

```javascript
import { replayPlanningOnly, buildSearchSteps } from 'plogme'

await replayPlanningOnly(
  sock, jid,
  buildSearchSteps(['Looking up prices…', 'Comparing results…']),
  { stepDelayMs: 1200 }
)

// Send whatever you want after — no badge, no trace
await sock.sendMessage(jid, { text: 'Here are the results!' })
```

Options reference:

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| description | string | 'Thinking…' | Top label on the indicator bubble |
| placeholderText | string | '' | Body text while steps run |
| stepDelayMs | number | 900 | Ms between each step completing |
| finalPauseMs | number | 600 | Ms to hold after all steps done |
| abortOnDisconnect | boolean | true | Stops cleanly if socket closes |
| sendOptions | object | {} | Extra options for final sendMessage |

---

### Events Reference

```javascript
sock.ev.on('connection.update', (update) => {})
sock.ev.on('creds.update', (update) => {})
sock.ev.on('messaging-history.set', (update) => {})
sock.ev.on('messaging-history.status', (update) => {})
sock.ev.on('chats.upsert', (update) => {})
sock.ev.on('chats.update', (update) => {})
sock.ev.on('chats.delete', (update) => {})
sock.ev.on('chats.lock', (update) => {})
sock.ev.on('lid-mapping.update', (update) => {})
sock.ev.on('presence.update', (update) => {})
sock.ev.on('contacts.upsert', (update) => {})
sock.ev.on('contacts.update', (update) => {})
sock.ev.on('messages.delete', (update) => {})
sock.ev.on('messages.update', (update) => {})
sock.ev.on('messages.media-update', (update) => {})
sock.ev.on('messages.upsert', (update) => {})
sock.ev.on('messages.reaction', (update) => {})
sock.ev.on('message-receipt.update', (update) => {})
sock.ev.on('groups.upsert', (update) => {})
sock.ev.on('groups.update', (update) => {})
sock.ev.on('group-participants.update', (update) => {})
sock.ev.on('group.join-request', (update) => {})
sock.ev.on('group.member-tag.update', (update) => {})
sock.ev.on('blocklist.set', (update) => {})
sock.ev.on('blocklist.update', (update) => {})
sock.ev.on('call', (update) => {})
sock.ev.on('labels.edit', (update) => {})
sock.ev.on('labels.association', (update) => {})
sock.ev.on('newsletter.reaction', (update) => {})
sock.ev.on('newsletter.view', (update) => {})
// The first newsletter.live-update after subscribing is a snapshot; later events contain only changed messages.
sock.ev.on('newsletter.live-update', (update) => {})
sock.ev.on('fake-chat', (event) => {})
sock.ev.on('newsletter-participants.update', (update) => {})
sock.ev.on('newsletter-settings.update', (update) => {})
sock.ev.on('settings.update', (update) => {})
```

`fake-chat` is an advisory signal: it fires when a delivery, read, or played receipt for a direct chat references message IDs absent from the recent sent-ID store. Baileys still processes and acknowledges the receipt; applications decide how to react. Unknown IDs can include older legitimate messages if the local store has not been populated by sends or history sync yet. `MESSAGE_EDIT` updates are emitted only when the original message's locally recorded author and conversation match the authenticated edit sender; edits with unknown or mismatched origins are ignored. Available ADV device certificates are verified before session injection, and a signed key-index list is checked against a verified primary identity before non-primary devices are accepted; missing trust anchors are treated as unverified rather than silently described as verified.

---

### Image Processing

Auto-detects available libraries: sharp, @napi-rs/image, or jimp.

```javascript
import { getImageProcessingLibrary } from 'plogme'
import { readFile } from 'fs/promises'

const lib = await getImageProcessingLibrary()
const bufferOrFilePath = './image.jpg'
const width = 512
let output

// Sharp
if (lib.sharp?.default) {
  const img = lib.sharp.default(bufferOrFilePath)
  output = await img.resize(width).jpeg({ quality: 80 }).toBuffer()
}

// NAPI-RS Image
else if (lib.image?.Transformer) {
  const inputBuffer = Buffer.isBuffer(bufferOrFilePath)
    ? bufferOrFilePath
    : await readFile(bufferOrFilePath)
  const img = new lib.image.Transformer(inputBuffer)
  output = await img.resize(width, undefined, 0).jpeg(50)
}

// Jimp
else if (lib.jimp?.Jimp) {
  const img = await lib.jimp.Jimp.read(bufferOrFilePath)
  output = await img
    .resize({ w: width, mode: lib.jimp.ResizeStrategy.BILINEAR })
    .getBuffer('image/jpeg', { quality: 50 })
}

else {
  throw new Error('No image processing library available')
}
```

---

## Development

```bash
npm install
npm test
```

Before publishing, verify the package contents and ensure no session data, private keys, or environment files are included.

The repository includes generated WhatsApp protocol files under `WAProto/`. Changes to generated protocol definitions should be made deliberately and tested against the installed WhatsApp client versions you support.

## License and support

Review [`LICENSE`](LICENSE) before redistributing applications or modified source.

For implementation questions, include the Node.js version, Plogme version, operating system, relevant error text, and a minimal reproduction. Do not include authentication state or private account data.

## Credits and attribution

Plogme/CODY is a downstream fork and enhancement of the Baileys protocol implementation by [WhiskeySockets/Baileys](https://github.com/WhiskeySockets/Baileys). The underlying WhatsApp Web protocol work, structure, and many foundational APIs come from WhiskeySockets. Additional changes in this fork include CODY/Plogme rich-message composition, immediate AIRich rendering relay, A2UI and Gen4 menu helpers, albums, video grids, and related documentation.

This README also incorporates compatible API examples from [crysnovax/baileys2](https://github.com/crysnovax/baileys2). Custom package-specific ban-checker APIs are intentionally not documented here.

## References

[1]: https://github.com/crysnovax/baileys "Plogme source repository"
[2]: https://www.npmjs.com/package/plogme "Plogme on npm"
[3]: https://github.com/WhiskeySockets/Baileys "Baileys protocol implementation"
