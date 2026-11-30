/**
 * @crysnpvax
 *
 * File: lib/Utils/logger.js
 * About: Logger module for the Plogme WhatsApp protocol client.
 * Important exports: No public exports detected; module side effects or declarations are local.
 * Directions: Import the listed exports and preserve protocol, validation, and compatibility invariants when modifying.
 *
 * Copyright and attribution notice.
 * Do not copy, reproduce, redistribute, modify, or create derivative works
 * from this source without explicit written permission.
 */
import P from 'pino';
export default P({ timestamp: () => `,"time":"${new Date().toJSON()}"` });