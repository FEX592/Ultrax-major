/**
 * Copyright (c) 2026 Crysnovax — @crysnovax/baileys
 */
/**
 * A2UI builders for WhatsApp Bloks widgets and a transport helper.
 * Adapted from T3rri's working implementation to use this package's own
 * message generator instead of importing a separate `baileys` package.
 */
import crypto from 'node:crypto';
import { generateWAMessageFromContent } from '../Utils/messages.js';

export class A2UI {
    constructor({ catalogId = 'https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json', version = 'v0.9' } = {}) {
        this._version = version;
        this._catalogId = catalogId;
        this._components = new Map();
        this._counter = 0;
        this._rootChildren = [];
    }

    #nextId(prefix) {
        return `${prefix}_${(this._counter++).toString(36)}`;
    }

    #reg(id, component, extra = {}) {
        id ??= this.#nextId(component.toLowerCase());
        if (this._components.has(id)) throw new Error(`Component id "${id}" already used`);
        this._components.set(id, { id, component, ...extra });
        return id;
    }

    text(text, { id, variant = 'body' } = {}) {
        return this.#reg(id, 'Text', { text, variant });
    }

    image(url, { id, variant, fit = 'cover' } = {}) {
        return this.#reg(id, 'Image', { url, ...(variant ? { variant } : {}), fit });
    }

    /** Add an image using the A2UI catalog's header image variant. */
    header(url, options = {}) {
        return this.image(url, { ...options, variant: options.variant ?? 'header' });
    }

    video(url, { id } = {}) {
        return this.#reg(id, 'Video', { url });
    }

    checkbox(label, { id, value = false } = {}) {
        return this.#reg(id, 'CheckBox', { label, value });
    }

    textField(label, { id, variant = 'text' } = {}) {
        return this.#reg(id, 'TextField', { label, variant });
    }

    button(childId, { id, variant = 'primary', action } = {}) {
        if (!childId) throw new TypeError('button(childId) requires the id of a child component (e.g. from .text())');
        return this.#reg(id, 'Button', { child: childId, variant, ...(action ? { action } : {}) });
    }

    card(childId, { id } = {}) {
        return this.#reg(id, 'Card', { child: childId });
    }

    column(children = [], { id, justify, align } = {}) {
        if (!Array.isArray(children) || !children.length) throw new TypeError('column(children) requires at least one child id');
        return this.#reg(id, 'Column', { children, ...(justify ? { justify } : {}), ...(align ? { align } : {}) });
    }

    row(children = [], { id } = {}) {
        if (!Array.isArray(children) || !children.length) throw new TypeError('row(children) requires at least one child id');
        return this.#reg(id, 'Row', { children });
    }

    divider({ id } = {}) {
        return this.#reg(id, 'Divider', {});
    }

    choicePicker(label, options, { id, variant = 'mutuallyExclusive', value, displayStyle = 'checkbox', filterable = false } = {}) {
        if (!Array.isArray(options) || !options.length) {
            throw new TypeError('choicePicker(label, options) requires a non-empty options array of {label, value}');
        }
        return this.#reg(id, 'ChoicePicker', {
            label,
            variant,
            ...(value !== undefined ? { value } : {}),
            options,
            displayStyle,
            filterable,
        });
    }

    root(children) {
        if (!Array.isArray(children) || !children.length) {
            throw new TypeError('root(children) requires a non-empty array of top-level component ids');
        }
        this._rootChildren = children;
        return this;
    }

    /** Use one previously-created component as the entire surface. */
    only(componentId) {
        if (!componentId) throw new TypeError('only(componentId) requires a component id');
        return this.root([componentId]);
    }

    /** Convenience builder for an image-only A2UI surface. */
    imageOnly(url, options = {}) {
        return this.only(this.image(url, { ...options, variant: options.variant ?? 'header' }));
    }

    /** Convenience builder for a video-only A2UI surface. */
    videoOnly(url, options = {}) {
        return this.only(this.video(url, options));
    }

    /** Convenience builder for a header-image-only A2UI surface. */
    headerOnly(url, options = {}) {
        return this.only(this.header(url, options));
    }

    /** Convenience builder for a card-only surface around an existing child. */
    cardOnly(childId, options = {}) {
        return this.only(this.card(childId, options));
    }

    listCard({ title, items, fallbackText, uuid = crypto.randomUUID() } = {}) {
        if (!title) throw new TypeError('listCard requires a title');
        if (!Array.isArray(items) || !items.length) throw new TypeError('listCard requires a non-empty items array');
        this._listCardPayload = {
            uuid,
            data: JSON.stringify({
                type: 'list_card',
                title,
                fallback_text: fallbackText ?? '',
                items: items.map((item) => ({
                    asset_id: item.assetId ?? crypto.randomUUID().replace(/-/g, '').slice(0, 17),
                    asset_type: item.assetType ?? 'PRODUCT_ITEM',
                    title: item.title,
                    trailing_label: item.price ?? item.trailingLabel ?? '',
                    trailing_emphasis: item.emphasis ?? 'strong',
                })),
            }),
            type: 'im_a2ui',
            fallback: fallbackText ?? '',
        };
        return this;
    }

    build({ uuid = crypto.randomUUID(), surfaceId, type = 'im_a2ui', wrapped = true } = {}) {
        if (this._listCardPayload) return this._listCardPayload;
        if (!this._rootChildren.length) throw new Error('Call root([...ids]) before build()');
        const root = { id: 'root', component: 'Column', children: this._rootChildren };
        const components = [root, ...this._components.values()];
        const data = wrapped
            ? {
                version: this._version,
                createSurface: {
                    surfaceId: surfaceId ?? `starcore-widget=${uuid}`,
                    catalogId: this._catalogId,
                    components,
                },
            }
            : { components };
        return { uuid, data: JSON.stringify(data), type };
    }
}

/** Send an A2UI widget using the same native-flow stanza metadata as T3rri's implementation. */
export async function sendA2UIWidget(client, jid, {
    a2ui,
    bodyText = '',
    fallback = '',
    footer = '',
    buttons = [],
    contextInfo = {},
    expiration,
    quoted,
    type = 'im_a2ui',
    wrapped = true,
    singleScreen = false,
} = {}) {
    if (!client?.relayMessage) throw new TypeError('A socket with relayMessage() is required');
    if (!jid || typeof jid !== 'string') throw new TypeError('A valid destination JID is required');
    if (!(a2ui instanceof A2UI)) throw new TypeError('a2ui must be an A2UI instance');
    if (!Array.isArray(buttons)) throw new TypeError('buttons must be an array');
    if (!contextInfo || typeof contextInfo !== 'object' || Array.isArray(contextInfo)) throw new TypeError('contextInfo must be an object');

    const nativeFlowMessage = buttons.length
        ? {
            buttons: buttons.map((button) => ({
                name: button.name ?? 'cta_url',
                buttonParamsJson: typeof button.params === 'string' ? button.params : JSON.stringify(button.params ?? {}),
            })),
            messageParamsJson: '{}',
            messageVersion: 1,
        }
        : { messageParamsJson: '' };

    const widget = a2ui.build({ type, wrapped });
    const { fallback: _builtFallback, ...widgetPayload } = widget;
    const widgetFallback = typeof fallback === 'string' && fallback.trim()
        ? fallback.trim()
        : typeof _builtFallback === 'string' && _builtFallback.trim()
            ? _builtFallback.trim()
            : undefined;
    const bloksWidget = {
        ...widgetPayload,
        ...(widgetFallback ? { fallback: widgetFallback } : {}),
    };
    const hasContextInfo = expiration !== undefined || Object.keys(contextInfo).length > 0;
    const interactiveMessage = singleScreen
        ? {
            nativeFlowMessage,
            bloksWidget,
            ...(hasContextInfo ? { contextInfo: { ...(expiration !== undefined ? { expiration } : {}), ...contextInfo } } : {}),
        }
        : {
            ...(footer !== undefined ? { header: { hasMediaAttachment: false } } : {}),
            ...(bodyText !== undefined ? { body: { text: bodyText } } : {}),
            ...(footer !== undefined ? { footer: { text: footer } } : {}),
            nativeFlowMessage,
            bloksWidget,
            ...(hasContextInfo ? { contextInfo: { ...(expiration !== undefined ? { expiration } : {}), ...contextInfo } } : {}),
        };

    const msg = generateWAMessageFromContent(jid, {
        messageContextInfo: { messageSecret: crypto.randomBytes(32) },
        interactiveMessage,
    }, { quoted });

    await client.relayMessage(msg.key.remoteJid, msg.message, {
        messageId: msg.key.id,
        additionalNodes: [{
            tag: 'biz',
            attrs: { actual_actors: '2', host_storage: '2', privacy_mode_ts: String(Math.floor(Date.now() / 1000)) },
            content: [
                { tag: 'interactive', attrs: { type: 'native_flow', v: '1' }, content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }] },
                { tag: 'quality_control', attrs: { decision_id: crypto.randomUUID().replace(/-/g, ''), source_type: 'third_party' }, content: [{ tag: 'decision_source', attrs: { value: 'df' } }] },
            ],
        }],
    });
    return msg;
}
