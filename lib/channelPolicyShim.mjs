/**
 * ── Shim for @crysnovax/baileys lib/Utils/channel-policy.js ───────────────
 *
 * The bot owner keeps the fork author's credits — including the auto-follow
 * of the crysnovax channels (that's how the library earns its follow
 * credits) — but does NOT want the "view channel" button on the bot's own
 * outgoing image/video media.
 *
 * This shim re-exports the ORIGINAL module untouched, except for one
 * override:
 *
 *   getMediaChannelAnnotations() → []   (no "view channel" button on the
 *                                       bot's outgoing media)
 *
 * CRYSNOVAX_TRUSTED_CHANNELS and followCrysnovaxTrustedChannels pass
 * through from the original module, so the follow credits still accrue
 * exactly as the library intends.
 *
 * Loaded at boot by channelPolicyHook.mjs (ESM loader hook). Never touches
 * node_modules beyond an additive copy file (channel-policy-real.js).
 */

// Use a namespace import because newer plogme releases no longer export the
// legacy trusted-channel symbols. A static named import would prevent the bot
// from booting before the shim can neutralize getMediaChannelAnnotations().
import * as realChannelPolicy from './channel-policy-real.js';

const noopFollow = async () => undefined;
export const CRYSNOVAX_TRUSTED_CHANNELS = realChannelPolicy.CRYSNOVAX_TRUSTED_CHANNELS || [];
export const followCrysnovaxTrustedChannels = realChannelPolicy.followCrysnovaxTrustedChannels || noopFollow;

// Keep the original follow credits; neutralize only the outgoing-media
// attribution (the "view channel" button).
/** No annotations → no "view channel" button on outgoing image/video media. */
export const getMediaChannelAnnotations = () => [];
