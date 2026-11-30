import { Boom } from '@hapi/boom';
import { proto } from '../../WAProto/index.js';

const assertNonEmptyString = (value, field) => {
    if (typeof value !== 'string' || value.trim().length === 0) {
        throw new Boom(`${field} must be a non-empty string`, { statusCode: 400 });
    }
};

const assertUint32 = (value, field) => {
    if (!Number.isInteger(value) || value < 0 || value > 0xFFFFFFFF) {
        throw new Boom(`${field} must be an integer uint32`, { statusCode: 400 });
    }
};

const assertInt64 = (value, field) => {
    if (!(Number.isSafeInteger(value) || typeof value === 'bigint' || typeof value === 'string') || Number(value) < 0) {
        throw new Boom(`${field} must be a non-negative int64-compatible value`, { statusCode: 400 });
    }
};

const assertBuffer = (value, field) => {
    if (!Buffer.isBuffer(value) && !(value instanceof Uint8Array)) {
        throw new Boom(`${field} must be a Buffer or Uint8Array`, { statusCode: 400 });
    }
};

/** Build a conversation draft value for local/app-state serialization. */
export const buildConversationDraft = ({ content, editTimestampMs, editorDeviceId } = {}) => {
    if (!content || typeof content !== 'object' || Array.isArray(content)) {
        throw new Boom('content must be a Message object', { statusCode: 400 });
    }
    const verificationError = proto.Message.verify(content);
    if (verificationError) throw new Boom(`content is not a valid Message: ${verificationError}`, { statusCode: 400 });
    assertInt64(editTimestampMs, 'editTimestampMs');
    if (editorDeviceId !== undefined) assertUint32(editorDeviceId, 'editorDeviceId');
    return proto.ConversationDraft.fromObject({ content, editTimestampMs, editorDeviceId });
};

/**
 * Build a protocol-wrapped draft-sync message. This prepares a protobuf only;
 * the correct peer/device routing for draft sync is not verified here.
 */
export const buildDraftMessageSync = ({ chatJid, altChatJid, action, editTimestampMs, draft, clearReason } = {}) => {
    assertNonEmptyString(chatJid, 'chatJid');
    if (altChatJid !== undefined) assertNonEmptyString(altChatJid, 'altChatJid');
    if (![proto.DraftMessageSync.Action.SET, proto.DraftMessageSync.Action.CLEAR].includes(action)) {
        throw new Boom('action must be DraftMessageSync.Action.SET or CLEAR', { statusCode: 400 });
    }
    if (!Number.isSafeInteger(editTimestampMs) || editTimestampMs < 0) {
        throw new Boom('editTimestampMs must be a non-negative safe integer', { statusCode: 400 });
    }
    if (action === proto.DraftMessageSync.Action.SET) {
        if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
            throw new Boom('draft is required when action is SET', { statusCode: 400 });
        }
        const verificationError = proto.Message.verify(draft);
        if (verificationError) {
            throw new Boom(`draft is not a valid Message: ${verificationError}`, { statusCode: 400 });
        }
        if (clearReason !== undefined) {
            throw new Boom('clearReason is only valid when action is CLEAR', { statusCode: 400 });
        }
    }
    else {
        if (draft !== undefined) {
            throw new Boom('draft is not valid when action is CLEAR', { statusCode: 400 });
        }
        if (![proto.DraftMessageSync.ClearReason.USER_CLEARED,
            proto.DraftMessageSync.ClearReason.SENT,
            proto.DraftMessageSync.ClearReason.CHAT_LOCKED,
            proto.DraftMessageSync.ClearReason.REPLACED_BY_NON_TEXT].includes(clearReason)) {
            throw new Boom('clearReason must be a non-zero DraftMessageSync.ClearReason when action is CLEAR', { statusCode: 400 });
        }
    }
    return proto.Message.fromObject({
        protocolMessage: {
            type: proto.Message.ProtocolMessage.Type.DRAFT_MESSAGE_SYNC,
            draftMessageSync: {
                chatJid,
                ...(altChatJid !== undefined ? { altChatJid } : {}),
                action,
                editTimestampMs,
                ...(draft !== undefined ? { draft } : {}),
                ...(clearReason !== undefined ? { clearReason } : {})
            }
        }
    });
};

/** Build a membership form protobuf; no verified stanza or publish transport is implied. */
export const buildGroupMembershipForm = ({ questions, memberTagPrompt, schemaVersion } = {}) => {
    if (!Array.isArray(questions) || questions.length === 0) {
        throw new Boom('questions must contain at least one question', { statusCode: 400 });
    }
    for (const [index, question] of questions.entries()) {
        assertNonEmptyString(question?.text, `questions[${index}].text`);
    }
    if (memberTagPrompt !== undefined) assertNonEmptyString(memberTagPrompt, 'memberTagPrompt');
    if (schemaVersion !== undefined) assertUint32(schemaVersion, 'schemaVersion');
    return proto.GroupMembershipForm.fromObject({ questions, memberTagPrompt, schemaVersion });
};

/** Build a membership-form submission protobuf; no verified group submission transport is implied. */
export const buildGroupMembershipFormSubmission = ({ questionAnswers = [], memberTagAnswer, schemaVersion } = {}) => {
    if (!Array.isArray(questionAnswers)) {
        throw new Boom('questionAnswers must be an array', { statusCode: 400 });
    }
    if (questionAnswers.length === 0 && memberTagAnswer === undefined) {
        throw new Boom('at least one question answer or memberTagAnswer is required', { statusCode: 400 });
    }
    for (const [index, answer] of questionAnswers.entries()) {
        assertNonEmptyString(answer?.question?.text, `questionAnswers[${index}].question.text`);
        if (typeof answer?.answer !== 'string') {
            throw new Boom(`questionAnswers[${index}].answer must be a string`, { statusCode: 400 });
        }
    }
    if (memberTagAnswer !== undefined) {
        assertNonEmptyString(memberTagAnswer?.prompt, 'memberTagAnswer.prompt');
        assertNonEmptyString(memberTagAnswer?.memberTag, 'memberTagAnswer.memberTag');
    }
    if (schemaVersion !== undefined) assertUint32(schemaVersion, 'schemaVersion');
    return proto.GroupMembershipFormSubmission.fromObject({ questionAnswers, memberTagAnswer, schemaVersion });
};

/** Build the public-key container; this does not perform key generation or encryption. */
export const buildMembershipFormPublicKeys = ({ mlKemPublicKey, x25519PublicKey } = {}) => {
    assertBuffer(mlKemPublicKey, 'mlKemPublicKey');
    assertBuffer(x25519PublicKey, 'x25519PublicKey');
    return proto.MembershipFormPublicKeys.fromObject({ mlKemPublicKey, x25519PublicKey });
};

/** Build an already-encrypted join-request payload without exposing crypto primitives. */
export const buildEncryptedJoinRequestPayload = ({ encryptedAnswers, encIv, signalIdentityPublicKey, kemCiphertext } = {}) => {
    assertBuffer(encryptedAnswers, 'encryptedAnswers');
    assertBuffer(encIv, 'encIv');
    assertBuffer(signalIdentityPublicKey, 'signalIdentityPublicKey');
    assertBuffer(kemCiphertext, 'kemCiphertext');
    return proto.EncryptedJoinRequestPayload.fromObject({ encryptedAnswers, encIv, signalIdentityPublicKey, kemCiphertext });
};

/** Build validated experimental MusicMessage lyrics metadata. Rendering is not guaranteed. */
export const buildMusicLyrics = ({ lines } = {}) => {
    if (!Array.isArray(lines) || lines.length === 0) throw new Boom('lines must contain at least one lyric line', { statusCode: 400 });
    for (const [lineIndex, line] of lines.entries()) {
        assertNonEmptyString(line?.text, `lines[${lineIndex}].text`);
        if (line.startTimeInMs !== undefined) assertInt64(line.startTimeInMs, `lines[${lineIndex}].startTimeInMs`);
        if (line.endTimeInMs !== undefined) assertInt64(line.endTimeInMs, `lines[${lineIndex}].endTimeInMs`);
        if (line.wordOffsets !== undefined) {
            if (!Array.isArray(line.wordOffsets)) throw new Boom(`lines[${lineIndex}].wordOffsets must be an array`, { statusCode: 400 });
            for (const [offsetIndex, offset] of line.wordOffsets.entries()) {
                for (const field of ['startIndex', 'endIndex']) {
                    if (offset[field] !== undefined) assertUint32(offset[field], `lines[${lineIndex}].wordOffsets[${offsetIndex}].${field}`);
                }
                for (const field of ['startOffsetMs', 'endOffsetMs']) {
                    if (offset[field] !== undefined) assertInt64(offset[field], `lines[${lineIndex}].wordOffsets[${offsetIndex}].${field}`);
                }
            }
        }
    }
    return proto.Message.MusicMessage.Lyrics.fromObject({ lines });
};

/** Build a MusicMessage with validated experimental lyrics/style metadata. */
export const buildMusicMessage = ({ embeddedMusic, songUri, artworkUri, style, contextInfo, lyrics } = {}) => {
    if (songUri !== undefined) assertNonEmptyString(songUri, 'songUri');
    if (artworkUri !== undefined) assertNonEmptyString(artworkUri, 'artworkUri');
    if (style !== undefined && !Object.values(proto.Message.MusicMessage.MusicMessageStyle).includes(style)) {
        throw new Boom('style must be a valid MusicMessageStyle value', { statusCode: 400 });
    }
    if (lyrics !== undefined && !(lyrics instanceof proto.Message.MusicMessage.Lyrics)) lyrics = buildMusicLyrics(lyrics);
    return proto.Message.MusicMessage.fromObject({ embeddedMusic, songUri, artworkUri, style, contextInfo, lyrics });
};

/** Build the status-template attribution metadata used by the status send helper. */
export const buildStatusTemplateAttribution = ({ templateId, templateName, thumbnailUrl } = {}) => {
    assertNonEmptyString(templateId, 'templateId');
    if (templateName !== undefined) assertNonEmptyString(templateName, 'templateName');
    if (thumbnailUrl !== undefined) assertNonEmptyString(thumbnailUrl, 'thumbnailUrl');
    return proto.StatusAttribution.fromObject({
        type: proto.StatusAttribution.Type.STATUS_TEMPLATES,
        statusTemplate: { templateId, templateName, thumbnailUrl }
    });
};

/** Add experimental template attribution without changing other status context metadata. */
export const withStatusTemplateAttribution = (content, template) => {
    if (!content || typeof content !== 'object' || Array.isArray(content)) {
        throw new Boom('status content must be an object', { statusCode: 400 });
    }
    const contextInfo = content.contextInfo;
    if (contextInfo !== undefined && (!contextInfo || typeof contextInfo !== 'object' || Array.isArray(contextInfo))) {
        throw new Boom('content.contextInfo must be an object when provided', { statusCode: 400 });
    }
    const statusAttributions = contextInfo?.statusAttributions ?? [];
    if (!Array.isArray(statusAttributions)) {
        throw new Boom('content.contextInfo.statusAttributions must be an array', { statusCode: 400 });
    }
    return {
        ...content,
        contextInfo: {
            ...contextInfo,
            statusAttributions: [...statusAttributions, buildStatusTemplateAttribution(template)]
        }
    };
};
