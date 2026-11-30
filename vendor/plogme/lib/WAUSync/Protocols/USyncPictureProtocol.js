/**
 * @crysnpvax
 *
 * File: lib/WAUSync/Protocols/USyncPictureProtocol.js
 * About: USyncPictureProtocol module for the Plogme WhatsApp protocol client.
 * Important exports: USyncPictureProtocol
 * Directions: Import the listed exports and preserve protocol, validation, and compatibility invariants when modifying.
 *
 * Copyright and attribution notice.
 * Do not copy, reproduce, redistribute, modify, or create derivative works
 * from this source without explicit written permission.
 */
import { assertNodeErrorFree } from '../../WABinary/index.js';
export class USyncPictureProtocol {
    constructor(type = 'image') {
        this.name = 'picture';
        // "image" for full resolution, "preview" for thumbnail
        this.type = type;
    }
    getQueryElement() {
        return {
            tag: 'picture',
            attrs: { type: this.type }
        };
    }
    getUserElement(user) {
        const attrs = {};
        if (user.pictureId != null) attrs.id = String(user.pictureId);
        return Object.keys(attrs).length > 0 ? { tag: 'picture', attrs } : null;
    }
    parser(node) {
        if (node.tag !== 'picture') return null;
        assertNodeErrorFree(node);
        const id = node.attrs?.id ?? null;
        const directPath = node.attrs?.direct_path ?? null;
        const hash = node.attrs?.hash ?? null;
        if (!id && !directPath) return null;
        return { id, directPath, hash };
    }
}
